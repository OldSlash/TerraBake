"""The terrain bake's warning for a spacing finer than the data, and its report entry."""

from __future__ import annotations

import hashlib
import json
import tomllib
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest

import citybake_cli.terrain_bake as terrain_bake
from citybake.settings import TileSettings
from citybake.terrain_spacing import pixel_m
from citybake_cli.terrain_settings import terrain_settings_from
from terrain_fixture import TileServer, gsi_png, tile_lonlat, tiles_over
from test_terrain_bake import BOSTON, JAPAN, bake, box_of, heights_of
from test_terrain_fetch import run, serve_mapterhorn, settings_text

TILES = TileSettings(size_m=100.0)
MAX16 = "max_zoom = 16"
HAND = "zoom = 15\nmax_zoom = 16"
BOSTON_LAT = 42.355


@pytest.fixture
def server() -> Iterator[TileServer]:
    s = TileServer()
    yield s
    s.close()


def terrain(server: TileServer, **kw: Any) -> Any:
    return terrain_settings_from(tomllib.loads(settings_text(server.base, **kw)))


def report_of(folder: Path) -> dict[str, Any]:
    return json.loads((folder / "terrain.report.json").read_text(encoding="utf-8"))


def baked(
    server: TileServer,
    tmp_path: Path,
    fetch_kw: dict[str, Any],
    bake_kw: dict[str, Any],
    sources: dict[str, float],
    zooms: tuple[int, ...] = (12, 15),
) -> Path:
    serve_mapterhorn(server, box_of(BOSTON), list(zooms), listed=sources)
    run(server, tmp_path, [BOSTON], tiles=TILES, **fetch_kw)
    return bake(server, tmp_path, BOSTON, terrain=terrain(server, **bake_kw))


def test_coarse_source(
    server: TileServer, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Coarse source (Bangkok's GLO-30 over a synthetic area)."""
    folder = baked(
        server, tmp_path, {"zoom_keys": MAX16}, {"zoom_keys": MAX16}, {"glo30": 30.0}, (12,)
    )
    report = report_of(folder)
    [entry] = report["finer_than_data"]
    assert entry["source"] == "glo30"
    assert entry["resolution_m"] == 30.0
    assert entry["points"] == report["points"]["by_source"]["glo30"] > 0
    assert entry["pixel_m"] == pytest.approx(pixel_m(12, BOSTON_LAT), rel=1e-2)
    assert entry["new_fetch_finer"] is False  # 30 m is the source's own resolution
    err = capsys.readouterr().err
    lines = [line for line in err.splitlines() if "glo30" in line]
    assert len(lines) == 1
    assert lines[0].startswith("citybake: warning: tiny-boston:")
    assert "30 m" in lines[0] and f"{entry['points']} points" in lines[0]


def test_spacing_within_the_data(
    server: TileServer, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Spacing within the data."""
    folder = baked(server, tmp_path, {}, {}, {"fine": 1.0, "glo30": 30.0})
    assert report_of(folder)["finer_than_data"] == []
    assert "warning" not in capsys.readouterr().err


def test_fill_level_of_a_gsi_area(
    server: TileServer, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Fill level of a GSI area: DEM5A only east of a line, DEM10B everywhere."""
    box = box_of(JAPAN)
    for x, y in tiles_over(box, 15):
        lon, lat = tile_lonlat(15, x, y, 256)
        h = np.where(lon > 139.7510, heights_of(lon, lat, None), np.nan)
        server.routes[f"/gsi/dem5a_png/15/{x}/{y}.png"] = gsi_png(h)
    for x, y in tiles_over(box, 14):
        lon, lat = tile_lonlat(14, x, y, 256)
        server.routes[f"/gsi/dem_png/14/{x}/{y}.png"] = gsi_png(heights_of(lon, lat, None))
    run(server, tmp_path, [JAPAN], tiles=TILES)
    folder = bake(server, tmp_path, JAPAN, terrain=terrain(server))
    report = report_of(folder)
    [entry] = report["finer_than_data"]
    assert entry["source"] == "gsi-dem10b" and entry["resolution_m"] == 10.0
    assert 0 < entry["points"] == report["points"]["by_source"]["gsi-dem10b"]
    assert entry["new_fetch_finer"] is False and "zoom_held" not in entry
    err = capsys.readouterr().err
    assert err.count("warning") == 1 and "gsi-dem10b" in err


def test_one_metre_after_a_fetch_for_five(
    server: TileServer, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: One metre after a fetch for five."""
    folder = baked(
        server,
        tmp_path,
        {"zoom_keys": MAX16},
        {"zoom_keys": MAX16, "cell_m": 1.0},
        {"fine": 1.0, "glo30": 30.0},
        (12, 15, 16),
    )
    [entry] = report_of(folder)["finer_than_data"]
    assert entry["source"] == "fine"
    assert entry["pixel_m"] == pytest.approx(1.77, abs=0.02)
    assert entry["new_fetch_finer"] is True
    assert (entry["zoom_held"], entry["zoom_now"], entry["zoom_rule"]) == (15, 16, 16)
    assert entry["zoom_by_hand"] is False
    err = capsys.readouterr().err
    assert "`citybake fetch-terrain tiny-boston --force` would fetch zoom 16" in err


def test_zoom_set_by_hand(
    server: TileServer, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """Scenario: Zoom set by hand."""
    folder = baked(
        server,
        tmp_path,
        {"zoom_keys": HAND, "cell_m": 1.0},
        {"zoom_keys": HAND, "cell_m": 1.0},
        {"fine": 1.0, "glo30": 30.0},
        (12, 15, 16),
    )
    [entry] = report_of(folder)["finer_than_data"]
    assert entry["source"] == "fine" and entry["pixel_m"] == pytest.approx(1.77, abs=0.02)
    assert entry["zoom_by_hand"] is True and entry["new_fetch_finer"] is False
    assert (entry["zoom_held"], entry["zoom_now"], entry["zoom_rule"]) == (15, 15, 16)
    assert "source_rule" in entry
    err = capsys.readouterr().err
    assert "zoom 15 is set by hand, the rule gives 16" in err
    assert "--force" not in err


def test_the_joined_report_holds_the_entry(server: TileServer, tmp_path: Path) -> None:
    serve_mapterhorn(server, box_of(BOSTON), [12], listed={"glo30": 30.0})
    run(server, tmp_path, [BOSTON], tiles=TILES, zoom_keys=MAX16)
    bake(
        server,
        tmp_path,
        BOSTON,
        terrain=terrain(server, zoom_keys=MAX16),
        output={"join": True},
    )
    joined = json.loads(
        (tmp_path / "baked" / "tiny-boston.terrain.report.json").read_text(encoding="utf-8")
    )
    [entry] = joined["finer_than_data"]
    assert entry["source"] == "glo30"
    assert entry["points"] == joined["points"]["by_source"]["glo30"]


def test_the_warning_changes_no_file(
    server: TileServer, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A bake with and without a warning writes the same terrain files, notice and `set.json`."""
    serve_mapterhorn(server, box_of(BOSTON), [12], listed={"glo30": 30.0})
    run(server, tmp_path, [BOSTON], tiles=TILES, zoom_keys=MAX16)
    settings = terrain(server, zoom_keys=MAX16)

    def hashes(folder: Path) -> dict[str, str]:
        files = [*sorted((folder / "tiles").glob("*.terrain.parquet"))]
        files += [folder / "terrain.NOTICE.txt", folder / "set.json"]
        return {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in files}

    folder = bake(server, tmp_path, BOSTON, terrain=settings)
    assert report_of(folder)["finer_than_data"]
    with_warning = hashes(folder)
    monkeypatch.setattr(terrain_bake, "finer_than_data", lambda *a, **k: [])
    folder = bake(server, tmp_path, BOSTON, terrain=settings)
    assert report_of(folder)["finer_than_data"] == []
    assert hashes(folder) == with_warning
