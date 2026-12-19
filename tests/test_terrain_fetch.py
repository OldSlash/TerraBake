"""`citybake fetch-terrain` against a local tile server with synthetic tiles."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import tomllib
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citybake.settings import TileSettings
from citybake_cli import __version__
from citybake_cli.areas import Area, Box, load_area
from citybake_cli.errors import CliError
from citybake_cli.retries import FetchSettings
from citybake_cli.terrain_fetch import (
    fetch_terrain,
    fetched_region,
    held_zoom,
    latest_terrain,
    spacing_for,
)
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


def settings_text(
    base: str, gsi_only: bool = False, zoom_keys: str = "zoom = 15", cell_m: float = 5.0
) -> str:
    text = f"""
[grid]
cell_m = {cell_m}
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
{zoom_keys}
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
    server: TileServer,
    box: tuple[float, float, float, float],
    zooms: list[int],
    listed: dict[str, float] | None = None,
) -> None:
    server.routes["/mt/download_urls.json"] = json.dumps({"version": "9.9.9", "items": []}).encode()
    index = {
        (12, x, y): coverage_json(listed or {"fine": 1.0, "glo30": 30.0})
        for x, y in tiles_over(box, 12)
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
    **kw: Any,
) -> list[Path]:
    settings = terrain_settings_from(tomllib.loads(settings_text(server.base, **kw)))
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


def test_stored_tile_beside_an_absent_one(server: TileServer, tmp_path: Path) -> None:
    """Scenarios: Stored tile beside an absent one; Stored tile away from any absent one.
    At zoom 15 the column x = 9915 is absent; the stored tiles of column 9916 beside it lie
    under other zoom-14 tiles, which the fetch stores as well; the stored columns away from it
    get none."""
    wide = Area("wide", "A wide box", Box(-71.0700, 42.3550, -71.0280, 42.3561), (-71.049, 42.3555),
                (3400.0, 120.0))  # fmt: skip
    serve_mapterhorn(server, box_of(wide), zooms=[14, 15])
    for path in [p for p in server.routes if p.startswith("/mt/15/9915/")]:
        del server.routes[path]
    [folder] = run(server, tmp_path, [wide])
    m = manifest(folder)
    fine = {t["x"] for t in m["tiles"] if t["zoom"] == 15}
    coarse = {t["x"] for t in m["tiles"] if t["zoom"] == 14}
    assert 9915 not in fine and {9916, 9918} <= fine
    assert {a["x"] for a in m["absent"]} == {9915}
    assert coarse == {9915 // 2, 9916 // 2}
    assert 9918 // 2 not in coarse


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


def mapterhorn(text: str) -> object:
    settings = terrain_settings_from(tomllib.loads(text))
    return next(p for p in settings.providers if p.name == "mapterhorn")


def test_the_shipped_mapterhorn_provider() -> None:
    settings = load_terrain_settings(Path(__file__).resolve().parents[1] / "terrain.toml")
    provider = next(p for p in settings.providers if p.name == "mapterhorn")
    assert (provider.min_zoom, provider.max_zoom, provider.zoom) == (12, 16, None)
    kept = provider.as_dict()
    assert kept["max_zoom"] == 16 and "zoom" not in kept


def test_zoom_without_max_zoom_is_read_as_before() -> None:
    provider = mapterhorn(settings_text("http://127.0.0.1:1"))
    assert (provider.min_zoom, provider.max_zoom, provider.zoom) == (12, None, 15)  # type: ignore[attr-defined]
    kept = provider.as_dict()  # type: ignore[attr-defined]
    assert kept["zoom"] == 15 and "max_zoom" not in kept


def test_zoom_and_max_zoom_together() -> None:
    text = settings_text("http://127.0.0.1:1").replace("zoom = 15\n", "zoom = 15\nmax_zoom = 16\n")
    provider = mapterhorn(text)
    assert (provider.zoom, provider.max_zoom) == (15, 16)  # type: ignore[attr-defined]
    kept = provider.as_dict()  # type: ignore[attr-defined]
    assert kept["zoom"] == 15 and kept["max_zoom"] == 16


def test_neither_zoom_nor_max_zoom() -> None:
    text = settings_text("http://127.0.0.1:1").replace("zoom = 15\n", "")
    with pytest.raises(CliError, match=r"providers\[1\] needs zoom .* or max_zoom"):
        terrain_settings_from(tomllib.loads(text))


def test_min_zoom_above_zoom_or_max_zoom() -> None:
    base = settings_text("http://127.0.0.1:1")
    for text in (
        base.replace("min_zoom = 12", "min_zoom = 16"),
        base.replace("zoom = 15\n", "max_zoom = 13\n").replace("min_zoom = 12", "min_zoom = 14"),
    ):
        with pytest.raises(CliError, match="zoom must be a whole number from"):
            terrain_settings_from(tomllib.loads(text))
    with pytest.raises(CliError, match="max_zoom must be a whole number from 12 to 22"):
        terrain_settings_from(tomllib.loads(base.replace("zoom = 15\n", "max_zoom = 11\n")))


def test_unknown_provider_key_is_named() -> None:
    text = settings_text("http://127.0.0.1:1").replace("zoom = 15\n", "zoom = 15\nspare = 1\n")
    with pytest.raises(CliError, match=r"unknown key providers\[1\].spare"):
        terrain_settings_from(tomllib.loads(text))


# ------------------------------------------------------------------ zoom and spacing

BANGKOK = Area(
    "tiny-bangkok",
    "A tiny box in Bangkok",
    Box(100.5000, 13.7500, 100.5020, 13.7515),
    (100.5010, 13.75075),
    (150.0, 120.0),
)
LISBON = Area(
    "tiny-lisbon",
    "A tiny box in Lisbon",
    Box(-9.1400, 38.7100, -9.1380, 38.7115),
    (-9.1390, 38.71075),
    (150.0, 120.0),
)
MAX16 = "max_zoom = 16"
KM = TileSettings(size_m=1000.0)


def wide(area: Area) -> tuple[float, float, float, float]:
    """The area's box widened for tiles of 1 000 m, so that the server holds every tile."""
    w, s, e, n = box_of(area)
    return w - 0.03, s - 0.03, e + 0.03, n + 0.03


def zoom_of(folder: Path) -> dict:
    return manifest(folder)["zoom"]


def test_zoom_chosen_in_boston(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15])
    [folder] = run(server, tmp_path, [BOSTON], zoom_keys=MAX16)
    assert zoom_of(folder) == {"asked": 15, "set_by_hand": False, "rule": 15}
    assert {t["zoom"] for t in manifest(folder)["tiles"]} == {15}


def test_one_metre_in_boston(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 16])
    [folder] = run(server, tmp_path, [BOSTON], zoom_keys=MAX16, cell_m=1.0)
    assert zoom_of(folder) == {"asked": 16, "set_by_hand": False, "rule": 16}


def test_coarse_source_in_bangkok(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BANGKOK), zooms=[12], listed={"glo30": 30.0})
    [folder] = run(server, tmp_path, [BANGKOK], zoom_keys=MAX16)
    assert zoom_of(folder) == {"asked": 13, "set_by_hand": False, "rule": 13}
    m = manifest(folder)
    assert {t["zoom"] for t in m["tiles"]} == {12}
    assert {a["zoom"] for a in m["absent"]} == {13}


def test_zoom_set_by_hand(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15, 16])
    [folder] = run(server, tmp_path, [BOSTON], zoom_keys="zoom = 15\nmax_zoom = 16", cell_m=1.0)
    assert zoom_of(folder) == {"asked": 15, "set_by_hand": True, "rule": 16}
    assert {t["zoom"] for t in manifest(folder)["tiles"]} == {15}


def test_zoom_by_hand_without_max_zoom(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15])
    [folder] = run(server, tmp_path, [BOSTON])
    assert zoom_of(folder) == {"asked": 15, "set_by_hand": True, "rule": None}


def test_the_fetch_prints_the_zoom(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15, 16])
    lines: list[str] = []
    settings = terrain_settings_from(
        tomllib.loads(settings_text(server.base, zoom_keys="zoom = 15\nmax_zoom = 16", cell_m=1.0))
    )
    fetch_terrain(
        [BOSTON],
        data_dir=tmp_path,
        settings=settings,
        fetch_settings=QUICK,
        tiles=TILES,
        now=lambda: NOW,
        sleep=lambda _: None,
        log=lines.append,
    )
    assert any("zoom 15 set by hand, the rule gives 16" in line for line in lines)
    assert any("recommended spacing 1 m from fine" in line for line in lines)


def advice(folder: Path) -> dict:
    return manifest(folder)["recommendation"]


def test_recommendation_boston(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, wide(BOSTON), zooms=[12, 15])
    [folder] = run(server, tmp_path, [BOSTON], tiles=KM, zoom_keys=MAX16)
    found = advice(folder)
    assert (found["source"], found["spacing_m"], found["tile_edge_m"]) == ("fine", 1.0, 1000.0)
    assert found["data_resolution_m"] == 1.0  # the pixel of zoom 16 there is 0.88 m
    assert found["sources"]["fine"]["pixel_m"] == pytest.approx(0.88, abs=0.01)
    assert found["sources"]["glo30"]["data_resolution_m"] == 30.0


def test_recommendation_lisbon_finer_than_the_tiles(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, wide(LISBON), zooms=[12, 15], listed={"pt": 0.5})
    [folder] = run(server, tmp_path, [LISBON], tiles=KM, zoom_keys=MAX16)
    found = advice(folder)
    assert (found["source"], found["spacing_m"]) == ("pt", 1.0)
    assert found["data_resolution_m"] == pytest.approx(0.93, abs=0.01)  # the pixel, not 0.5


def test_recommendation_bangkok_rounded_to_the_tile_edge(
    server: TileServer, tmp_path: Path
) -> None:
    serve_mapterhorn(server, wide(BANGKOK), zooms=[12], listed={"glo30": 30.0})
    [folder] = run(server, tmp_path, [BANGKOK], tiles=KM, zoom_keys=MAX16)
    found = advice(folder)
    assert (found["source"], found["spacing_m"], found["data_resolution_m"]) == (
        "glo30",
        40.0,
        30.0,
    )


def test_recommendation_gsi_level_absent(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, wide(JAPAN))  # DEM5A and DEM10B tiles, none of DEM1A
    [folder] = run(server, tmp_path, [JAPAN], tiles=KM)
    found = advice(folder)
    assert (found["source"], found["spacing_m"]) == ("gsi-dem5a", 5.0)
    assert set(found["sources"]) == {"gsi-dem5a", "gsi-dem10b"}


def test_the_rounding_is_worked_out_again_for_another_edge(
    server: TileServer, tmp_path: Path
) -> None:
    serve_mapterhorn(server, wide(BANGKOK), zooms=[12], listed={"glo30": 30.0})
    [folder] = run(server, tmp_path, [BANGKOK], tiles=KM, zoom_keys=MAX16)
    held = manifest(folder)
    assert spacing_for(held, 1000.0)["spacing_m"] == 40.0  # type: ignore[index]
    assert spacing_for(held, 600.0)["spacing_m"] == 30.0  # type: ignore[index]
    assert spacing_for({}, 1000.0) is None


def test_spacing_made_finer_after_a_fetch(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15, 16])
    run(server, tmp_path, [BOSTON], zoom_keys=MAX16)
    assert run(server, tmp_path, [BOSTON], zoom_keys=MAX16) == []  # same settings: kept
    [folder] = run(server, tmp_path, [BOSTON], zoom_keys=MAX16, cell_m=1.0)
    assert zoom_of(folder)["asked"] == 16


def test_zoom_by_hand_made_coarser_is_not_fetched_again(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15, 16])
    run(server, tmp_path, [BOSTON], zoom_keys=MAX16, cell_m=1.0)
    assert run(server, tmp_path, [BOSTON], zoom_keys="zoom = 15\nmax_zoom = 16", cell_m=1.0) == []


def test_old_manifest_without_a_recorded_zoom(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), zooms=[12, 15, 16])
    [folder] = run(server, tmp_path, [BOSTON])  # zoom 15 by hand
    held = manifest(folder)
    for key in ("zoom", "recommendation"):
        del held[key]
    (folder / "manifest.json").write_text(json.dumps(held), encoding="utf-8")
    assert held_zoom(held) == 15  # the finest zoom of its stored tiles
    assert run(server, tmp_path, [BOSTON], zoom_keys=MAX16) == []  # the rule gives 15
    [again] = run(server, tmp_path, [BOSTON], zoom_keys=MAX16, cell_m=1.0)  # now 16
    assert zoom_of(again)["asked"] == 16


def test_old_coarse_manifest_is_fetched_again_once(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BANGKOK), zooms=[12], listed={"glo30": 30.0})
    [folder] = run(server, tmp_path, [BANGKOK])  # zoom 15 by hand, stored 12
    held = manifest(folder)
    del held["zoom"]
    (folder / "manifest.json").write_text(json.dumps(held), encoding="utf-8")
    [again] = run(server, tmp_path, [BANGKOK], zoom_keys=MAX16)  # stored 12 < the rule's 13
    assert zoom_of(again)["asked"] == 13
    assert run(server, tmp_path, [BANGKOK], zoom_keys=MAX16) == []


def test_a_gsi_fetch_is_never_coarser_than_the_settings(server: TileServer, tmp_path: Path) -> None:
    serve_gsi(server, box_of(JAPAN))
    run(server, tmp_path, [JAPAN])
    assert "zoom" not in manifest(latest_terrain(tmp_path, "tiny-tokyo"))
    assert run(server, tmp_path, [JAPAN], cell_m=1.0) == []
