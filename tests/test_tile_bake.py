"""The bake by tiles on synthetic fetches: chunks, heights over the margin, the tiles and
their headers, credits and side files, the set's folder, `set.json`, notice and report.

Most scenarios read one synthetic bake of Tokyo's 10 x 10 km area in 1 km tiles (100 tiles
in four chunks), made once for the module through the command with the shipped settings."""

from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow.parquet as pq
import pytest
import shapely

import citybake_cli.tile_bake as tile_bake_module
from citybake.errors import CitybakeError
from citybake.layers import water_lines
from citybake.projection import AreaProjection
from citybake.settings import TileSettings
from citybake.tiles import TileGrid
from citybake.timing import StepTimer
from citybake_cli.areas import area_from_mapping, area_tiles
from citybake_cli.bake import stats_of
from citybake_cli.fetch import latest_fetch
from citybake_cli.main import main
from citybake_cli.raw_read import raw_from_table, read_region, region_box
from citybake_cli.tile_set import read_sources, tile_places
from citybake_cli.warning import area_chunks, chunks_of
from citymap import read_city
from tile_bake_fixture import (
    REPO,
    TOKYO,
    Place,
    area,
    bake_into,
    fetched,
    hashes,
    rich_rows,
    road,
    settings_file,
    shipped_settings,
    source,
    write_area,
)
from tile_fixture import rows_of

RELEASE = "2099-01-01.0"
PLACE = Place()


# ------------------------------------------------------------------------------ fixtures


@pytest.fixture(scope="module")
def tokyo(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    """Tokyo's area in 1 km tiles, baked with the shipped settings and `--ids`."""
    root = tmp_path_factory.mktemp("tokyo")
    areas = root / "areas"
    areas.mkdir()
    shutil.copy(REPO / "areas" / "tokyo.toml", areas / "tokyo.toml")
    the_area = area_from_mapping(
        "tokyo", {"name": "Tokyo", "anchor": list(TOKYO), "size_m": [1e4, 1e4]}
    )
    data = fetched(root, [the_area], rich_rows(PLACE))
    code = main(
        ["bake", "tokyo", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(REPO / "bake.toml"), "--ids"]
    )
    assert code == 0
    folder = data / "baked" / "tokyo"
    return {
        "root": root,
        "data": data,
        "areas": areas,
        "folder": folder,
        "tiles": folder / "tiles",
        "set": json.loads((folder / "set.json").read_text(encoding="utf-8")),
        "report": json.loads((folder / "report.json").read_text(encoding="utf-8")),
        "notice": (folder / "NOTICE.txt").read_text(encoding="utf-8"),
    }


def tile(setup: dict[str, Any], i: int, j: int) -> Any:
    return read_city(setup["tiles"] / f"{i}_{j}.city.parquet")


def layer_rows(setup: dict[str, Any], i: int, j: int, name: str) -> list[Any]:
    layer = tile(setup, i, j).layers.get(name)
    return [] if layer is None else rows_of(layer)


@pytest.fixture
def small(tmp_path: Path) -> dict[str, Any]:
    """A 2 x 2 km area at Tokyo's anchor (four 1 km tiles), fetched and baked once, with a
    settings file of chunks of one tile (four chunks)."""
    the_area = area("small", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    areas = write_area(
        tmp_path / "areas", "small", f"anchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n"
    )
    settings = settings_file(tmp_path / "bake.toml", tiles={"chunk": 1})
    setup = {"data": data, "areas": areas, "settings": settings, "area": the_area}
    assert run_small(setup) == 0
    return setup


def run_small(setup: dict[str, Any], *extra: str) -> int:
    return main(
        ["bake", "small", "--data-dir", str(setup["data"]), "--areas-dir", str(setup["areas"])]
        + ["--settings", str(setup["settings"]), *extra]
    )


# ------------------------------------------------------------------------------- chunks


def test_chunks_of_a_test_area(tokyo: dict[str, Any]) -> None:
    """Scenario: Chunks of a test area."""
    found = area_tiles(area("t", TOKYO, 10_000), TileSettings(), 0.1)
    chunks = area_chunks(found, 8)
    assert [(c.columns, c.rows) for c in chunks] == [
        ((-5, -1), (-5, -1)),
        ((0, 4), (-5, -1)),
        ((-5, -1), (0, 4)),
        ((0, 4), (0, 4)),
    ]
    assert all(len(c.tiles) == 25 for c in chunks)
    baked = [(tuple(c["columns"]), tuple(c["rows"]), c["tiles"]) for c in tokyo["report"]["chunks"]]
    assert baked == [(c.columns, c.rows, 25) for c in chunks]


def test_chunks_of_a_large_area() -> None:
    """Scenario: Chunks of a large area."""
    ((grid, tiles),) = area_tiles(area("large", (100.52, 13.745), 100_000), TileSettings(), 0.1)
    assert len(tiles) == 10_000
    chunks = chunks_of(grid, tiles, 8)
    assert len(chunks) == 169
    lengths = sorted({c.columns[1] - c.columns[0] + 1 for c in chunks}, reverse=True)
    assert lengths == [8, 7]
    columns = [c.columns for c in chunks[:13]]
    assert [b - a + 1 for a, b in columns] == [8] * 9 + [7] * 4


def test_raw_rows_shuffled(tmp_path: Path) -> None:
    """Scenario: Raw rows shuffled."""
    the_area = area("shuffle", TOKYO, 4000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    folder = latest_fetch(data, "shuffle")
    _, _ = bake_into(data, "shuffle", the_area, tmp_path / "by-place")
    # the same rows in a seeded random order, in small row groups
    rng = np.random.default_rng(26)
    manifest_path = folder / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for name, entry in manifest["types"].items():
        path = folder / entry["file"]
        table = pq.read_table(path)
        order = rng.permutation(table.num_rows)
        pq.write_table(table.take(order), path, row_group_size=2, compression="zstd")
        entry["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
        assert name
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    bake_into(data, "shuffle", the_area, tmp_path / "shuffled")
    left = hashes(tmp_path / "by-place" / "shuffle" / "tiles")
    right = hashes(tmp_path / "shuffled" / "shuffle" / "tiles")
    assert left == right and len(left) == 2 * 16


# ------------------------------------------------------------------------------ heights


def rail_rows(place: Place) -> dict[str, list[dict[str, Any]]]:
    """A rail viaduct at level 6 starting 1 km east of a 2 km area, its ramp (39 m at 3.5 %,
    1 114 m) reaching into the area's edge tile; and a road deck whose ramp starts on a
    segment outside the area's west edge."""
    p = place
    rows = rich_rows(place)
    rows["segment"] = [
        {
            "id": "rail-approach",
            "geometry": p.line((-800, 200), (2000, 200)),
            "subtype": "rail",
            "class": "standard_gauge",
            "connectors": [{"connector_id": "portal", "at": 1.0}],
            "sources": source(record="rail-approach"),
        },
        {
            "id": "rail-viaduct",
            "geometry": p.line((2000, 200), (3500, 200)),
            "subtype": "rail",
            "class": "standard_gauge",
            "rail_flags": [{"values": ["is_bridge"], "between": None}],
            "level_rules": [{"value": 6, "between": None}],
            "connectors": [{"connector_id": "portal", "at": 0.0}],
            "sources": source(record="rail-viaduct"),
        },
        road("deck-approach", p.line((-1500, -300), (-980, -300)), links=[("d", 1.0)]),
        road(
            "deck",
            p.line((-980, -300), (-500, -300)),
            links=[("d", 0.0)],
            road_flags=[{"values": ["is_bridge"], "between": None}],
            level_rules=[{"value": 1, "between": None}],
        ),
    ]
    return rows


@pytest.fixture(scope="module")
def ramps(tmp_path_factory: pytest.TempPathFactory) -> dict[str, Any]:
    root = tmp_path_factory.mktemp("ramps")
    small_area = area("ramps", TOKYO, 2000)
    large_area = area("ramps", TOKYO, 6000)
    data = fetched(root, [large_area], rail_rows(PLACE))
    bake_into(data, "ramps", small_area, root / "small")
    bake_into(data, "ramps", large_area, root / "large")
    return {"small": root / "small" / "ramps", "large": root / "large" / "ramps"}


def piece_in(folder: Path, i: int, j: int, name: str = "segments") -> list[Any]:
    layer = read_city(folder / "tiles" / f"{i}_{j}.city.parquet").layers.get(name)
    return [] if layer is None else rows_of(layer)


def test_ramp_from_outside_the_area(ramps: dict[str, Any]) -> None:
    """Scenario: Ramp from outside the area."""
    rail = [r for r in piece_in(ramps["small"], 0, 0) if r.parts[0][-1][0] == 10_000]
    (edge,) = rail  # the rail's piece ending at the tile's east border, the area's edge
    assert edge.zs and edge.zs[-1] > 0  # it rises toward the viaduct 1 km outside the area
    # the ramp of 39 m at 3.5 % starts 1 114 m before the viaduct, at x = 886 m: at the
    # area's edge it is 114 m along
    assert edge.zs[-1] / 10 == pytest.approx(114.3 * 0.035, abs=0.5)
    # as deep inside a larger area, but for the anchor at its seam: the small area holds no
    # tile beyond its edge, the large one the viaduct's landing
    from citybake_cli.tile_bake import same_but_seams

    small = (ramps["small"] / "tiles" / "0_0.city.parquet").read_bytes()
    large = (ramps["large"] / "tiles" / "0_0.city.parquet").read_bytes()
    assert same_but_seams(small, large)
    assert hashes(ramps["small"] / "tiles", "0_0.sources.*") == hashes(
        ramps["large"] / "tiles", "0_0.sources.*"
    )


def test_heights_before_clipping(ramps: dict[str, Any]) -> None:
    """Scenario: Heights before clipping."""
    (deck_piece,) = [r for r in piece_in(ramps["small"], -1, -1) if r.columns["cut_start"] != 0]
    # the approach starts 500 m outside the area; the ramp's piece in the area's tile starts
    # at the tile border x = -1 000, 20 m before the deck, 20 m at 6 % below its 6.5 m
    assert deck_piece.parts[0][0][0] == -10_000
    assert deck_piece.zs[0] / 10 == pytest.approx(6.5 - 20 * 0.06, abs=0.1)
    assert deck_piece.zs[-1] / 10 == pytest.approx(6.5, abs=0.05)


def test_segment_in_two_chunks(tokyo: dict[str, Any]) -> None:
    """Scenario: Segment in two chunks."""
    west = [r for r in layer_rows(tokyo, -1, 1, "segments") if r.parts[0][-1] == (0, 15_000)]
    east = [r for r in layer_rows(tokyo, 0, 1, "segments") if r.parts[0][0] == (0, 15_000)]
    (w,) = west
    (e,) = east
    assert w.columns["line_key"] == e.columns["line_key"]  # the viaduct, cut at x = 0
    assert w.zs[-1] == e.zs[0] == 65  # 6.5 m on both sides of the chunk border


def same_tiles(a: Path, b: Path) -> None:
    left, right = hashes(a / "tiles"), hashes(b / "tiles")
    assert left == right and left


def test_chunks_of_2_and_8_tiles(tmp_path: Path) -> None:
    """Scenario: Chunks of 2 and 8 tiles."""
    the_area = area("six", TOKYO, 6000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    two = shipped_settings(tiles={"chunk": 2})
    eight = shipped_settings(tiles={"chunk": 8})
    _, report_two = bake_into(data, "six", the_area, tmp_path / "two", two)
    _, report_eight = bake_into(data, "six", the_area, tmp_path / "eight", eight)
    assert len(report_two["chunks"]) == 9 and len(report_eight["chunks"]) == 1
    same_tiles(tmp_path / "two" / "six", tmp_path / "eight" / "six")
    assert report_two["layers"] == report_eight["layers"]


# -------------------------------------------------------------------------------- tiles


def test_test_area_in_1_km_tiles(tokyo: dict[str, Any]) -> None:
    """Scenario: Test area in 1 km tiles."""
    found = tile_places(tokyo["folder"], "point")
    assert sorted(found) == [(i, j) for i in range(-5, 5) for j in range(-5, 5)]
    assert found == sorted(found, key=lambda t: (t[1], t[0]))  # by j, then i


def test_road_leaving_a_polygon_area(tmp_path: Path) -> None:
    """Scenario: Road leaving a polygon area."""
    corners = [PLACE.at(x, y) for x, y in ((0, -1500), (1500, 0), (0, 1500), (-1500, 0))]
    the_area = area_from_mapping(
        "diamond",
        {"name": "Diamond", "anchor": list(TOKYO), "polygon": [list(c) for c in corners]},
    )
    rows = rich_rows(PLACE)
    rows["segment"] = [road("s-out", PLACE.line((0, 200), (2500, 200)))]
    data = fetched(tmp_path, [the_area], rows)
    folder, _ = bake_into(data, "diamond", the_area, tmp_path / "baked")
    # the road leaves the diamond at x = 1 300 m, in the middle of tile (1, 0); straight in
    # degrees, it bends by under a unit in the anchor's projection, and the vertices kept at
    # the lattice of `reach_m` (1 400 m) keep that bend
    (piece,) = piece_in(folder, 1, 0)
    (x0, y0), (x1, y1) = piece.parts[0][0], piece.parts[0][-1]
    assert (x0, x1) == (10_000, 20_000) and abs(y0 - 2_000) <= 1 and abs(y1 - 2_000) <= 1
    assert not (folder / "tiles" / "2_0.city.parquet").exists()  # past the area's tiles


def test_header_settings_of_a_tile(tmp_path: Path) -> None:
    """Scenario: Header settings of a tile."""
    the_area = area("wide", TOKYO, 2000)
    settings = shipped_settings(tiles={"margin_m": 6000.0})
    data = fetched(tmp_path, [the_area], rich_rows(PLACE), settings=settings)
    folder, _ = bake_into(data, "wide", the_area, tmp_path / "baked", settings)
    for path in sorted((folder / "tiles").glob("*.city.parquet")):
        header = read_city(path).header
        text = json.dumps(header["settings"])
        assert "margin" not in text and "chunk" not in text and "join" not in text
        assert "tiles" not in header["settings"] and "output" not in header["settings"]
    held = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    assert held["city"]["margin_m"] == 6000.0 and held["city"]["chunk"] == 8
    assert "margin" not in json.dumps(held["city"]["settings"])


def test_extent_of_a_tile(tokyo: dict[str, Any]) -> None:
    """Scenario: Extent of a tile."""
    header = tile(tokyo, -2, 3).header
    assert header["extent_m"] == [-2000.0, 3000.0, -1000.0, 4000.0]
    assert header["tile"]["i"] == -2 and header["tile"]["j"] == 3


def test_credit_of_one_tile(tokyo: dict[str, Any]) -> None:
    """Scenario: Credit of one tile."""
    alone = tile(tokyo, -1, 0).header["attribution"]
    both = tile(tokyo, 0, 0).header["attribution"]
    assert "OpenStreetMap" in alone and "Microsoft" not in alone
    assert "OpenStreetMap" in both and "Microsoft" in both
    # the tile's datasets are in its side file, no list outside the tiles holds them
    assert side_datasets(tokyo, -1, 0) == {"OpenStreetMap"}
    assert side_datasets(tokyo, 0, 0) == {"OpenStreetMap", "Microsoft ML Buildings"}


def side_datasets(setup: dict[str, Any], i: int, j: int) -> set[str]:
    sources = read_sources(setup["tiles"] / f"{i}_{j}.sources.parquet")
    return {d for s in sources for d in s.datasets} | {
        s.first_dataset for s in sources if s.first_dataset
    }


def test_side_file_agrees_with_the_header(tokyo: dict[str, Any]) -> None:
    """Scenario: Side file agrees with the header."""
    from citybake_cli.bake import load_attribution

    table, _ = load_attribution()
    named_in_set: set[str] = set()
    for i, j in tile_places(tokyo["folder"], "point"):
        city = read_city(tokyo["tiles"] / f"{i}_{j}.city.parquet")
        sources = read_sources(tokyo["tiles"] / f"{i}_{j}.sources.parquet")
        expected = [
            (layer.code, n) for layer in city.layers.values() for n in range(layer.feature_count)
        ]
        assert [(s.layer, s.index) for s in sources] == expected
        named = side_datasets(tokyo, i, j)
        credited = {d for d in table if table[d].credit in city.header["attribution"]}
        assert named == credited
        named_in_set |= named
    assert named_in_set == set(tokyo["set"]["city"]["datasets"])


def test_side_file_matches(tokyo: dict[str, Any]) -> None:
    """Scenario: Side file matches."""
    for path in sorted(tokyo["tiles"].glob("*.city.parquet")):
        city = read_city(path)
        stem = path.name.removesuffix(".city.parquet")
        lines = (tokyo["tiles"] / f"{stem}.ids.tsv").read_text(encoding="utf-8").splitlines()[1:]
        expected = [
            (name, n) for name, layer in city.layers.items() for n in range(layer.feature_count)
        ]
        assert [(line.split("\t")[0], int(line.split("\t")[1])) for line in lines] == expected


def test_filter_after_projection(tokyo: dict[str, Any]) -> None:
    """Scenario: Filter after projection."""
    # 12 m² across the border x = -2 000: measured whole, kept whole in the tile of its
    # box centre; its two halves of 6 m² each would both be below the minimum
    (split,) = layer_rows(tokyo, -2, 3, "buildings")
    xs = [x for x, _ in split.parts[0]]
    assert min(xs) == -20_020 and max(xs) == -19_980
    assert tokyo["report"]["layers"]["buildings"]["dropped"]["below minimum area"] == 1


def test_densified_before_projecting() -> None:
    """Scenario: Densified before projecting."""
    from citybake.layers import green_areas
    from citybake.layers.base import RawLayer

    # a forest with an edge of about 2.9 km along a parallel, 2 km north of the anchor
    west, east = PLACE.at(-1450, 2000), PLACE.at(1450, 2000)
    north_lat = PLACE.at(0, 2500)[1]
    forest = shapely.Polygon([west, east, (east[0], north_lat), (west[0], north_lat)])
    raw = RawLayer(
        values={
            "id": np.array(["f"], dtype=object),
            "raw_type": np.array(["land_cover"], dtype=object),
            "subtype": np.array(["forest"], dtype=object),
            "class": np.array([None], dtype=object),
            "cartography": np.array([{"min_zoom": 8}], dtype=object),
            "geometry_wkb": np.array([shapely.to_wkb(forest)], dtype=object),
        }
    )
    projection = AreaProjection.for_area(TOKYO, (10_000.0, 10_000.0))
    out = green_areas.bake(raw, projection, shipped_settings(), StepTimer())
    ring = list(zip(out.geometry.x.tolist(), out.geometry.y.tolist(), strict=True))
    for t in (1 / 3, 2 / 3):  # the edge in three pieces, divided in degrees
        lon = west[0] + (east[0] - west[0]) * t
        x, y = projection.forward(np.array([lon]), np.array([west[1]]))
        assert (round(float(x[0]) * 10), round(float(y[0]) * 10)) in ring
    assert len(ring) == 4 + 2 + 2  # both long edges divided, the short ones not


def test_lines_simplified_before_cutting(tokyo: dict[str, Any]) -> None:
    """Scenario: Lines simplified before cutting."""
    folder = latest_fetch(tokyo["data"], "tokyo")
    grid = TileGrid.point(TOKYO, 1000.0, 0.1)
    box = region_box(grid, (-5000.0, -5000.0, 5000.0, 5000.0))
    table, _ = read_region(folder / "water.parquet", list(water_lines.COLUMNS), box)
    raw = raw_from_table(table, water_lines.COLUMNS)
    projection = AreaProjection(grid.tm, (-5000.0, -5000.0, 5000.0, 5000.0))
    whole = water_lines.bake(raw, projection, shipped_settings(), StepTimer()).geometry
    vertices = set(zip(whole.x.tolist(), whole.y.tolist(), strict=True))
    pieces = [r for i in range(-3, 1) for r in layer_rows(tokyo, i, -3, "water_lines")]
    assert len(pieces) == 4  # the river crosses three borders
    for piece in pieces:
        for x, y in piece.parts[0]:
            assert (x, y) in vertices or x % 10_000 == 0 or y % 10_000 == 0


# ------------------------------------------------------------------------- set folder


def test_tokyo_baked(tokyo: dict[str, Any]) -> None:
    """Scenario: Tokyo baked."""
    names = sorted(p.name for p in tokyo["tiles"].glob("*.city.parquet"))
    sides = sorted(p.name for p in tokyo["tiles"].glob("*.sources.parquet"))
    stems = sorted(f"{i}_{j}" for i in range(-5, 5) for j in range(-5, 5))
    assert names == sorted(f"{s}.city.parquet" for s in stems)
    assert sides == sorted(f"{s}.sources.parquet" for s in stems)
    for name in ("set.json", "NOTICE.txt", "report.json"):
        assert (tokyo["folder"] / name).is_file()
    assert not list(tokyo["folder"].rglob("index.json"))


def fake_terrain(folder: Path, size_m: float = 1000.0) -> dict[str, str]:
    """Terrain files and a terrain part in `set.json`, for the city bake to keep."""
    tiles = folder / "tiles"
    tiles.mkdir(parents=True, exist_ok=True)
    (tiles / "0_0.terrain.parquet").write_bytes(b"terrain tile")
    (folder / "terrain.NOTICE.txt").write_text("terrain notice\n", encoding="utf-8")
    (folder / "terrain.report.json").write_text("{}\n", encoding="utf-8")
    grid = TileGrid.point(TOKYO, size_m, 0.1)
    data = {
        "mode": "point",
        "system": grid.system(),
        "anchor": list(TOKYO),
        "size_m": size_m,
        "unit_m": 0.1,
        "terrain": {"provider": "synthetic", "sources": ["synthetic"]},
    }
    (folder / "set.json").write_text(json.dumps(data), encoding="utf-8")
    return hashes(folder, "*terrain*")


def test_terrain_tiles_kept(small: dict[str, Any]) -> None:
    """Scenario: Terrain tiles kept."""
    folder = small["data"] / "baked" / "small"
    before = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    terrain = fake_terrain(folder)
    now = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    now["city"] = before["city"]
    (folder / "set.json").write_text(json.dumps(now), encoding="utf-8")
    (folder / "tiles" / "0_0.city.parquet").write_bytes(b"an old city tile")
    assert run_small(small) == 0
    assert hashes(folder, "*terrain*") == terrain
    after = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    assert after["terrain"] == {"provider": "synthetic", "sources": ["synthetic"]}
    assert after["city"] == before["city"]
    assert (folder / "tiles" / "0_0.city.parquet").read_bytes() != b"an old city tile"
    assert read_city(folder / "tiles" / "0_0.city.parquet").header["tile"]["i"] == 0


def test_terrain_baked_first(tmp_path: Path) -> None:
    """Scenario: Terrain baked first."""
    the_area = area("first", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    folder = tmp_path / "baked" / "first"
    terrain = fake_terrain(folder)
    bake_into(data, "first", the_area, tmp_path / "baked")
    held = json.loads((folder / "set.json").read_text(encoding="utf-8"))
    assert set(held) == {"mode", "system", "anchor", "size_m", "unit_m", "terrain", "city"}
    assert held["terrain"] == {"provider": "synthetic", "sources": ["synthetic"]}
    assert hashes(folder, "*terrain*") == terrain


def test_another_tile_edge_beside_terrain(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Another tile edge beside terrain."""
    the_area = area("edge", TOKYO, 2000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    areas = write_area(
        tmp_path / "areas", "edge", f"anchor = {list(TOKYO)}\nsize_m = [2000, 2000]\n"
    )
    folder = data / "baked" / "edge"
    fake_terrain(folder, 1000.0)
    before = hashes(folder)
    settings = settings_file(tmp_path / "bake.toml", tiles={"size_m": 500.0})
    code = main(
        ["bake", "edge", "--data-dir", str(data), "--areas-dir", str(areas)]
        + ["--settings", str(settings)]
    )
    assert code == 1
    assert "tile edge" in capsys.readouterr().err
    assert hashes(folder) == before
    assert not (data / "baked" / ".edge.partial").exists()


def test_failure_in_a_chunk(small: dict[str, Any], monkeypatch: pytest.MonkeyPatch) -> None:
    """Scenario: Failure in a chunk."""
    folder = small["data"] / "baked" / "small"
    before = hashes(folder)
    real = tile_bake_module.bake_chunk
    calls: list[int] = []

    def failing(*args: Any, **kwargs: Any) -> Any:
        calls.append(1)
        if len(calls) == 3:
            raise CitybakeError("a fault in the third chunk")
        return real(*args, **kwargs)

    monkeypatch.setattr(tile_bake_module, "bake_chunk", failing)
    assert run_small(small) == 1
    assert len(calls) == 3
    assert hashes(folder) == before
    assert not (small["data"] / "baked" / ".small.partial").exists()


def test_set_json_read(tokyo: dict[str, Any]) -> None:
    """Scenario: Tokyo's set. `set.json` holds what the set was baked with, no tile, no area,
    no time, with sorted keys."""
    held = tokyo["set"]
    assert set(held) == {"mode", "system", "anchor", "size_m", "unit_m", "city"}
    assert (held["mode"], held["anchor"], held["size_m"], held["unit_m"]) == (
        "point",
        list(TOKYO),
        1000.0,
        0.1,
    )
    assert held["system"] == TileGrid.point(TOKYO, 1000.0, 0.1).system()
    city = held["city"]
    assert set(city) == {
        "release",
        "settings",
        "layers",
        "tool",
        "margin_m",
        "chunk",
        "output",
        "datasets",
    }
    assert city["release"] == RELEASE and city["margin_m"] == 3000.0 and city["chunk"] == 8
    assert city["layers"] == tokyo["report"]["layers_baked"]
    assert city["tool"] == tokyo["report"]["tool"]
    assert city["settings"] == tile(tokyo, 0, 0).header["settings"]
    assert set(city["datasets"]) == set(tokyo["report"]["sources"])
    # no tile list, no sha256, no area or box, no time anywhere in it
    text = (tokyo["folder"] / "set.json").read_text(encoding="utf-8")
    assert text == json.dumps(held, indent=1, ensure_ascii=False, sort_keys=True) + "\n"
    for word in ('"tiles"', "sha256", '"area"', '"box"', "seconds", "time", "date"):
        assert word not in text, word
    # the fetched box and the area's name are in the report
    manifest = json.loads(
        (latest_fetch(tokyo["data"], "tokyo") / "manifest.json").read_text(encoding="utf-8")
    )
    assert tokyo["report"]["set"]["fetched_box"] == list(manifest["box"])
    assert tokyo["report"]["name"] == "Tokyo, around the Imperial Palace"


def test_set_json_of_a_larger_set(tmp_path: Path) -> None:
    """Scenario: A larger set. Two sets baked with the same settings from the same datasets,
    of 36 and 100 tiles, have `set.json` files that differ only in the anchor and the
    system."""
    place = Place()
    anchor = place.at(500, 0)
    small = area("small", TOKYO, 6000)
    large = area("large", anchor, 10_000)
    data = fetched(tmp_path, [small, large], rich_rows(place))
    folder_small, report_small = bake_into(data, "small", small, tmp_path / "small")
    folder_large, report_large = bake_into(data, "large", large, tmp_path / "large")
    assert report_small["set"]["tiles"] == 36 and report_large["set"]["tiles"] == 100
    held_small = json.loads((folder_small / "set.json").read_text(encoding="utf-8"))
    held_large = json.loads((folder_large / "set.json").read_text(encoding="utf-8"))
    assert held_small["city"]["datasets"] == held_large["city"]["datasets"]
    assert held_small["system"] != held_large["system"]
    assert held_small["anchor"] != held_large["anchor"]
    for held in (held_small, held_large):
        del held["anchor"], held["system"]
    assert held_small == held_large


def test_no_index_anywhere(tokyo: dict[str, Any]) -> None:
    """Scenario: No index. No command writes a list of tiles."""
    assert not list(tokyo["root"].rglob("index.json"))
    assert not list(tokyo["data"].joinpath("baked").rglob("index*"))


def test_largest_overhang(tokyo: dict[str, Any]) -> None:
    """Scenario: Largest overhang. The report holds it; no file beside the tiles lists it."""
    assert tokyo["report"]["set"]["overhang_m"] == 377.0
    assert "overhang" not in (tokyo["folder"] / "set.json").read_text(encoding="utf-8")


def test_bake_twice(tmp_path: Path) -> None:
    """Scenario: Bake twice."""
    the_area = area("twice", TOKYO, 3000)
    data = fetched(tmp_path, [the_area], rich_rows(PLACE))
    bake_into(data, "twice", the_area, tmp_path / "first")
    bake_into(data, "twice", the_area, tmp_path / "second")
    first = hashes(tmp_path / "first" / "twice")
    second = hashes(tmp_path / "second" / "twice")
    first.pop("report.json")
    second.pop("report.json")
    assert first == second and len(first) == 2 * 16 + 2  # 16 tiles and side files


def test_notice_complete(tokyo: dict[str, Any]) -> None:
    """Scenario: Notice complete."""
    text = tokyo["notice"]
    for item in (
        "Open Database License",
        "https://opendatacommons.org/licenses/odbl/1-0/",
        "OpenStreetMap (ODbL-1.0)",
        "Microsoft ML Buildings",
        f"Overture release: {RELEASE}",
        "box of the fetched data",
        "Area tokyo (Tokyo, around the Imperial Palace)",
        "Tiles: 100 of 1000 m counted from the anchor 139.753, 35.685",
        "- tool: citybake",
        "its source:",
        "- settings: {",
        "- credits worded after https",
        "set.json",
    ):
        assert item in text, item
    report = tokyo["report"]
    for name, entry in report["layers"].items():
        counted = sum(e["first_source"].get(name, 0) for e in report["sources"].values())
        assert counted == entry["rows_in_tiles"], name
    features = 0
    for path in tokyo["tiles"].glob("*.city.parquet"):
        features += sum(layer.feature_count for layer in read_city(path).layers.values())
    assert sum(sum(e["first_source"].values()) for e in report["sources"].values()) == features


def test_bake_after_fetch(tokyo: dict[str, Any]) -> None:
    """Scenario: Bake after fetch."""
    assert tokyo["set"]["city"]["release"] == RELEASE
    assert tokyo["report"]["release"] == RELEASE
    assert f"release {RELEASE}" in tokyo["notice"]
    assert tile(tokyo, 0, 0).header["release"] == RELEASE


def test_no_fetch(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: No fetch."""
    code = main(
        ["bake", "tokyo", "--data-dir", str(tmp_path), "--settings", str(REPO / "bake.toml")]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "tokyo" in err and "fetch" in err
    assert not (tmp_path / "baked").exists()


def test_fetch_smaller_than_the_tiles(
    tokyo: dict[str, Any], tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Fetch smaller than the tiles."""
    data = tmp_path / "data"
    shutil.copytree(tokyo["data"] / "raw", data / "raw")
    settings = settings_file(tmp_path / "bake.toml", tiles={"size_m": 2000.0})
    code = main(
        ["bake", "tokyo", "--data-dir", str(data), "--areas-dir", str(tokyo["areas"])]
        + ["--settings", str(settings)]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "area tokyo" in err and "--force" in err
    assert not (data / "baked").exists()


# ------------------------------------------------------------------------------ report


def test_counts_add_up(tokyo: dict[str, Any]) -> None:
    """Scenario: Counts add up."""
    for name, layer in tokyo["report"]["layers"].items():
        assert layer["written"] + sum(layer["dropped"].values()) == layer["read"], name
        assert layer["adds_up"], name


def test_road_in_two_chunks(tokyo: dict[str, Any]) -> None:
    """Scenario: Road in two chunks."""
    report = tokyo["report"]
    segments = report["layers"]["segments"]
    read_by_chunks = sum(c["read"]["segment"]["rows"] for c in report["chunks"])
    assert segments["read"] == 9 < read_by_chunks  # every chunk reads the network
    assert segments["written"] == 8
    # the 5 km road across the chunk border at x = 0 is one written segment and six pieces
    pieces = [
        r
        for i in range(-3, 3)
        for r in layer_rows(tokyo, i, 0, "segments")
        # a parallel bends by about 0.35 m over 2.5 km in the anchor's projection, and the
        # vertices kept at the lattice of `reach_m` keep that bend
        if abs(r.parts[0][0][1] - 5_000) <= 5 and abs(r.parts[0][-1][1] - 5_000) <= 5
    ]
    assert len(pieces) == 6 and len({r.columns["line_key"] for r in pieces}) == 1
    assert segments["rows_in_tiles"] > segments["written"]


def test_ramps_listed_once(tokyo: dict[str, Any]) -> None:
    """Scenario: Ramps listed once."""
    heights = tokyo["report"]["figures"]["segments"]["heights"]
    assert heights["ramps_steeper_than_allowed"] == 1
    assert [r["id"] for r in heights["steeper_ramps"]] == ["s-r2"]
    # its two pieces lie in two chunks, west and east of x = 0
    assert any(r.parts[0][-1][0] == 0 for r in layer_rows(tokyo, -1, -2, "segments"))
    assert any(r.parts[0][0][0] == 0 for r in layer_rows(tokyo, 0, -2, "segments"))


def test_sizes_add_up(tokyo: dict[str, Any]) -> None:
    """Scenario: Sizes add up."""
    sizes = tokyo["report"]["sizes"]
    stored = sum(entry["stored"] for entry in sizes["layers"].values())
    files = sum(p.stat().st_size for p in tokyo["tiles"].glob("*.city.parquet"))
    assert stored + sizes["header_bytes"] == sizes["file_bytes"] == files
    assert sizes["bytes_per_km2"] == round(files / 100.0, 1)
    tiles = sizes["tiles"]
    assert tiles["count"] == 100
    assert tiles["smallest_bytes"] <= tiles["median_bytes"] <= tiles["largest_bytes"]
    empty = 0
    for path in tokyo["tiles"].glob("*.city.parquet"):
        if not sum(layer.feature_count for layer in read_city(path).layers.values()):
            empty += 1
    assert tiles["without_features"] == empty > 0


def test_steps_timed(tokyo: dict[str, Any]) -> None:
    """Scenario: Steps timed."""
    from citybake.pipeline import STEP_ORDER

    steps = list(tokyo["report"]["steps_seconds"])
    assert steps[0] == "read"
    assert steps[1:] == [s for s in STEP_ORDER if s in steps]
    assert set(STEP_ORDER) <= set(steps)  # every step ran on this area
    assert all(v >= 0 for v in tokyo["report"]["steps_seconds"].values())


def test_nothing_waits_at_the_end(tokyo: dict[str, Any]) -> None:
    """Scenario: Nothing waits at the end."""
    chunks = tokyo["report"]["chunks"]
    waiting = [(c["memory"]["waiting_rows"], c["memory"]["waiting_features"]) for c in chunks]
    assert waiting[-1] == (0, 0)
    assert all(rows >= 0 and features >= 0 for rows, features in waiting)
    assert any(rows > 0 for rows, _ in waiting)


def test_chunks_timed(tokyo: dict[str, Any]) -> None:
    """Scenario: Chunks timed."""
    report = tokyo["report"]
    chunks = report["chunks"]
    assert len(chunks) == 4
    for chunk in chunks:
        assert chunk["tiles"] == 25
        assert chunk["read"]["building"]["rows"] >= 0 and chunk["read"]["segment"]["rows"] > 0
        assert chunk["total_seconds"] > 0
        assert set(chunk["memory"]) == {
            "arrow_pool_peak",
            "resident_after",
            "peak_resident_so_far",
            "waiting_rows",
            "waiting_features",
        }
    memory = report["memory"]
    assert "tracemalloc_peak" not in memory
    if memory["process_peak_resident"] is None:
        pytest.skip("no reader of the process's memory on this system")
    so_far = [c["memory"]["peak_resident_so_far"] for c in chunks]
    assert so_far == sorted(so_far) and so_far[-1] <= memory["process_peak_resident"]
    assert all(
        0 < c["memory"]["resident_after"] <= c["memory"]["peak_resident_so_far"] for c in chunks
    )


def test_memory_of_the_process(tokyo: dict[str, Any]) -> None:
    """Scenario: Memory of the process."""
    memory = tokyo["report"]["memory"]
    assert memory["arrow_pool_peak"] == max(
        c["memory"]["arrow_pool_peak"] for c in tokyo["report"]["chunks"]
    )
    if sys.platform != "win32":
        pytest.skip("the scenario names Windows")
    assert memory["process_peak_resident"] > 0 and memory["process_peak_private"] > 0
    assert "tracemalloc_peak" not in memory
    assert "largest_chunk_tracemalloc_peak" not in tokyo["report"]["measured"]["memory"]


def test_traced_bake(small: dict[str, Any]) -> None:
    """Scenario: Traced bake. Every tile, side file, `set.json` and the notice keep their
    bytes with --trace-memory, and only the traced report gives the tracer's peaks."""
    folder = small["data"] / "baked" / "small"
    plain_files = hashes(folder, "*")
    plain = json.loads((folder / "report.json").read_text(encoding="utf-8"))
    assert run_small(small, "--trace-memory") == 0
    traced_files = hashes(folder, "*")
    traced = json.loads((folder / "report.json").read_text(encoding="utf-8"))
    del plain_files["report.json"], traced_files["report.json"]
    assert traced_files == plain_files
    assert any(name.endswith(".sources.parquet") for name in plain_files)
    assert {"set.json", "NOTICE.txt"} <= set(plain_files)
    assert "index.json" not in plain_files
    assert "tracemalloc_peak" not in plain["memory"]
    assert all("tracemalloc_peak" not in c["memory"] for c in plain["chunks"])
    assert "largest_chunk_tracemalloc_peak" not in plain["measured"]["memory"]
    peaks = [c["memory"]["tracemalloc_peak"] for c in traced["chunks"]]
    assert len(peaks) == 4 and all(p > 0 for p in peaks)
    assert traced["memory"]["tracemalloc_peak"] == max(peaks)
    assert traced["measured"]["memory"]["largest_chunk_tracemalloc_peak"] == max(peaks)


def test_stats_of_a_tile(tokyo: dict[str, Any], capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Stats of a tile."""
    path = tokyo["tiles"] / "0_0.city.parquet"
    size = path.stat().st_size
    capsys.readouterr()
    assert main(["stats", str(path)]) == 0
    stats = json.loads(capsys.readouterr().out)
    assert stats["file_bytes"] == size == stats_of(path.read_bytes())["file_bytes"]
    assert stats["bytes_per_km2"] == round(size / 1.0, 1)  # its own square


def test_areas_consistent(tokyo: dict[str, Any]) -> None:
    """Scenario: Areas consistent."""
    water = tokyo["report"]["figures"]["water_areas"]
    tiles = water["in_tiles"]
    assert tiles["area_km2_in_tiles"] <= water["area_km2_inputs"] + 1e-9
    assert tiles["area_km2_in_tiles"] <= tiles["tiles_km2"] == 100.0
    assert water["areas_consistent"]
    assert tiles["polygons_into_merge"] == 4 and tiles["polygons"] == 4  # the lake in 4 tiles
    assert water["read_by_subtype_and_type"] == {
        "lake/polygon": 1,
        "physical/point": 1,
        "river/line": 1,
    }


def test_estimate_checked(tokyo: dict[str, Any]) -> None:
    """Scenario: Estimate checked."""
    report = tokyo["report"]
    estimate = report["estimate"]
    assert round(estimate["chunk_bytes"] / 1e9, 2) == 0.37
    assert round(estimate["seconds"]) == 74
    assert (estimate["km2"], estimate["tiles"], estimate["chunks"]) == (100.0, 100, 4)
    assert estimate["distortion_cm_per_km"] == pytest.approx(0.03, abs=0.005)
    measured = report["measured"]
    assert measured["memory"]["process_peak_resident"] == report["memory"]["process_peak_resident"]
    assert measured["total_seconds"] == report["total_seconds"] > 0


def test_each_layer_written_once_per_feature(tokyo: dict[str, Any]) -> None:
    """The layers' counts add up over the set: buildings, points and trees in one tile each."""
    report = tokyo["report"]["layers"]
    for name in ("buildings", "trees", "road_points"):
        assert report[name]["rows_in_tiles"] == report[name]["written"], name
