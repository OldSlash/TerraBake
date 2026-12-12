"""`citybake bake-terrain` on synthetic tiles fetched from a local tile server: terrain tiles
beside the city tiles of a set, their borders, chunks, index part, notice, report and join."""

from __future__ import annotations

import datetime as dt
import hashlib
import io
import json
import tomllib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from PIL import Image

from citybake.settings import BakeSettings, TileSettings
from citybake.terrain import round_units
from citybake.tiles.grid import TileGrid
from citybake_cli.areas import Area, Box, area_tiles
from citybake_cli.errors import CliError
from citybake_cli.terrain_bake import (
    bake_chunk_tiles,
    common_fields,
    decode_gsi,
    owned_mask,
    run_terrain_bake,
)
from citybake_cli.terrain_join import join_terrain, remove_terrain_tiles
from citybake_cli.terrain_settings import terrain_settings_from
from citybake_cli.tile_set import CITY, relative_tile, set_folder
from citymap import read_terrain
from terrain_fixture import (
    TileServer,
    coverage_json,
    deck_tile_bytes,
    gsi_png,
    joined_deck_bytes,
    pmtiles,
    terrarium_webp,
    tile_lonlat,
    tiles_over,
    write_city_tiles,
)
from test_terrain_fetch import BOSTON, JAPAN, NOW, box_of, run, settings_text, slope
from tile_bake_fixture import settings_file, shipped_settings

TILE_M = 100.0
# a 1 km area in Tokyo: 100 tiles of 100 m from (-5, -5) to (4, 4)
WIDE = Area(
    "wide-tokyo",
    "A 1 km area in Tokyo",
    Box(139.7445, 35.6762, 139.7555, 35.6853),
    (139.7500, 35.68075),
    (1000.0, 1000.0),
)


@pytest.fixture
def server() -> Iterator[TileServer]:
    s = TileServer()
    yield s
    s.close()


def settings(server: TileServer):  # noqa: ANN201
    return terrain_settings_from(tomllib.loads(settings_text(server.base)))


def heights_of(lon: np.ndarray, lat: np.ndarray, sea_south_of: float | None) -> np.ndarray:
    h = slope(lon, lat)
    if sea_south_of is not None:
        h = np.where(lat < sea_south_of, np.nan, h)
    return h


def serve_japan(
    server: TileServer,
    box: tuple[float, float, float, float] | None = None,
    dem1a_east_of: float | None = None,
    sea_south_of: float | None = None,
) -> None:
    box = box or box_of(JAPAN)
    for layer, zoom in (("dem5a_png", 15), ("dem_png", 14)):
        for x, y in tiles_over(box, zoom):
            lon, lat = tile_lonlat(zoom, x, y, 256)
            server.routes[f"/gsi/{layer}/{zoom}/{x}/{y}.png"] = gsi_png(
                heights_of(lon, lat, sea_south_of)
            )
    if dem1a_east_of is not None:
        for x, y in tiles_over(box, 17):
            lon, lat = tile_lonlat(17, x, y, 256)
            h = heights_of(lon, lat, sea_south_of) + 0.5  # half a metre higher, to tell apart
            server.routes[f"/gsi/dem1a_png/17/{x}/{y}.png"] = gsi_png(
                np.where(lon > dem1a_east_of, h, np.nan)
            )


def serve_boston(server: TileServer, sources: dict[str, float]) -> None:
    box = box_of(BOSTON)
    server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9"}).encode()
    server.routes["/mt/coverage-index.pmtiles"] = pmtiles(
        {(12, x, y): coverage_json(sources) for x, y in tiles_over(box, 12)}
    )
    for x, y in tiles_over(box, 15):
        lon, lat = tile_lonlat(15, x, y, 512)
        server.routes[f"/mt/15/{x}/{y}.webp"] = terrarium_webp(20.0 + (lat - 42.355) * 1000.0)


def area_text(area: Area) -> str:
    west, south, east, north = area.box.as_list()
    return (
        f'name = "{area.name}"\nbox = [{west}, {south}, {east}, {north}]\n'
        f"anchor = [{area.anchor[0]}, {area.anchor[1]}]\n"
        f"size_m = [{area.size_m[0]}, {area.size_m[1]}]\n"
    )


def write_areas(tmp_path: Path, *areas: Area) -> Path:
    folder = tmp_path / "areas"
    folder.mkdir(exist_ok=True)
    for area in areas:
        (folder / f"{area.key}.toml").write_text(area_text(area), encoding="utf-8")
    return folder


def bake_file(tmp_path: Path, **tiles: Any) -> Path:
    values = {"size_m": TILE_M, **tiles}
    output = values.pop("output", None)
    tables: dict[str, dict[str, Any]] = {"tiles": values}
    if output:
        tables["output"] = output
    return settings_file(tmp_path / "bake.toml", **tables)


def fetch(server: TileServer, tmp_path: Path, *areas: Area, mode: str = "point") -> list[Path]:
    return run(server, tmp_path, list(areas), tiles=TileSettings(mode=mode, size_m=TILE_M))


def bake(
    server: TileServer,
    tmp_path: Path,
    area: Area,
    chunk: int | None = None,
    terrain: Any = None,
    **tiles: Any,
) -> Path:
    areas = write_areas(tmp_path, area)
    settings_path = bake_file(tmp_path, **tiles)
    city = BakeSettings.from_mapping(tomllib.loads(settings_path.read_text(encoding="utf-8")))
    write_city_tiles(tmp_path / "baked", area, city.tiles, city.unit_m)
    return run_terrain_bake(
        area.key,
        tmp_path,
        terrain or settings(server),
        settings_path,
        log=lambda _: None,
        areas_dir=areas,
        chunk=chunk,
    )


def tiles_in(folder: Path) -> dict[tuple[int, int], Any]:
    out = {}
    for path in sorted((folder / "tiles").glob("*.terrain.parquet")):
        i, j = (int(v) for v in path.name.split(".")[0].split("_"))
        out[(i, j)] = read_terrain(path)
    return out


def key_grid(terrain: Any) -> np.ndarray:
    keys = np.array([""] + [s["key"] for s in terrain.header["sources"]], dtype=object)
    return keys[terrain.sources]


def set_of(home: Path) -> dict[str, Any]:
    """The `set.json` of a point set's folder or of the grid folder."""
    return json.loads((home / "set.json").read_text(encoding="utf-8"))


def write_set_of(home: Path, data: dict[str, Any]) -> None:
    (home / "set.json").write_text(json.dumps(data), encoding="utf-8")


def snapshot(folder: Path, pattern: str = "*") -> dict[str, bytes]:
    """The bytes of every file under a folder matching the pattern, by relative path."""
    return {
        p.relative_to(folder).as_posix(): p.read_bytes()
        for p in sorted(folder.rglob(pattern))
        if p.is_file()
    }


# ---------------------------------------------------------------------------- decoding


def test_pixels_decoded_by_the_providers_rule() -> None:
    rgb = np.zeros((256, 256, 3), dtype=np.uint8)
    rgb[0, 0] = (0, 1, 44)
    rgb[0, 1] = (128, 0, 0)
    rgb[0, 2] = (255, 255, 156)  # 2^24 - 100: -1.00 m
    out = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(out, format="PNG")
    heights = decode_gsi(out.getvalue())
    assert heights[0, 0] == pytest.approx(3.00)
    assert np.isnan(heights[0, 1])
    assert heights[0, 2] == pytest.approx(-1.00)


def test_height_rounded_halves_away_from_zero() -> None:
    assert round_units(np.array([812.34, 0.05, -0.05, -812.36]), 0.1).tolist() == [
        8123,
        1,
        -1,
        -8124,
    ]


# ------------------------------------------------------------------------------ tiles


def test_point_set(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Point set (on a synthetic area; Kamikōchi in the record)."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    assert folder == tmp_path / "baked" / JAPAN.key
    assert (folder / "tiles" / "0_0.terrain.parquet").is_file()
    assert (folder / "terrain.NOTICE.txt").is_file()
    assert (folder / "terrain.report.json").is_file()
    assert sorted(tiles_in(folder)) == [(-1, -1), (-1, 0), (0, -1), (0, 0)]
    tile = read_terrain(folder / "tiles" / "-1_0.terrain.parquet")
    assert tile.header["tile"] == {"mode": "point", "size_m": 100.0, "i": -1, "j": 0}
    assert tile.header["extent_m"] == [-100.0, 0.0, 0.0, 100.0]
    assert tile.header["first_point"] == [-20, 0]
    assert (tile.points_x, tile.points_y) == (21, 21)
    assert "area" not in tile.header
    assert len(tile.row_groups) == 1


def test_test_area_in_1km_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Test area in 1 km tiles (scaled: a 1 km area in tiles of 100 m)."""
    serve_japan(server, box_of(WIDE))
    fetch(server, tmp_path, WIDE)
    folder = bake(server, tmp_path, WIDE)
    found = tiles_in(folder)
    assert len(found) == 100
    assert {i for i, _ in found} == set(range(-5, 5)) == {j for _, j in found}


def test_every_border_of_a_set(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Every border of a set."""
    serve_japan(server, box_of(WIDE), dem1a_east_of=139.7502)
    fetch(server, tmp_path, WIDE)
    folder = bake(server, tmp_path, WIDE)
    found = tiles_in(folder)
    compared = 0
    for (i, j), tile in found.items():
        east = found.get((i + 1, j))
        if east is not None:
            assert np.array_equal(tile.heights[:, -1], east.heights[:, 0])
            assert np.array_equal(key_grid(tile)[:, -1], key_grid(east)[:, 0])
            compared += 1
        north = found.get((i, j + 1))
        if north is not None:
            assert np.array_equal(tile.heights[-1, :], north.heights[0, :])
            assert np.array_equal(key_grid(tile)[-1, :], key_grid(north)[0, :])
            compared += 1
    assert compared == 180
    report = json.loads((folder / "terrain.report.json").read_text(encoding="utf-8"))
    assert report["borders_compared"] == 180
    # a corner shared by four tiles holds one height in all four
    corner = {
        found[t].heights[c]
        for t, c in (((-1, -1), (-1, -1)), ((0, -1), (-1, 0)), ((-1, 0), (0, -1)), ((0, 0), (0, 0)))
    }
    assert len(corner) == 1


def test_one_point_in_two_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: One point in two tiles."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    west = read_terrain(folder / "tiles" / "-1_0.terrain.parquet")
    east = read_terrain(folder / "tiles" / "0_0.terrain.parquet")
    # the point I = 0, J = 7: the east column of tile (-1, 0) and the west column of (0, 0)
    assert west.heights[7, -1] == east.heights[7, 0]
    assert key_grid(west)[7, -1] == key_grid(east)[7, 0]


def test_other_chunk_size(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Other chunk size."""
    serve_japan(server, box_of(WIDE), dem1a_east_of=139.7502)
    fetch(server, tmp_path, WIDE)
    folder = bake(server, tmp_path, WIDE, chunk=2)
    small = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (folder / "tiles").glob("*.terrain.parquet")
    }
    folder = bake(server, tmp_path, WIDE, chunk=8)
    large = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in (folder / "tiles").glob("*.terrain.parquet")
    }
    assert small == large and len(small) == 100


def test_spacing_that_does_not_divide_the_tile(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Spacing that does not divide the tile."""
    terrain = terrain_settings_from(
        tomllib.loads(
            settings_text(server.base)
            .replace("cell_m = 5.0", "cell_m = 3.0")
            .replace("block_m = 2000.0", "block_m = 2001.0")
        )
    )
    with pytest.raises(
        CliError, match=r"cell_m 3 m does not divide the tile edge tiles.size_m 100"
    ):
        bake(server, tmp_path, JAPAN, terrain=terrain)
    assert server.requests == []
    assert not list((tmp_path / "baked").rglob("*.terrain.parquet"))


def test_difference_found(
    server: TileServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Scenario: Difference found."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    import citybake_cli.terrain_bake as module

    def changed(*args: Any, **kw: Any) -> Any:
        out = bake_chunk_tiles(*args, **kw)
        for tile in out:
            if (tile.i, tile.j) == (-1, 0):
                heights, keys = tile.borders["east"]
                heights = heights.copy()
                heights[5] += 1
                tile.borders["east"] = (heights, keys)
        return out

    monkeypatch.setattr(module, "bake_chunk_tiles", changed)
    with pytest.raises(CliError, match=r"\(-1, 0\) and \(0, 0\) disagree .* I = 0, J = 5"):
        bake(server, tmp_path, JAPAN)
    folder = tmp_path / "baked" / JAPAN.key
    assert not (folder / "set.json").exists()
    assert not list(folder.rglob("*.terrain.parquet"))


def test_tile_covered_by_the_finest_level(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Tile covered by the finest level."""
    serve_japan(server, box_of(WIDE), dem1a_east_of=139.7470)
    fetch(server, tmp_path, WIDE)
    folder = bake(server, tmp_path, WIDE)
    east = read_terrain(folder / "tiles" / "4_0.terrain.parquet")
    assert [s["key"] for s in east.header["sources"]] == ["gsi-dem1a"]
    assert east.header["attribution"].startswith("出典：地理院タイル")
    west = read_terrain(folder / "tiles" / "-5_0.terrain.parquet")
    assert [s["key"] for s in west.header["sources"]] == ["gsi-dem5a"]


def test_gap_in_the_finest_level(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server, dem1a_east_of=139.7510)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    tile = read_terrain(folder / "tiles" / "0_0.terrain.parquet")
    keys = [s["key"] for s in tile.header["sources"]]
    assert keys == ["gsi-dem1a", "gsi-dem5a"]
    assert set(key_grid(tile)[:, 0].tolist()) == {"gsi-dem5a"}
    assert set(key_grid(tile)[:, -1].tolist()) == {"gsi-dem1a"}
    grid = TileGrid.point(JAPAN.anchor, TILE_M, 0.1)
    lon, lat = grid.tm.inverse(np.array([5.0]), np.array([0.0]))  # point (1, 0)
    expected = slope(lon, lat)[0] + 0.5  # east of the anchor: DEM1A, half a metre higher
    assert tile.heights[0, 1] * 0.1 == pytest.approx(expected, abs=0.06)


def test_counts_add_up_and_the_notice(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Counts add up; Terrain notice complete."""
    serve_japan(server, sea_south_of=35.6805)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    report = json.loads((folder / "terrain.report.json").read_text(encoding="utf-8"))
    points = report["points"]
    assert points["total"] == 41 * 41  # four tiles of 21 x 21 points, each point once
    assert sum(points["by_source"].values()) + points["without_data"] == points["total"]
    assert points["without_data"] > 0
    notice = (folder / "terrain.NOTICE.txt").read_text(encoding="utf-8")
    for item in (
        "Credit line",
        "licence:",
        "points:",
        "Provider: gsi",
        "Fetched: 2099-01-02",
        f"Box of area {JAPAN.key}",
        "point mode, edge 100 m",
        "tool: citybake",
        "settings:",
        "地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成",
    ):
        assert item in notice
    assert f"points without data (height 0): {points['without_data']}" in notice
    assert f"points in all: {points['total']}" in notice


def test_owned_points_count_each_point_once() -> None:
    present = {(0, 0), (1, 0), (0, 1)}
    total = sum(int(owned_mask(i, j, 4, present).sum()) for i, j in present)
    # an L of three tiles of 4 x 4 cells: 25 + 20 + 20 points
    assert total == 65


COMMON = ("mode", "system", "anchor", "size_m", "unit_m")
TERRAIN_PART_FIELDS = {
    "provider",
    "cell_m",
    "height_unit_m",
    "settings",
    "tool",
    "sources",
    "attribution",
}


def test_set_json_holds_the_terrain_facts(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Terrain facts of a set; Terrain baked first (the terrain side): `set.json`
    of a point set holds the common fields and the terrain part, with no list of tiles and no
    hash, and there is no index file."""
    serve_japan(server, dem1a_east_of=139.7510)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    data = set_of(folder)
    grid = TileGrid.point(JAPAN.anchor, TILE_M, 0.1)
    bake_settings = shipped_settings(tiles={"size_m": TILE_M})
    assert {k: data[k] for k in COMMON} == common_fields(grid, bake_settings)
    assert set(data) == {*COMMON, "terrain"}
    part = data["terrain"]
    assert set(part) == TERRAIN_PART_FIELDS
    assert part["provider"] == {"name": "gsi", "version": None, "fetched": "2099-01-02"}
    assert part["cell_m"] == 5.0 and part["height_unit_m"] == 0.1
    assert part["settings"] == json.loads(json.dumps(settings(server).grid()))
    assert part["tool"]["name"] == "citybake" and part["tool"]["version"]
    # the sources the tiles list, in the table's order, each without its point count
    assert [s["key"] for s in part["sources"]] == ["gsi-dem1a", "gsi-dem5a"]
    assert all("points" not in s for s in part["sources"])
    assert part["attribution"] == "; ".join(dict.fromkeys(s["credit"] for s in part["sources"]))
    from_tiles = {s["key"] for tile in tiles_in(folder).values() for s in tile.header["sources"]}
    assert from_tiles == {s["key"] for s in part["sources"]}
    text = (folder / "set.json").read_text(encoding="utf-8")
    assert not any(word in text for word in ("sha256", '"tiles"', '"areas"', '"area"', ".parquet"))
    assert not list(tmp_path.rglob("index.json"))
    # the notice and the report stay in the set folder
    assert (folder / "terrain.NOTICE.txt").is_file() and (folder / "terrain.report.json").is_file()
    report = json.loads((folder / "terrain.report.json").read_text(encoding="utf-8"))
    assert "tiles_in_folder" not in report and report["tiles"] == 4


@pytest.mark.parametrize(
    ("wanted", "edit"),
    [
        pytest.param(r"tile edge \(size_m\) 100\.0.*50\.0", None, id="tile-edge"),
        pytest.param(r"the anchor \(anchor\)", ("anchor", [139.0, 35.0]), id="anchor"),
        pytest.param(r"coordinate unit \(unit_m\) 0\.5", ("unit_m", 0.5), id="unit"),
    ],
)
def test_set_baked_with_another_tile_edge_anchor_or_unit(
    server: TileServer, tmp_path: Path, wanted: str, edit: tuple[str, Any] | None
) -> None:
    """Scenario: Another tile edge (and the same for the anchor and the unit): the bake stops
    naming the field and writes nothing."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    if edit is not None:
        data = set_of(folder)
        data[edit[0]] = edit[1]
        write_set_of(folder, data)
    before = snapshot(folder)
    other_edge: dict[str, Any] = {"size_m": 50.0} if edit is None else {}
    with pytest.raises(CliError, match=wanted):
        bake(server, tmp_path, JAPAN, **other_edge)
    after = snapshot(folder)
    # the city tiles of the other edge the test writes first are the only new files
    assert {n: b for n, b in after.items() if n in before} == before
    assert all(n.endswith(".city.parquet") for n in after if n not in before)
    assert not any(n.endswith(".terrain.parquet") for n in after if n not in before)


def test_two_bakes_give_the_same_bytes(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server, dem1a_east_of=139.7510)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    first = {
        p.name: p.read_bytes()
        for p in sorted(folder.rglob("*"))
        if p.is_file() and "report" not in p.name
    }
    bake(server, tmp_path, JAPAN)
    second = {
        p.name: p.read_bytes()
        for p in sorted(folder.rglob("*"))
        if p.is_file() and "report" not in p.name
    }
    assert first == second


def test_tile_changed_after_the_fetch(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    [folder] = fetch(server, tmp_path, JAPAN)
    tile = next((folder / "tiles").rglob("*.png"))
    tile.write_bytes(tile.read_bytes() + b"x")
    with pytest.raises(CliError, match=tile.name):
        bake(server, tmp_path, JAPAN)
    assert not list((tmp_path / "baked").rglob("*.terrain.parquet"))


def test_no_terrain_fetched(server: TileServer, tmp_path: Path) -> None:
    with pytest.raises(CliError, match="citybake fetch-terrain tiny-tokyo"):
        bake(server, tmp_path, JAPAN)


def test_area_larger_than_its_fetch(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    wide = Area(JAPAN.key, "Wide", JAPAN.box, JAPAN.anchor, (4000.0, 120.0))
    with pytest.raises(CliError, match="fetch-terrain") as error:
        bake(server, tmp_path, wide)
    assert "--force" in str(error.value)
    assert not list((tmp_path / "baked").rglob("*.terrain.parquet"))


# ----------------------------------------------------------------------- Mapterhorn


def test_two_sources_over_a_tile(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Two sources over a tile."""
    serve_boston(server, {"us1zz": 1.0, "glo30": 30.0})
    fetch(server, tmp_path, BOSTON)
    folder = bake(server, tmp_path, BOSTON)
    for tile in tiles_in(folder).values():
        assert [s["key"] for s in tile.header["sources"]] == ["us1zz", "glo30"]
        assert set(tile.sources.ravel().tolist()) == {1}
        assert "Credit: U.S. Geological Survey" in tile.header["attribution"]
        assert "Copernicus" in tile.header["attribution"]


def test_surface_model_marked(server: TileServer, tmp_path: Path) -> None:
    serve_boston(server, {"glo30": 30.0})
    fetch(server, tmp_path, BOSTON)
    folder = bake(server, tmp_path, BOSTON)
    [source] = read_terrain(folder / "tiles" / "0_0.terrain.parquet").header["sources"]
    assert source["key"] == "glo30" and source["kind"] == "surface"


def test_new_source_in_mapterhorn(server: TileServer, tmp_path: Path) -> None:
    """Scenario: New source in Mapterhorn. A source the table of credits lacks does not stop
    the bake: it is credited from Mapterhorn's listing of it, after the table's sources."""
    serve_boston(server, {"zz9": 2.0, "glo30": 30.0})
    fetch(server, tmp_path, BOSTON)
    folder = bake(server, tmp_path, BOSTON)
    for tile in tiles_in(folder).values():
        keys = [s["key"] for s in tile.header["sources"]]
        assert keys == ["glo30", "zz9"]
        listed = tile.header["sources"][1]
        assert listed["name"] == "Example zz9"
        assert listed["producer"] == "Example producer"
        assert listed["licence"] == "Example licence"
        assert listed["kind"] == "bare-earth"
        assert listed["resolution_m"] == 2.0
        assert "Example zz9 by Example producer, Example licence" in tile.header["attribution"]
        assert set(tile.sources.ravel().tolist()) == {2}
    notice = (folder / "terrain.NOTICE.txt").read_text(encoding="utf-8")
    assert "the table of credits has no entry for it" in notice


def test_tile_inside_one_zoom12_tile(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Tile inside one zoom-12 tile."""
    box = box_of(BOSTON)
    server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9"}).encode()
    cells = tiles_over(box, 12)
    index = {}
    for n, (x, y) in enumerate(cells):
        index[(12, x, y)] = coverage_json(
            {"us1zz": 1.0} if n == 0 else {"us1zz": 1.0, "glo30": 30.0}
        )
    server.routes["/mt/coverage-index.pmtiles"] = pmtiles(index)
    for x, y in tiles_over(box, 15):
        lon, lat = tile_lonlat(15, x, y, 512)
        server.routes[f"/mt/15/{x}/{y}.webp"] = terrarium_webp(20.0 + (lat - 42.355) * 1000.0)
    fetch(server, tmp_path, BOSTON)
    folder = bake(server, tmp_path, BOSTON)
    if len(cells) == 1:
        for tile in tiles_in(folder).values():
            assert [s["key"] for s in tile.header["sources"]] == ["us1zz"]
    else:  # pragma: no cover - the box lies in one zoom-12 tile
        pytest.skip("the test box spans more than one zoom-12 tile")


# ------------------------------------------------------------------------- grid mode


NEXT = Area(
    "next-tokyo",
    "A tiny box east of the first",
    Box(139.7520, 35.6800, 139.7540, 35.6815),
    (139.7530, 35.68075),
    (150.0, 120.0),
)


GRID_BOX = (139.7490, 35.6795, 139.7545, 35.6820)
# the fine DEM covers what lies east of here: the next area's tiles list it, the first's not
FINE_EAST = 139.7527


def grid_terrain(tmp_path: Path) -> Path:
    return tmp_path / "baked" / "grid"


def terrain_hashes(strip: Path) -> dict[str, str]:
    return {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in strip.glob("*.terrain.parquet")
    }


def test_same_grid_tile_from_two_areas(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Same grid tile from two areas: a tile both areas hold has the same bytes
    from the second bake."""
    serve_japan(server, GRID_BOX)
    fetch(server, tmp_path, JAPAN, NEXT, mode="grid")
    bake(server, tmp_path, JAPAN, mode="grid")
    strip = tmp_path / "baked" / "grid" / "139"
    first = terrain_hashes(strip)
    bake(server, tmp_path, NEXT, mode="grid")
    second = terrain_hashes(strip)
    shared = set(first) & set(second)
    assert shared and all(first[n] == second[n] for n in shared)
    assert len(second) > len(first)


def test_terrain_facts_of_the_grid(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Terrain facts of a set (grid); Notice of a grid strip: one `set.json` and
    one notice in the grid folder for every strip, neither naming a tile or an area, the
    report in the strip folder counting the area's own tiles."""
    serve_japan(server, GRID_BOX, dem1a_east_of=FINE_EAST)
    fetch(server, tmp_path, JAPAN, NEXT, mode="grid")
    bake(server, tmp_path, JAPAN, mode="grid")
    root = grid_terrain(tmp_path)
    strip = root / "139"
    only_japan = set_of(root)["terrain"]["sources"]
    bake(server, tmp_path, NEXT, mode="grid")
    data = set_of(root)
    assert data["mode"] == "grid" and data["size_m"] == TILE_M and data["unit_m"] == 0.1
    assert set(data) == {"mode", "size_m", "unit_m", "city", "terrain"}
    part = data["terrain"]
    assert set(part) == TERRAIN_PART_FIELDS
    assert part["provider"] == {"name": "gsi", "version": None, "fetched": "2099-01-02"}
    # the grid's sources are those of both areas' tiles: the second area added one
    keys = [s["key"] for s in part["sources"]]
    assert keys == ["gsi-dem1a", "gsi-dem5a"] and [s["key"] for s in only_japan] == ["gsi-dem5a"]
    text = (root / "set.json").read_text(encoding="utf-8")
    assert not any(word in text for word in ("sha256", '"tiles"', '"areas"', ".parquet"))
    # one notice for the grid, none in the strip, and no count, area or tile in it
    notice = (root / "terrain.NOTICE.txt").read_text(encoding="utf-8")
    assert not (strip / "terrain.NOTICE.txt").exists() and not (strip / "set.json").exists()
    assert not list(root.glob("*/set.json")) and not list(tmp_path.rglob("index.json"))
    for item in ("Credit line", "licence:", "Provider: gsi", "Fetched: 2099-01-02", "grid mode"):
        assert item in notice
    for source in part["sources"]:
        assert source["credit"] in notice
    assert not any(word in notice for word in ("points:", "Box of area", "points in all"))
    assert not any(key in notice for key in (JAPAN.key, NEXT.key))
    # the report of the last bake covers that area's own tiles only
    report = json.loads((strip / "terrain.report.json").read_text(encoding="utf-8"))
    own = len(area_tiles(NEXT, TileSettings(mode="grid", size_m=TILE_M), 0.1)[0][1])
    assert "tiles_in_folder" not in report and report["tiles"] == own
    assert 0 < report["points"]["total"] <= own * 21 * 21 and len(terrain_hashes(strip)) > own
    assert report["area"] == NEXT.key


def test_grid_notice_is_the_same_in_either_order(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Either order (the terrain notice): two areas baked into empty grid folders
    in one order and in the other leave the same terrain part and the same notice, which
    credits the sources of both."""
    serve_japan(server, GRID_BOX, dem1a_east_of=FINE_EAST)
    fetch(server, tmp_path, JAPAN, NEXT, mode="grid")
    bake(server, tmp_path, JAPAN, mode="grid")
    bake(server, tmp_path, NEXT, mode="grid")
    one = grid_terrain(tmp_path)
    other_path = tmp_path / "other"
    other_path.mkdir()
    # the second order bakes into its own output folder from the same fetch
    areas = write_areas(tmp_path, JAPAN, NEXT)
    settings_path = bake_file(tmp_path, mode="grid")
    city = BakeSettings.from_mapping(tomllib.loads(settings_path.read_text(encoding="utf-8")))
    for area in (NEXT, JAPAN):
        write_city_tiles(other_path, area, city.tiles, city.unit_m)
        run_terrain_bake(
            area.key,
            tmp_path,
            settings(server),
            settings_path,
            log=lambda _: None,
            areas_dir=areas,
            baked_dir=other_path,
        )
    other = other_path / "grid"
    assert (one / "terrain.NOTICE.txt").read_bytes() == (other / "terrain.NOTICE.txt").read_bytes()
    assert set_of(one)["terrain"] == set_of(other)["terrain"]
    assert (one / "set.json").read_bytes() == (other / "set.json").read_bytes()
    assert terrain_hashes(one / "139") == terrain_hashes(other / "139")
    notice = (one / "terrain.NOTICE.txt").read_text(encoding="utf-8")
    assert "gsi-dem1a" in notice and "gsi-dem5a" in notice


def test_another_fetch_date(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Another fetch date: the grid's terrain part names one date; an area fetched
    on another stops the bake naming it, and nothing is written."""
    serve_japan(server, GRID_BOX)
    fetch(server, tmp_path, JAPAN, mode="grid")
    run(
        server,
        tmp_path,
        [NEXT],
        tiles=TileSettings(mode="grid", size_m=TILE_M),
        now=lambda: NOW + dt.timedelta(days=1),
    )
    bake(server, tmp_path, JAPAN, mode="grid")
    root = grid_terrain(tmp_path)
    assert set_of(root)["terrain"]["provider"]["fetched"] == "2099-01-02"
    before = snapshot(root)
    before_terrain = {n: b for n, b in before.items() if not n.endswith(".city.parquet")}
    with pytest.raises(CliError, match="fetch date '2099-01-02'.*'2099-01-03'"):
        bake(server, tmp_path, NEXT, mode="grid")
    after = snapshot(root)
    assert {n: b for n, b in after.items() if not n.endswith(".city.parquet")} == before_terrain
    assert not list(root.rglob(".terrain.partial"))


# ------------------------------------------------------------------------------- join


def test_joined_grid_equals_the_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Joined grid equals the tiles (synthetic; Kamikōchi in the record)."""
    serve_japan(server, dem1a_east_of=139.7510)
    fetch(server, tmp_path, JAPAN)
    bake(server, tmp_path, JAPAN)
    terrain = settings(server)
    path = join_terrain(
        tmp_path / "baked", JAPAN.key, "point", terrain, *_table(), log=lambda _: None
    )
    joined = read_terrain(path)
    assert joined.header["tile_grid"] == {"mode": "point", "size_m": 100.0}
    assert "tile" not in joined.header
    assert joined.header["extent_m"] == [-100.0, -100.0, 100.0, 100.0]
    i0, j0 = joined.header["first_point"]
    keys = key_grid(joined)
    for (i, j), tile in tiles_in(tmp_path / "baked" / JAPAN.key).items():
        rows = slice(j * 20 - j0, j * 20 - j0 + 21)
        cols = slice(i * 20 - i0, i * 20 - i0 + 21)
        assert np.array_equal(joined.heights[rows, cols], tile.heights)
        assert np.array_equal(keys[rows, cols], key_grid(tile))
    report = json.loads(
        (tmp_path / "baked" / f"{JAPAN.key}.terrain.report.json").read_text("utf-8")
    )
    assert report["points"]["in_no_tile"] == 0
    # the tiles are the terrain files of the set's folder: no index, no hash of one
    assert report["from"] == {"folder": JAPAN.key, "tiles": 4}
    assert joined.header["area"] == {"key": JAPAN.key, "name": JAPAN.key}  # no area file given


def _table() -> tuple[dict[str, dict[str, Any]], str]:
    from citybake_cli.terrain_bake import load_source_table

    return load_source_table()


def test_point_join_names_the_area_it_is_given(server: TileServer, tmp_path: Path) -> None:
    """The joined file's name and box come from the area when the join is given it."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    bake(server, tmp_path, JAPAN)
    path = join_terrain(
        tmp_path / "baked",
        JAPAN.key,
        "point",
        settings(server),
        *_table(),
        log=lambda _: None,
        area=JAPAN,
    )
    assert read_terrain(path).header["area"] == {"key": JAPAN.key, "name": JAPAN.name}
    notice = (tmp_path / "baked" / f"{JAPAN.key}.terrain.NOTICE.txt").read_text(encoding="utf-8")
    assert f"Box of area {JAPAN.key}" in notice


def test_point_no_tile_holds(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Point no tile holds."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    # an L: tile (0, 0) taken out of the set, which has no list of tiles to change
    (folder / "tiles" / "0_0.terrain.parquet").unlink()
    path = join_terrain(
        tmp_path / "baked", JAPAN.key, "point", settings(server), *_table(), log=lambda _: None
    )
    joined = read_terrain(path)
    corner = joined.sources[21:, 21:]
    assert (corner == 0).all() and (joined.heights[21:, 21:] == 0).all()
    report = json.loads(
        (tmp_path / "baked" / f"{JAPAN.key}.terrain.report.json").read_text("utf-8")
    )
    assert report["points"]["in_no_tile"] == 20 * 20


def test_block_edge_across_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Block edge across tiles."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    bake(server, tmp_path, JAPAN)
    terrain = terrain_settings_from(
        tomllib.loads(settings_text(server.base).replace("block_m = 2000.0", "block_m = 150.0"))
    )
    with pytest.raises(
        CliError, match=r"block_m 150 m is not a whole multiple of the tile edge 100 m"
    ):
        join_terrain(tmp_path / "baked", JAPAN.key, "point", terrain, *_table(), log=lambda _: None)
    assert not (tmp_path / "baked" / f"{JAPAN.key}.terrain.parquet").exists()


# a 200 m x 100 m area on the meridian 140: its tiles lie in strips 139 and 140
SPLIT = Area(
    "split-tokyo",
    "An area on a strip border",
    Box(139.9990, 35.6800, 140.0010, 35.6810),
    (140.0, 35.6805),
    (200.0, 100.0),
)


def test_tiles_of_two_strips(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Tiles of two strips: the outline reaches two strips, and the join, which
    takes one strip's tiles, stops naming both."""
    baked = tmp_path / "baked"
    (baked / "grid").mkdir(parents=True)
    write_set_of(
        baked / "grid",
        {
            "mode": "grid",
            "size_m": TILE_M,
            "unit_m": 0.1,
            "terrain": {"provider": {"name": "gsi", "version": None, "fetched": "2099-01-02"}},
        },
    )
    with pytest.raises(CliError, match="strips 139 and 140"):
        join_terrain(
            baked, SPLIT.key, "grid", settings(server), *_table(), log=lambda _: None, area=SPLIT
        )
    assert not list(baked.glob("*.terrain.parquet"))


def strip_tiles(strip: Path) -> dict[tuple[int, int], Any]:
    out = {}
    for path in sorted(strip.glob("*.terrain.parquet")):
        i, j = (int(v) for v in path.name.split(".")[0].split("_"))
        out[(i, j)] = read_terrain(path)
    return out


def test_grid_join_takes_the_tiles_of_the_outline(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Grid join from the outline: the strip holds the terrain tiles of two areas;
    the join of one covers the tiles of its outline only, which it takes from the area file,
    and its report names the strip folder and no hash."""
    serve_japan(server, GRID_BOX, dem1a_east_of=FINE_EAST)
    fetch(server, tmp_path, JAPAN, NEXT, mode="grid")
    bake(server, tmp_path, JAPAN, mode="grid")
    bake(server, tmp_path, NEXT, mode="grid")
    baked = tmp_path / "baked"
    strip = baked / "grid" / "139"
    held = strip_tiles(strip)
    tiles_of = TileSettings(mode="grid", size_m=TILE_M)
    for area in (JAPAN, NEXT):
        [(grid, cells)] = area_tiles(area, tiles_of, 0.1)
        assert 0 < len(cells) < len(held)
        path = join_terrain(
            baked,
            area.key,
            "grid",
            settings(server),
            *_table(),
            log=lambda _: None,
            area=area,
        )
        joined = read_terrain(path)
        assert joined.header["tile_grid"] == {"mode": "grid", "strip": 139, "size_m": TILE_M}
        assert joined.header["area"] == {"key": area.key, "name": area.name}
        assert joined.header["extent_m"] == [
            min(i for i, _ in cells) * TILE_M,
            min(j for _, j in cells) * TILE_M,
            (max(i for i, _ in cells) + 1) * TILE_M,
            (max(j for _, j in cells) + 1) * TILE_M,
        ]
        i0, j0 = joined.header["first_point"]
        keys = key_grid(joined)
        for i, j in cells:
            rows = slice(j * 20 - j0, j * 20 - j0 + 21)
            cols = slice(i * 20 - i0, i * 20 - i0 + 21)
            assert np.array_equal(joined.heights[rows, cols], held[(i, j)].heights)
            assert np.array_equal(keys[rows, cols], key_grid(held[(i, j)]))
        report = json.loads((baked / f"{area.key}.terrain.report.json").read_text(encoding="utf-8"))
        assert report["from"] == {"folder": "grid/139", "tiles": len(cells)}
        assert report["area"] == area.key
        notice = (baked / f"{area.key}.terrain.NOTICE.txt").read_text(encoding="utf-8")
        assert f"Box of area {area.key}" in notice and "strip 139" in notice
    # the grid's own files are as the bakes left them: the join writes none of them
    assert sorted(p.name for p in (baked / "grid").glob("*") if p.is_file()) == [
        "set.json",
        "terrain.NOTICE.txt",
    ]


def test_grid_join_stops_at_a_missing_terrain_tile(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Missing grid terrain tile: a tile of the area's outline without a terrain
    file stops the join, naming it, and nothing is written."""
    serve_japan(server, GRID_BOX)
    fetch(server, tmp_path, JAPAN, mode="grid")
    bake(server, tmp_path, JAPAN, mode="grid")
    baked = tmp_path / "baked"
    [(_, cells)] = area_tiles(JAPAN, TileSettings(mode="grid", size_m=TILE_M), 0.1)
    i, j = cells[len(cells) // 2]
    (baked / "grid" / "139" / f"{i}_{j}.terrain.parquet").unlink()
    before = snapshot(baked)
    with pytest.raises(CliError, match=rf"terrain tile {i}_{j} of the area's outline is missing"):
        join_terrain(
            baked, JAPAN.key, "grid", settings(server), *_table(), log=lambda _: None, area=JAPAN
        )
    assert snapshot(baked) == before
    # without the area the grid join cannot name its tiles
    with pytest.raises(CliError, match="takes the area's tiles from its outline"):
        join_terrain(baked, JAPAN.key, "grid", settings(server), *_table(), log=lambda _: None)


def test_point_set_without_a_terrain_part(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Point set without terrain part: terrain tiles beside a `set.json` that has no
    terrain part (and a set with the part and no tile) are no terrain set; the join stops."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    baked = tmp_path / "baked"
    data = set_of(folder)
    del data["terrain"]
    write_set_of(folder, data)
    before = snapshot(baked)
    with pytest.raises(CliError, match=r"has no terrain tiles.*`citybake bake-terrain tiny-tokyo`"):
        join_terrain(baked, JAPAN.key, "point", settings(server), *_table(), log=lambda _: None)
    assert snapshot(baked) == before
    for path in (folder / "tiles").glob("*.terrain.parquet"):
        path.unlink()
    write_set_of(folder, {**data, "terrain": {"cell_m": 5.0}})
    with pytest.raises(CliError, match="has no terrain tiles"):
        join_terrain(baked, JAPAN.key, "point", settings(server), *_table(), log=lambda _: None)
    assert not list(baked.glob("*.terrain.parquet"))


def test_join_in_the_bake_without_keeping_the_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: keep_tiles false in point mode: the set's terrain tiles, notice, report and
    terrain part go; the city tiles and the other parts of `set.json` stay."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    path = bake(server, tmp_path, JAPAN, output={"join": True, "keep_tiles": False})
    assert path == tmp_path / "baked" / f"{JAPAN.key}.terrain.parquet"
    assert (tmp_path / "baked" / f"{JAPAN.key}.terrain.NOTICE.txt").is_file()
    folder = tmp_path / "baked" / JAPAN.key
    assert not folder.exists() or not list(folder.rglob("*.terrain.parquet"))
    assert not (folder / "terrain.NOTICE.txt").exists()
    assert not (folder / "terrain.report.json").exists()
    assert not (folder / "set.json").exists()  # nothing but the common fields was left
    assert len(list((folder / "tiles").glob("*.city.parquet"))) == 4


def test_join_in_the_grid_bake_keeps_the_shared_tiles(server: TileServer, tmp_path: Path) -> None:
    """Scenario: keep_tiles false in grid mode: the grid's terrain tiles are shared by every
    area and stay, with the terrain part and notice of the grid."""
    serve_japan(server, GRID_BOX)
    fetch(server, tmp_path, JAPAN, NEXT, mode="grid")
    bake(server, tmp_path, NEXT, mode="grid")
    path = bake(server, tmp_path, JAPAN, mode="grid", output={"join": True, "keep_tiles": False})
    baked = tmp_path / "baked"
    assert path == baked / f"{JAPAN.key}.terrain.parquet" and path.is_file()
    strip = baked / "grid" / "139"
    held = {p.name for p in strip.glob("*.terrain.parquet")}
    [(_, own)] = area_tiles(JAPAN, TileSettings(mode="grid", size_m=TILE_M), 0.1)
    [(_, next_own)] = area_tiles(NEXT, TileSettings(mode="grid", size_m=TILE_M), 0.1)
    assert held >= {f"{i}_{j}.terrain.parquet" for i, j in [*own, *next_own]}
    assert "terrain" in set_of(baked / "grid") and (baked / "grid" / "terrain.NOTICE.txt").is_file()
    assert (strip / "terrain.report.json").is_file()


def test_terrain_tiles_removed_keep_the_city_part(server: TileServer, tmp_path: Path) -> None:
    """Scenario: terrain tiles removed after a join: only the terrain part of `set.json`
    goes; a grid's tiles are not removed."""
    from citybake_cli.tile_set import CITY_PART, set_part

    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    folder = bake(server, tmp_path, JAPAN)
    data = set_of(folder)
    common = {name: data[name] for name in COMMON}
    set_part(folder, common, CITY_PART, {"datasets": ["OpenStreetMap"]})
    assert set(set_of(folder)) == {*COMMON, "city", "terrain"}
    remove_terrain_tiles(tmp_path / "baked", JAPAN.key, "grid")  # a grid's tiles stay
    assert len(list(folder.rglob("*.terrain.parquet"))) == 4 and "terrain" in set_of(folder)
    remove_terrain_tiles(tmp_path / "baked", JAPAN.key, "point")
    after = set_of(folder)
    assert "terrain" not in after and after["city"] == {"datasets": ["OpenStreetMap"]}
    assert {name: after[name] for name in COMMON} == common
    assert not list(folder.rglob("*.terrain.parquet"))
    assert not (folder / "terrain.NOTICE.txt").exists()
    assert not (folder / "terrain.report.json").exists()
    assert len(list((folder / "tiles").glob("*.city.parquet"))) == 4


# ------------------------------------------------------------------- anchor points


def deck_in(baked: Path, area: Area, tiles: TileSettings, tile: tuple[int, int], dx: int) -> Any:
    """Tile `tile` of the area's city files in `baked` replaced by a deck cut off the ground at
    its east border, its anchor `dx` units east of the cut; the other tiles empty. Returns the
    anchor's grid cell of 5 m and the tile grid."""
    write_city_tiles(baked, area, tiles)
    [(grid, _)] = area_tiles(area, tiles, 0.1)
    folder = set_folder(baked, area.key) if tiles.mode == "point" else baked / "grid" / "139"
    path = folder / relative_tile(tiles.mode, tile[0], tile[1], CITY)
    path.write_bytes(deck_tile_bytes(grid, tile[0], tile[1], (10 * abs(dx), dx, 0)))
    x0, y0 = grid.corner(*tile)
    return ((x0 + grid.edge + dx) // 50, (y0 + grid.edge // 2) // 50), grid


def points_of(terrain: Any, cell: tuple[int, int]) -> tuple[list[int], list[str]]:
    """The heights and source keys of a cell's four grid points in a terrain tile's grid."""
    i0, j0 = terrain.header["first_point"]
    keys = key_grid(terrain)
    out_h, out_k = [], []
    for di, dj in ((0, 0), (1, 0), (0, 1), (1, 1)):
        r, c = cell[1] + dj - j0, cell[0] + di - i0
        out_h.append(int(terrain.heights[r, c]))
        out_k.append(str(keys[r, c]))
    return out_h, out_k


def anchor_points_of(terrain: Any) -> tuple[list[int], list[str | None]]:
    """A terrain header's anchor heights and their source keys ('' without data, None where
    no terrain is baked)."""
    names = [""] + [s["key"] for s in terrain.header["sources"]]
    return terrain.header["anchor_heights"], [
        names[s] if s >= 0 else None for s in terrain.header["anchor_sources"]
    ]


POINT_TILES = TileSettings(size_m=TILE_M)


def test_anchor_inside_the_area(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Anchor inside the area; Anchor in the neighbouring tile (a bake)."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    cell, _ = deck_in(tmp_path / "baked", JAPAN, POINT_TILES, (-1, 0), 300)
    folder = bake(server, tmp_path, JAPAN)
    found = tiles_in(folder)
    west, east = found[(-1, 0)], found[(0, 0)]
    assert west.header["anchor_cells"] == list(cell)
    assert anchor_points_of(west) == points_of(east, cell)
    others = [t for k, t in found.items() if k != (-1, 0)]
    assert all("anchor_cells" not in t.header for t in others)
    report = json.loads((folder / "terrain.report.json").read_text(encoding="utf-8"))
    assert report["points"]["around_anchors"] == 4


def grid_pair(server: TileServer, tmp_path: Path) -> tuple[Path, Any, tuple[int, int], Any]:
    """Tokyo's tiny area and the area east of it in one strip, with their city tiles and
    terrain fetched (each over its own tiles): the strip folder, the tile settings, the tile
    of the tiny area at its east edge and the tile of the next area east of it."""
    serve_japan(server, (139.7490, 35.6795, 139.7560, 35.6820))
    grid_tiles = TileSettings(mode="grid", size_m=TILE_M)
    baked = tmp_path / "baked"
    [(_, cells)] = area_tiles(JAPAN, grid_tiles, 0.1)
    [(_, next_cells)] = area_tiles(NEXT, grid_tiles, 0.1)
    write_city_tiles(baked, NEXT, grid_tiles)
    write_city_tiles(baked, JAPAN, grid_tiles)
    east = max(cells)
    beyond = (east[0] + 1, east[1])
    assert beyond in next_cells and beyond not in cells
    run(server, tmp_path, [JAPAN], tiles=grid_tiles)
    run(server, tmp_path, [NEXT], tiles=grid_tiles)
    return baked / "grid" / "139", grid_tiles, east, beyond


def test_anchor_in_another_areas_tile(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Anchor in another area's tile: the tiny area's edge tile holds a deck whose
    anchor lies 60 m into the next area's tile; its four points are those of the next area's
    terrain tile (here the tiny area's fetch covers them too; `far_pair` puts an anchor past
    it)."""
    strip, grid_tiles, east, beyond = grid_pair(server, tmp_path)
    bake(server, tmp_path, NEXT, mode="grid")
    cell, _ = deck_in(tmp_path / "baked", JAPAN, grid_tiles, east, 600)
    bake(server, tmp_path, JAPAN, mode="grid")
    near = read_terrain(strip / relative_tile("grid", east[0], east[1], ".terrain.parquet"))
    there = read_terrain(strip / relative_tile("grid", beyond[0], beyond[1], ".terrain.parquet"))
    assert near.header["anchor_cells"] == list(cell)
    assert anchor_points_of(near) == points_of(there, cell)


def test_neighbour_area_baked_later(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Neighbour area baked later: the tiny area's terrain baked while its edge tile
    has no anchor beyond; the next area's city bake completes that seam (the deck's anchor in
    its tile), and its terrain bake brings the tiny area's terrain tile up to date, only its
    header changed."""
    strip, grid_tiles, east, beyond = grid_pair(server, tmp_path)
    bake(server, tmp_path, JAPAN, mode="grid")
    path = strip / relative_tile("grid", east[0], east[1], ".terrain.parquet")
    before = path.read_bytes()
    assert "anchor_cells" not in read_terrain(before).header
    # the seams of the next area's city bake: the edge tile's deck now holds its anchor
    cell, _ = deck_in(tmp_path / "baked", JAPAN, grid_tiles, east, 600)
    bake(server, tmp_path, NEXT, mode="grid")
    after = read_terrain(path)
    there = read_terrain(strip / relative_tile("grid", beyond[0], beyond[1], ".terrain.parquet"))
    assert after.header["anchor_cells"] == list(cell)
    assert anchor_points_of(after) == points_of(there, cell)
    now = path.read_bytes()
    start = len(before) - 8 - int.from_bytes(before[-8:-4], "little")
    assert now[:start] == before[:start]  # only its header written again
    report = json.loads((strip / "terrain.report.json").read_text(encoding="utf-8"))
    assert report["tiles_brought_up_to_date"] == 1 and report["area"] == NEXT.key
    # no list of tiles to bring up to date: the bake went by the files
    assert not list(tmp_path.rglob("index.json"))


# a tiny box 3 km east of the tiny area in Tokyo, past its terrain fetch
FAR = Area(
    "far-tokyo",
    "A tiny box 3 km east of the first",
    Box(139.7835, 35.6800, 139.7855, 35.6815),
    (139.7845, 35.68075),
    (150.0, 120.0),
)


def far_pair(
    server: TileServer, tmp_path: Path
) -> tuple[Path, tuple[int, int], tuple[int, int], tuple[int, int]]:
    """The tiny area and the far one in one strip with their city tiles and terrain fetched,
    the tiny area's edge tile holding a deck whose anchor lies in the far area's first tile,
    past the tiny area's fetch: the strip folder, the edge tile, the anchor's cell and the
    far area's tile that holds it."""
    serve_japan(server, (139.7490, 35.6795, 139.7870, 35.6820))
    grid_tiles = TileSettings(mode="grid", size_m=TILE_M)
    baked = tmp_path / "baked"
    [(grid, cells)] = area_tiles(JAPAN, grid_tiles, 0.1)
    [(far_grid, far_cells)] = area_tiles(FAR, grid_tiles, 0.1)
    assert far_grid.strip == grid.strip
    write_city_tiles(baked, FAR, grid_tiles)
    east = max(cells)
    target = min(c for c in far_cells if c[1] == east[1])
    dx = (target[0] - east[0] - 1) * grid.edge + grid.edge // 2
    cell, _ = deck_in(baked, JAPAN, grid_tiles, east, dx)
    run(server, tmp_path, [JAPAN], tiles=grid_tiles)
    run(server, tmp_path, [FAR], tiles=grid_tiles)
    return baked / "grid" / str(grid.strip), east, cell, target


def test_anchor_where_no_terrain_is_baked(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Anchor where no terrain is baked; Neighbour's terrain baked later: the tiny
    area's edge tile holds a deck landing in a tile of the far area, whose terrain is not
    baked and which the tiny area's fetch does not cover; the bake goes on with the anchor's
    four points without data, and the far area's terrain bake fills them in, only the header
    of the tiny area's tile written again."""
    strip, east, cell, beyond = far_pair(server, tmp_path)
    bake(server, tmp_path, JAPAN, mode="grid")
    path = strip / relative_tile("grid", east[0], east[1], ".terrain.parquet")
    before = path.read_bytes()
    near = read_terrain(before)
    assert near.header["anchor_cells"] == list(cell)
    assert anchor_points_of(near) == ([0, 0, 0, 0], [None, None, None, None])
    assert near.header["anchor_sources"] == [-1, -1, -1, -1]
    report = json.loads((strip / "terrain.report.json").read_text(encoding="utf-8"))
    assert report["anchor_cells_without_terrain"] == 1
    bake(server, tmp_path, FAR, mode="grid")
    there = read_terrain(strip / relative_tile("grid", beyond[0], beyond[1], ".terrain.parquet"))
    now = path.read_bytes()
    assert anchor_points_of(read_terrain(now)) == points_of(there, cell)
    start = len(before) - 8 - int.from_bytes(before[-8:-4], "little")
    assert now[:start] == before[:start]  # only its header written again
    report = json.loads((strip / "terrain.report.json").read_text(encoding="utf-8"))
    assert report["anchor_cells_without_terrain"] == 0
    assert report["tiles_brought_up_to_date"] == 1


def test_anchor_from_a_source_this_fetch_lacks(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Anchor from a source this fetch lacks: the far area's terrain tile names its
    sources otherwise than the tiny area's fetch; the tiny area's edge tile takes the anchor's
    points with those sources, lists them with `points` 0 and credits them."""
    from citybake_cli.terrain_bake import attribution_of
    from citymap.terrain import HEADER_KEY as TERRAIN_KEY
    from citymap.writer import rewrite_header

    strip, east, cell, beyond = far_pair(server, tmp_path)
    bake(server, tmp_path, FAR, mode="grid")
    there_path = strip / relative_tile("grid", beyond[0], beyond[1], ".terrain.parquet")
    data = there_path.read_bytes()
    sources = [dict(s) for s in read_terrain(data).header["sources"]]
    for n, source in enumerate(sources):
        source.update(key=f"elsewhere-{n}", name=f"Elsewhere {n}", credit=f"Elsewhere data {n}")
    changes = {"sources": sources, "attribution": attribution_of(sources)}
    there_path.write_bytes(rewrite_header(data, changes, TERRAIN_KEY))
    bake(server, tmp_path, JAPAN, mode="grid")
    near = read_terrain(strip / relative_tile("grid", east[0], east[1], ".terrain.parquet"))
    heights, keys = anchor_points_of(near)
    assert (heights, keys) == points_of(read_terrain(there_path), cell)
    assert keys and all(k is not None and k.startswith("elsewhere-") for k in keys)
    listed = {s["key"]: s for s in near.header["sources"]}
    for key in set(keys):
        assert listed[key]["points"] == 0
        assert listed[key]["credit"] in near.header["attribution"]


def test_anchor_past_the_fetch_in_a_point_set(server: TileServer, tmp_path: Path) -> None:
    """A point set whose city tile holds an anchor past its terrain fetch (3 km past the area):
    the bake goes on, the anchor's points without data."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    cell, _ = deck_in(tmp_path / "baked", JAPAN, POINT_TILES, (0, 0), 30_000)
    folder = bake(server, tmp_path, JAPAN)
    tile = read_terrain(folder / "tiles" / "0_0.terrain.parquet")
    assert tile.header["anchor_cells"] == list(cell)
    assert anchor_points_of(tile) == ([0, 0, 0, 0], [None, None, None, None])


def test_terrain_baked_before_the_city(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Terrain baked before the city."""
    serve_japan(server)
    fetch(server, tmp_path, JAPAN)
    with pytest.raises(CliError, match=r"tiny-tokyo.*`citybake bake tiny-tokyo`"):
        run_terrain_bake(
            JAPAN.key,
            tmp_path,
            settings(server),
            bake_file(tmp_path),
            log=lambda _: None,
            areas_dir=write_areas(tmp_path, JAPAN),
        )
    assert not (tmp_path / "baked").exists() or not list((tmp_path / "baked").rglob("*.parquet"))


def test_city_tiles_removed_by_the_bakes_join(server: TileServer, tmp_path: Path) -> None:
    """Scenario: City tiles removed by the bake's join: the terrain tiles hold no anchor, the
    joined terrain file samples the joined city file's anchor from the fetch, as a terrain
    tile beside the city tile would hold it."""
    west, south, east, north = box_of(JAPAN)
    serve_japan(server, (west, south, east + 0.005, north))
    # the set as the bake leaves it with its tiles: the deck's tile holds the anchor
    kept = tmp_path / "kept"
    kept.mkdir()
    # the deck's anchor 30 m east of the area, inside the fetch's sampling margin
    cell, grid = deck_in(kept / "baked", JAPAN, POINT_TILES, (0, 0), 300)
    run(server, kept, [JAPAN], tiles=POINT_TILES)
    beside = read_terrain(bake(server, kept, JAPAN) / "tiles" / "0_0.terrain.parquet")
    # the same area whose city tiles the join removed: its joined city file alone
    baked = tmp_path / "baked"
    baked.mkdir()
    tiles = [(-1, -1), (0, -1), (-1, 0), (0, 0)]
    (baked / f"{JAPAN.key}.city.parquet").write_bytes(
        joined_deck_bytes(grid, tiles, 0, 0, (3000, 300, 0))
    )
    run(server, tmp_path, [JAPAN], tiles=POINT_TILES)
    path = run_terrain_bake(
        JAPAN.key,
        tmp_path,
        settings(server),
        bake_file(tmp_path, output={"join": True, "keep_tiles": False}),
        log=lambda _: None,
        areas_dir=write_areas(tmp_path, JAPAN),
    )
    joined = read_terrain(path)
    assert joined.header["anchor_cells"] == list(cell)
    assert anchor_points_of(joined) == anchor_points_of(beside)
    assert not list(baked.rglob("*.terrain.parquet"))[1:]  # the joined file alone


def test_joined_terrain_of_a_viaduct_leaving_the_set(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Viaduct leaving the set (the joined terrain file): the anchor of the joined
    city file's cut end at the east border, as its east terrain tile holds it."""
    west, south, east, north = box_of(JAPAN)
    serve_japan(server, (west, south, east + 0.005, north))
    baked = tmp_path / "baked"
    cell, grid = deck_in(baked, JAPAN, POINT_TILES, (0, 0), 300)
    run(server, tmp_path, [JAPAN], tiles=POINT_TILES)
    folder = bake(server, tmp_path, JAPAN)
    tiles = [(-1, -1), (0, -1), (-1, 0), (0, 0)]
    (baked / f"{JAPAN.key}.city.parquet").write_bytes(
        joined_deck_bytes(grid, tiles, 0, 0, (3000, 300, 0))
    )
    path = join_terrain(baked, JAPAN.key, "point", settings(server), *_table(), log=lambda _: None)
    joined = read_terrain(path)
    tile = read_terrain(folder / "tiles" / "0_0.terrain.parquet")
    assert joined.header["anchor_cells"] == tile.header["anchor_cells"] == list(cell)
    assert anchor_points_of(joined) == anchor_points_of(tile)
    names = {s["key"]: s["points"] for s in joined.header["sources"]}
    assert set(anchor_points_of(joined)[1]) <= set(names)
