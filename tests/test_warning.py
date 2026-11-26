"""The size warning, from area files alone: km², tiles and chunks, the estimates, the
distortion; and the chunks it counts."""

from __future__ import annotations

import io
import json
from pathlib import Path

import pytest

from citybake.settings import BakeSettings, TileSettings
from citybake.tiles.grid import TileGrid
from citybake_cli.areas import area_from_mapping, area_tiles, load_area
from citybake_cli.fetch import read_bake_settings
from citybake_cli.main import main
from citybake_cli.warning import (
    OTHER_BYTES_PER_KM2,
    SEGMENT_BYTES_PER_KM2,
    Chunk,
    area_chunks,
    chunks_of,
    distortion_cm_per_km,
    estimate,
    runs,
    warn,
    warning_line,
)
from overture_fixture import write_release

REPO = Path(__file__).resolve().parents[1]
RELEASE = "2099-01-01.0"
SHIPPED = read_bake_settings(REPO / "bake.toml")


def fetch_area(tmp_path: Path, text: str) -> int:
    """`citybake fetch` of one area file on an empty synthetic release."""
    areas = tmp_path / "areas"
    areas.mkdir()
    (areas / "x.toml").write_text('name = "X"\n' + text, encoding="utf-8")
    catalog = tmp_path / "catalog.json"
    catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    source = write_release(tmp_path / "bucket", RELEASE, {})
    return main(
        ["fetch", "x", "--bake-settings", str(REPO / "bake.toml")]
        + ["--source", str(source), "--catalog", str(catalog)]
        + ["--areas-dir", str(areas), "--data-dir", str(tmp_path / "data")]
    )


def test_warning_for_tokyo() -> None:
    stream = io.StringIO()
    figures = warn(load_area(REPO / "areas", "tokyo"), SHIPPED.tiles, SHIPPED.unit_m, stream=stream)
    line = stream.getvalue()
    assert line.count("\n") == 1 and line.startswith("citybake: warning: area tokyo: ")
    assert "100.0 km²" in line
    assert "100 tiles of 1000 m in 4 chunks" in line
    assert "estimated memory about 0.37 GB per chunk" in line
    assert "time about 74 s" in line
    assert "(estimates from Osaka's measured bake" in line
    assert "0.03 cm per km at 5.0 km from the central meridian" in line
    assert "exceeds" not in line
    assert (figures.tiles, figures.chunks) == (100, 4)


def test_large_area_goes_on(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    text = "anchor = [100.52, 13.745]\nsize_m = [100000, 100000]\n"
    area = area_from_mapping(
        "x", {"name": "X", "anchor": [100.52, 13.745], "size_m": [100_000, 100_000]}
    )
    line = warning_line(estimate(area, SHIPPED.tiles, SHIPPED.unit_m))
    assert "10 000 tiles of 1000 m in 169 chunks" in line
    assert "3.1 cm per km at 50.0 km" in line
    assert "about 0.75 GB per chunk" in line and "about 89 minutes" in line
    assert fetch_area(tmp_path, text) == 0  # the fetch goes on
    captured = capsys.readouterr()
    assert "10 000 tiles of 1000 m in 169 chunks" in captured.err
    assert "release 2099-01-01.0" in captured.out
    assert (tmp_path / "data" / "raw" / "x" / RELEASE / "manifest.json").is_file()


def test_warning_before_the_first_request(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    areas = tmp_path / "areas"
    areas.mkdir()
    (areas / "x.toml").write_text(
        'name = "X"\nanchor = [10.0, 20.0]\nsize_m = [1000, 1000]\n', encoding="utf-8"
    )
    code = main(
        ["fetch", "x", "--bake-settings", str(REPO / "bake.toml")]
        + ["--catalog", str(tmp_path / "missing.json"), "--source", str(tmp_path / "none")]
        + ["--areas-dir", str(areas), "--data-dir", str(tmp_path / "data")]
    )
    assert code == 1  # the catalogue cannot be read
    err = capsys.readouterr().err
    assert err.index("citybake: warning: area x:") < err.index("citybake: error:")


def test_estimate_of_a_chunk() -> None:
    grid = TileGrid.point((139.753, 35.685), 1000.0, 0.1)
    tiles = tuple((i, j) for j in range(8) for i in range(8))
    chunk = Chunk(grid, (0, 7), (0, 7), tiles)
    assert chunk.tiles_km2() == 64.0
    assert chunk.region_km2(3000.0) == 196.0
    memory, _ = chunk.estimate(3000.0)
    assert memory == pytest.approx(6.29e6 * 64 + 1.79e6 * 196)
    assert round(memory / 1e9, 2) == 0.75
    assert (OTHER_BYTES_PER_KM2, SEGMENT_BYTES_PER_KM2) == (6.29e6, 1.79e6)


def test_wide_point_area(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert SHIPPED.unit_m == 0.1
    assert fetch_area(tmp_path, "anchor = [10.0, 45.0]\nsize_m = [140000, 2000]\n") == 0
    err = capsys.readouterr().err
    assert "6.0 cm per km at 70.0 km" in err
    assert "which exceeds half the coordinate unit per kilometre (5 cm at 0.1 m)" in err
    assert (tmp_path / "data" / "raw" / "x" / RELEASE / "manifest.json").is_file()


def test_distortion_formula() -> None:
    assert distortion_cm_per_km(0.0) == 0.0
    assert distortion_cm_per_km(70_000.0) == pytest.approx(70_000.0**2 / (2 * 6_371_000.0**2) * 1e5)


def test_runs_balanced() -> None:
    assert runs(-5, 4, 8) == [(-5, -1), (0, 4)]
    assert runs(0, 3, 8) == [(0, 3)]
    hundred = runs(-50, 49, 8)
    assert [b - a + 1 for a, b in hundred] == [8] * 9 + [7] * 4
    assert hundred[0][0] == -50 and hundred[-1][1] == 49
    assert all(b + 1 == c for (_, b), (c, _) in zip(hundred, hundred[1:], strict=False))
    assert [b - a + 1 for a, b in runs(0, 16, 8)] == [6, 6, 5]


def test_chunks_in_baking_order() -> None:
    area = load_area(REPO / "areas", "tokyo")
    chunks = area_chunks(area_tiles(area, TileSettings(), 0.1), 8)
    assert [(c.columns, c.rows) for c in chunks] == [
        ((-5, -1), (-5, -1)),
        ((0, 4), (-5, -1)),
        ((-5, -1), (0, 4)),
        ((0, 4), (0, 4)),
    ]
    assert all(len(c.tiles) == 25 for c in chunks)
    assert chunks[0].tiles[:2] == ((-5, -5), (-4, -5))  # sorted by j, then i
    grid = chunks[0].grid
    sparse = chunks_of(grid, [(0, 0), (9, 9)], 5)
    assert [(c.columns, c.rows, c.tiles) for c in sparse] == [
        ((0, 4), (0, 4), ((0, 0),)),
        ((5, 9), (5, 9), ((9, 9),)),
    ]


def test_margin_given_overrides_the_settings() -> None:
    area = load_area(REPO / "areas", "tokyo")
    settings = BakeSettings.from_mapping(
        {"tolerance_m": {"buildings": 0.3, "segments": 1.0, "water": 1.0, "green": 2.0}}
    )
    wide = estimate(area, settings.tiles, settings.unit_m, 6000.0)
    assert wide.margin_m == 6000.0 and "6000 m margin" in warning_line(wide)
    assert wide.chunk_bytes > estimate(area, settings.tiles, settings.unit_m).chunk_bytes
