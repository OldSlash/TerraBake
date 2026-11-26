"""`citybake fetch-terrain` against a local tile server with synthetic tiles."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import tomllib
from collections.abc import Callable, Iterator
from pathlib import Path

import numpy as np
import pytest

from citybake.settings import TileSettings
from citybake_cli import __version__
from citybake_cli.areas import Area, Box, load_area
from citybake_cli.errors import CliError
from citybake_cli.retries import FetchSettings
from citybake_cli.terrain_fetch import fetch_terrain, fetched_region, latest_terrain
from citybake_cli.terrain_settings import load_terrain_settings, terrain_settings_from
from terrain_fixture import (
    TileServer,
    coverage_json,
    gsi_png,
    pmtiles,
    terrarium_webp,
    tile_lonlat,
    tiles_over,
)

JAPAN = Area(
    "tiny-tokyo",
    "A tiny box in Tokyo",
    Box(139.7500, 35.6800, 139.7520, 35.6815),
    (139.7510, 35.68075),
    (150.0, 120.0),
)
BOSTON = Area(
    "tiny-boston",
    "A tiny box in Boston",
    Box(-71.0700, 42.3550, -71.0680, 42.3565),
    (-71.0690, 42.35575),
    (150.0, 120.0),
)
# the tests' tiles: 100 m, so that the tiny areas take four tiles
TILES = TileSettings(size_m=100.0)
NOW = dt.datetime(2099, 1, 2, 3, 4, 5, tzinfo=dt.UTC)
QUICK = FetchSettings(type_retries=3, pauses_s=(0.0,))


def settings_text(base: str, gsi_only: bool = False) -> str:
    text = f"""
[grid]
cell_m = 5.0
height_unit_m = 0.1
block_m = 2000.0
zstd_level = 19

[requests]
at_a_time = 4
timeout_s = 10

[[providers]]
name = "gsi"
boxes = [[122.0, 20.0, 154.0, 46.0]]
url = "{base}/gsi/{{layer}}/{{z}}/{{x}}/{{y}}.png"
levels = [
    {{ layer = "dem1a_png", zoom = 17, source = "gsi-dem1a" }},
    {{ layer = "dem5a_png", zoom = 15, source = "gsi-dem5a" }},
    {{ layer = "dem_png", zoom = 14, source = "gsi-dem10b" }},
]
"""
    if not gsi_only:
        text += f"""
[[providers]]
name = "mapterhorn"
boxes = [[-180.0, -85.0511, 180.0, 85.0511]]
url = "{base}/mt/{{z}}/{{x}}/{{y}}.webp"
zoom = 15
min_zoom = 12
coverage_index = "{base}/mt/coverage-index.pmtiles"
version = "{base}/mt/download_urls.json"
"""
    return text


def slope(lon: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """A gentle slope: 10 m plus 1 m per 100 m east and north, roughly."""
    return 10.0 + (lon - 139.75) * 900.0 + (lat - 35.68) * 1100.0


@pytest.fixture
def server() -> Iterator[TileServer]:
    s = TileServer()
    yield s
    s.close()


def serve_gsi(server: TileServer, box: tuple[float, float, float, float]) -> None:
    for layer, zoom in (("dem5a_png", 15), ("dem_png", 14)):
        for x, y in tiles_over(box, zoom):
            lon, lat = tile_lonlat(zoom, x, y, 256)
            server.routes[f"/gsi/{layer}/{zoom}/{x}/{y}.png"] = gsi_png(slope(lon, lat))


def serve_mapterhorn(
    server: TileServer, box: tuple[float, float, float, float], zooms: list[int]
) -> None:
    server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9", "items": []}).encode()
    index = {
        (12, x, y): coverage_json({"fine": 1.0, "glo30": 30.0}) for x, y in tiles_over(box, 12)
    }
    server.routes["/mt/coverage-index.pmtiles"] = pmtiles(index)
    for zoom in zooms:
        for x, y in tiles_over(box, zoom):
            lon, lat = tile_lonlat(zoom, x, y, 512)
            server.routes[f"/mt/{zoom}/{x}/{y}.webp"] = terrarium_webp(np.full(lon.shape, 5.0))


def run(
    server: TileServer,
    tmp_path: Path,
    areas: list[Area],
    tiles: TileSettings = TILES,
    now: Callable[[], dt.datetime] = lambda: NOW,
    **kw: object,
) -> list[Path]:
    settings = terrain_settings_from(tomllib.loads(settings_text(server.base, **kw)))  # type: ignore[arg-type]
    return fetch_terrain(
        areas,
        data_dir=tmp_path,
        settings=settings,
        fetch_settings=QUICK,
        tiles=tiles,
        unit_m=0.1,
        now=now,
        sleep=lambda _: None,
        log=lambda _: None,
    )


def box_of(area: Area) -> tuple[float, float, float, float]:
    w, s, e, n = area.box.as_list()
    return w, s, e, n


def manifest(folder: Path) -> dict:
    return json.loads((folder / "manifest.json").read_text(encoding="utf-8"))


def test_area_in_japan(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    [folder] = run(server, tmp_path, [JAPAN])
    assert folder == tmp_path / "raw" / "tiny-tokyo" / "terrain" / "2099-01-02"
    assert manifest(folder)["provider"] == {"name": "gsi", "version": None}


def test_level_absent_over_the_box(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    [folder] = run(server, tmp_path, [JAPAN])
    m = manifest(folder)
    assert {a["level"] for a in m["absent"]} == {"dem1a_png"}
    assert {t["level"] for t in m["tiles"]} == {"dem5a_png", "dem_png"}


def test_manifest_matches_the_files(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    [folder] = run(server, tmp_path, [JAPAN])
    tiles = manifest(folder)["tiles"]
    assert tiles
    for tile in tiles:
        assert hashlib.sha256((folder / tile["file"]).read_bytes()).hexdigest() == tile["sha256"]
    assert latest_terrain(tmp_path, "tiny-tokyo") == folder


def test_area_outside_japan_and_only_a_coarse_source(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12])
    [folder] = run(server, tmp_path, [BOSTON])
    m = manifest(folder)
    assert m["provider"] == {"name": "mapterhorn", "version": "9.9.9"}
    assert {t["zoom"] for t in m["tiles"]} == {12}
    assert {a["zoom"] for a in m["absent"]} == {13, 14, 15}


def test_sources_over_the_box(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[15])
    [folder] = run(server, tmp_path, [BOSTON])
    coverage = manifest(folder)["coverage"]
    assert set(coverage["sources"]) == {"fine", "glo30"}
    assert coverage["sources"]["fine"]["resolution"] == 1.0
    assert coverage["sources"]["fine"]["producer"] == "Example producer"
    assert coverage["tiles"] and all(k == ["fine", "glo30"] for k in coverage["tiles"].values())


def test_no_provider_covers_the_box(server: TileServer, tmp_path: Path) -> None:
    with pytest.raises(CliError, match="tiny-boston"):
        run(server, tmp_path, [BOSTON], gsi_only=True)
    assert server.requests == []


def test_failure_halfway(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    first = sorted(p for p in server.routes if "dem5a" in p)[0]
    server.routes[first] = lambda count: (403, b"forbidden")
    with pytest.raises(CliError, match="HTTP 403"):
        run(server, tmp_path, [JAPAN])
    terrain = tmp_path / "raw" / "tiny-tokyo" / "terrain"
    assert list(terrain.iterdir()) == []


def test_server_busy_once(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    first = sorted(p for p in server.routes if "dem5a" in p)[0]
    body = server.routes[first]
    server.routes[first] = lambda count: (503, b"busy") if count == 1 else (200, body)
    [folder] = run(server, tmp_path, [JAPAN])
    retries = manifest(folder)["run"]["retries"]
    assert len(retries) == 1 and retries[0]["attempt"] == 1
    assert any(t["file"].endswith(first.split("/", 3)[-1]) for t in manifest(folder)["tiles"])


def test_request_headers(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    run(server, tmp_path, [JAPAN])
    assert server.requests
    for _, headers in server.requests:
        assert headers["User-Agent"] == f"citybake/{__version__}"
        lowered = {k.lower() for k in headers}
        assert "cookie" not in lowered and "authorization" not in lowered


def test_existing_fetch_is_kept_unless_forced(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    run(server, tmp_path, [JAPAN])
    count = len(server.requests)
    assert run(server, tmp_path, [JAPAN]) == []
    assert len(server.requests) == count


def test_tiles_named_in_the_manifest(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Tiles named in the manifest (the tiny area; Kamikōchi's 100 tiles below)."""
    serve_gsi(server, box_of(JAPAN))
    [folder] = run(server, tmp_path, [JAPAN])
    named = manifest(folder)["area_tiles"]
    assert named["mode"] == "point" and named["size_m"] == 100.0
    [grid] = named["grids"]
    assert sorted(map(tuple, grid["tiles"])) == [(-1, -1), (-1, 0), (0, -1), (0, 0)]
    assert grid["system"]["longitude_of_origin"] == 139.751


def test_area_grown_after_a_fetch(server: TileServer, tmp_path: Path) -> None:
    """Scenario: Area grown after a fetch."""
    serve_gsi(server, box_of(JAPAN))
    run(server, tmp_path, [JAPAN])
    grown = Area(JAPAN.key, JAPAN.name, JAPAN.box, JAPAN.anchor, (250.0, 120.0))
    [folder] = run(server, tmp_path, [grown])
    [grid] = manifest(folder)["area_tiles"]["grids"]
    assert {i for i, _ in grid["tiles"]} == {-2, -1, 0, 1}


REPO = Path(__file__).resolve().parents[1]


def project_settings():  # noqa: ANN201
    return load_terrain_settings(REPO / "terrain.toml")


def test_area_smaller_than_its_tiles() -> None:
    """Scenario: Area smaller than its tiles."""
    area = Area(
        "small", "Small", Box(139.73, 35.67, 139.77, 35.69), (139.75, 35.68), (2500.0, 2500.0)
    )
    region = fetched_region(area, TileSettings(size_m=1000.0), 0.1, project_settings())
    [grid] = region.tiles["grids"]
    assert sorted(map(tuple, grid["tiles"])) == [(i, j) for i in range(-2, 2) for j in range(-2, 2)]
    west, south, east, north = region.box()
    # 4 x 4 km of tiles plus the sampling margin of 50 m on each side
    assert (east - west) * 90_400 == pytest.approx(4100, abs=20)
    assert (north - south) * 110_950 == pytest.approx(4100, abs=20)


@pytest.mark.parametrize("key", ["tokyo", "kamikochi", "boston"])
def test_test_area(key: str) -> None:
    """Scenarios: Test area; Tiles named in the manifest (Kamikōchi)."""
    import shapely

    from citybake.terrain import metres_per_degree

    area = load_area(REPO / "areas", key)
    region = fetched_region(area, TileSettings(size_m=1000.0), 0.1, project_settings())
    [grid] = region.tiles["grids"]
    assert len(grid["tiles"]) == 100
    assert {i for i, _ in grid["tiles"]} == set(range(-5, 5))
    # the area's outline in degrees (its edges, straight in metres, bend in degrees)
    lon, lat = (
        np.array(v) for v in zip(*shapely.get_coordinates(area.outline()).tolist(), strict=True)
    )
    m_x, m_y = metres_per_degree((float(lat.min()) + float(lat.max())) / 2)
    west, south, east, north = region.box()
    margin = 50.0
    assert -0.01 <= (float(lon.min()) - west) * m_x - margin < 1.0
    assert -0.01 <= (east - float(lon.max())) * m_x - margin < 1.0
    assert -0.01 <= (float(lat.min()) - south) * m_y - margin < 1.0
    assert -0.01 <= (north - float(lat.max())) * m_y - margin < 1.0


# ----------------------------------------------------------------------------- settings


def test_unknown_key(tmp_path: Path) -> None:
    path = tmp_path / "terrain.toml"
    path.write_text(settings_text("http://127.0.0.1:1") + "\n[extra]\nkey = 1\n", encoding="utf-8")
    with pytest.raises(CliError, match="unknown key file.extra"):
        load_terrain_settings(path)


def test_negative_spacing_refused() -> None:
    data = tomllib.loads(
        settings_text("http://127.0.0.1:1").replace("cell_m = 5.0", "cell_m = -5.0")
    )
    with pytest.raises(CliError, match="grid.cell_m must be above 0"):
        terrain_settings_from(data)


def test_spacing_that_does_not_divide_the_block() -> None:
    data = tomllib.loads(
        settings_text("http://127.0.0.1:1").replace("cell_m = 5.0", "cell_m = 3.0")
    )
    with pytest.raises(
        CliError, match=r"grid.block_m 2000 is not a whole multiple of grid.cell_m 3"
    ):
        terrain_settings_from(data)


def test_the_project_settings_read() -> None:
    settings = load_terrain_settings(Path(__file__).resolve().parents[1] / "terrain.toml")
    tokyo = (139.6978, 35.6399, 139.8082, 35.7301)
    boston = (-71.1307, 42.31, -71.0093, 42.4)
    bangkok = (100.4738, 13.6998, 100.5662, 13.7902)
    assert settings.provider_for(tokyo).name == "gsi"  # type: ignore[union-attr]
    assert settings.provider_for(boston).name == "mapterhorn"  # type: ignore[union-attr]
    assert settings.provider_for(bangkok).name == "mapterhorn"  # type: ignore[union-attr]
