"""`citybake bake-terrain` on synthetic tiles fetched from a local tile server."""

from __future__ import annotations

import hashlib
import io
import json
import tomllib
from collections.abc import Iterator
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from citybake.projection import AreaProjection
from citybake.terrain import round_units
from citybake_cli.errors import CliError
from citybake_cli.terrain_bake import decode_gsi, run_terrain_bake
from citybake_cli.terrain_settings import terrain_settings_from
from citymap import read_terrain
from terrain_fixture import (
    TileServer,
    coverage_json,
    gsi_png,
    pmtiles,
    terrarium_webp,
    tile_lonlat,
    tiles_over,
)
from test_terrain_fetch import BOSTON, JAPAN, box_of, run, settings_text, slope


@pytest.fixture
def server() -> Iterator[TileServer]:
    s = TileServer()
    yield s
    s.close()


def settings(server: TileServer):  # noqa: ANN201
    return terrain_settings_from(tomllib.loads(settings_text(server.base)))


def serve_japan(
    server: TileServer, dem1a_east_of: float | None = None, sea_south_of: float | None = None
) -> None:
    def heights(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
        h = slope(lon, lat)
        if sea_south_of is not None:
            h = np.where(lat < sea_south_of, np.nan, h)
        return h

    box = box_of(JAPAN)
    for layer, zoom in (("dem5a_png", 15), ("dem_png", 14)):
        for x, y in tiles_over(box, zoom):
            lon, lat = tile_lonlat(zoom, x, y, 256)
            server.routes[f"/gsi/{layer}/{zoom}/{x}/{y}.png"] = gsi_png(heights(lon, lat))
    if dem1a_east_of is not None:
        for x, y in tiles_over(box, 17):
            lon, lat = tile_lonlat(17, x, y, 256)
            h = heights(lon, lat) + 0.5  # finer level half a metre higher, to tell them apart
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


def bake(server: TileServer, tmp_path: Path, area_key: str) -> Path:
    return run_terrain_bake(
        area_key, tmp_path, settings(server), tmp_path / "bake.toml", log=lambda _: None
    )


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


def test_gap_in_the_finest_level(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server, dem1a_east_of=139.7510)
    run(server, tmp_path, [JAPAN])
    terrain = read_terrain(bake(server, tmp_path, JAPAN.key))
    keys = [s["key"] for s in terrain.header["sources"]]
    assert keys == ["gsi-dem1a", "gsi-dem5a"]
    west = terrain.sources[:, 2]
    east = terrain.sources[:, -3]
    assert set(west.tolist()) == {keys.index("gsi-dem5a") + 1}
    assert set(east.tolist()) == {keys.index("gsi-dem1a") + 1}
    projection = AreaProjection.for_box(box_of(JAPAN))
    i0, j0 = terrain.header["first_point"]
    lon, lat = projection.inverse(np.array([(i0 + 1) * 5.0]), np.array([j0 * 5.0]))  # point (1, 0)
    expected = slope(lon, lat)[0]
    assert terrain.heights[0, 1] * 0.1 == pytest.approx(expected, abs=0.06)


def test_harbour_water(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server, sea_south_of=35.6805)
    run(server, tmp_path, [JAPAN])
    path = bake(server, tmp_path, JAPAN.key)
    terrain = read_terrain(path)
    assert terrain.sources[0, 0] == 0 and terrain.heights[0, 0] == 0
    assert terrain.sources[-1, -1] != 0
    report = json.loads(
        (tmp_path / "baked" / f"{JAPAN.key}.terrain.report.json").read_text("utf-8")
    )
    assert report["points"]["without_data"] > 0
    assert (
        sum(report["points"]["by_source"].values()) + report["points"]["without_data"]
        == report["points"]["total"]
    )


def test_tokyo_credit_and_notice(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    run(server, tmp_path, [JAPAN])
    terrain = read_terrain(bake(server, tmp_path, JAPAN.key))
    assert (
        "地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成"
        in terrain.header["attribution"]
    )
    assert "出典：地理院タイル" in terrain.header["attribution"]
    notice = (tmp_path / "baked" / f"{JAPAN.key}.terrain.NOTICE.txt").read_text("utf-8")
    for item in (
        "Credit line",
        "licence:",
        "points:",
        "Provider: gsi",
        "Fetched: 2099-01-02",
        "Box of the fetched tiles",
        "centred on the anchor",
        "tool: citybake",
        "settings:",
    ):
        assert item in notice
    counted = sum(s["points"] for s in terrain.header["sources"])
    without = int((terrain.sources == 0).sum())
    assert f"points without data (height 0): {without}" in notice
    assert counted + without == terrain.points_x * terrain.points_y


def test_surface_model_marked(server: TileServer, tmp_path: Path) -> None:
    serve_boston(server, {"glo30": 30.0})
    run(server, tmp_path, [BOSTON])
    terrain = read_terrain(bake(server, tmp_path, BOSTON.key))
    [source] = terrain.header["sources"]
    assert source["key"] == "glo30" and source["kind"] == "surface"
    assert "produced using Copernicus WorldDEM-30" in terrain.header["attribution"]


def test_two_sources_over_a_tile(server: TileServer, tmp_path: Path) -> None:
    serve_boston(server, {"us1zz": 1.0, "glo30": 30.0})
    run(server, tmp_path, [BOSTON])
    terrain = read_terrain(bake(server, tmp_path, BOSTON.key))
    keys = [s["key"] for s in terrain.header["sources"]]
    assert keys == ["us1zz", "glo30"]
    assert set(terrain.sources.ravel().tolist()) == {1}
    assert "Credit: U.S. Geological Survey" in terrain.header["attribution"]
    assert "Copernicus" in terrain.header["attribution"]


def test_new_source_in_mapterhorn(server: TileServer, tmp_path: Path) -> None:
    serve_boston(server, {"zz9": 2.0})
    run(server, tmp_path, [BOSTON])
    with pytest.raises(CliError, match="'zz9'"):
        bake(server, tmp_path, BOSTON.key)
    assert not (tmp_path / "baked").exists()


def test_tile_changed_after_the_fetch(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    [folder] = run(server, tmp_path, [JAPAN])
    tile = next((folder / "tiles").rglob("*.png"))
    tile.write_bytes(tile.read_bytes() + b"x")
    with pytest.raises(CliError, match=tile.name):
        bake(server, tmp_path, JAPAN.key)
    assert not (tmp_path / "baked").exists()


def test_no_terrain_fetched(server: TileServer, tmp_path: Path) -> None:
    with pytest.raises(CliError, match="citybake fetch-terrain tiny-tokyo"):
        bake(server, tmp_path, JAPAN.key)


def test_two_bakes(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server, dem1a_east_of=139.7510)
    run(server, tmp_path, [JAPAN])
    first = hashlib.sha256(bake(server, tmp_path, JAPAN.key).read_bytes()).hexdigest()
    second = hashlib.sha256(bake(server, tmp_path, JAPAN.key).read_bytes()).hexdigest()
    assert first == second


def test_same_system_as_the_city_file(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    run(server, tmp_path, [JAPAN])
    terrain = read_terrain(bake(server, tmp_path, JAPAN.key))
    projection = AreaProjection.for_box(box_of(JAPAN))
    assert terrain.header["system"] == projection.system()
    assert terrain.header["extent_m"] == list(projection.extent)
    assert terrain.header["box"] == list(box_of(JAPAN))


def test_area_larger_than_its_fetch(server: TileServer, tmp_path: Path) -> None:
    serve_japan(server)
    run(server, tmp_path, [JAPAN])
    west, south, east, north = box_of(JAPAN)
    areas = tmp_path / "areas"
    areas.mkdir()
    # widened after the fetch: the area's east edge lies a kilometre past the fetched tiles
    (areas / f"{JAPAN.key}.toml").write_text(
        f'name = "Wide"\nbox = [{west}, {south}, {east}, {north}]\n'
        f"anchor = [{(west + east) / 2}, {(south + north) / 2}]\nsize_m = [4000, 1000]\n",
        encoding="utf-8",
    )
    with pytest.raises(CliError, match="fetch-terrain") as error:
        run_terrain_bake(
            JAPAN.key,
            tmp_path,
            settings(server),
            tmp_path / "bake.toml",
            log=lambda _: None,
            areas_dir=areas,
        )
    assert JAPAN.key in str(error.value) and "--force" in str(error.value)
    assert not (tmp_path / "baked" / f"{JAPAN.key}.terrain.parquet").exists()
