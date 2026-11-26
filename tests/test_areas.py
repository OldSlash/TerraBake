"""Area files: anchor and size, polygon, box alone; the checks of a polygon; point mode and
its anchor; no area refused for its size."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import shapely
from shapely.geometry import Polygon

from citybake.projection import TransverseMercator
from citybake.settings import TileSettings
from citybake.tiles.grid import TileGrid, tiles_of_outline
from citybake_cli.areas import area_tiles, load_area
from citybake_cli.errors import CliError
from citybake_cli.main import main
from overture_fixture import write_release

REPO = Path(__file__).resolve().parents[1]
RELEASE = "2099-01-01.0"

# Five points around a bend of a river, about 4 km across, near Tokyo's anchor
BEND = [
    [139.735, 35.670],
    [139.775, 35.668],
    [139.778, 35.690],
    [139.755, 35.684],
    [139.738, 35.700],
]


def write_area(folder: Path, key: str, text: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{key}.toml").write_text(f'name = "{key}"\n' + text, encoding="utf-8")
    return folder


def write_settings(path: Path, **tiles: object) -> Path:
    text = (REPO / "bake.toml").read_text(encoding="utf-8")
    for key, value in tiles.items():
        old = next(line for line in text.splitlines() if line.startswith(f"{key} = "))
        text = text.replace(old, f"{key} = {json.dumps(value)}")
    path.write_text(text, encoding="utf-8")
    return path


def fetch_command(tmp_path: Path, key: str, *extra: str) -> int:
    """`citybake fetch <key>` on an empty synthetic release, with the catalogue read from a
    local file."""
    catalog = tmp_path / "catalog.json"
    if not catalog.exists():
        catalog.write_text(json.dumps({"latest": RELEASE}), encoding="utf-8")
    source = tmp_path / "bucket"
    if not source.exists():
        write_release(source, RELEASE, {})
    settings = [] if "--bake-settings" in extra else ["--bake-settings", str(REPO / "bake.toml")]
    return main(
        ["fetch", key, *extra, *settings]
        + ["--source", str(source), "--catalog", str(catalog)]
        + ["--areas-dir", str(tmp_path / "areas"), "--data-dir", str(tmp_path / "data")]
    )


def test_polygon_area(tmp_path: Path) -> None:
    areas = write_area(
        tmp_path / "areas", "bend", f"anchor = [139.753, 35.685]\npolygon = {BEND}\n"
    )
    area = load_area(areas, "bend", mode="point")
    assert area.polygon == Polygon(BEND)
    assert area.outline() == Polygon(BEND)
    assert area.anchor == (139.753, 35.685) and area.has_anchor
    assert area.box.as_list() == list(shapely.bounds(Polygon(BEND)))
    [(grid, tiles)] = area_tiles(area, TileSettings(), 0.1)
    assert grid == TileGrid.point((139.753, 35.685), 1000.0, 0.1)  # counted from the anchor
    assert tiles == tiles_of_outline(grid, Polygon(BEND))
    full = {
        (i, j)
        for i in range(min(t[0] for t in tiles), max(t[0] for t in tiles) + 1)
        for j in range(min(t[1] for t in tiles), max(t[1] for t in tiles) + 1)
    }
    assert set(tiles) < full  # the bend's tiles, not its box's
    # the size holds the polygon around the anchor, for commands that take a rectangle
    tm = TransverseMercator(139.753, 35.685)
    x, y = tm.forward(np.array([p[0] for p in BEND]), np.array([p[1] for p in BEND]))
    assert area.size_m[0] >= 2 * np.abs(x).max() and area.size_m[1] >= 2 * np.abs(y).max()


def test_polygon_without_an_anchor_in_point_mode(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    areas = write_area(tmp_path / "areas", "bend", f"polygon = {BEND}\n")
    with pytest.raises(CliError, match="anchor") as error:
        load_area(areas, "bend", mode="point")
    assert "area bend" in str(error.value)
    assert fetch_command(tmp_path, "bend") == 1
    err = capsys.readouterr().err
    assert "area bend" in err and "anchor" in err
    assert not (tmp_path / "data" / "raw").exists()
    # in grid mode the same file is accepted
    area = load_area(areas, "bend", mode="grid")
    assert not area.has_anchor
    found = area_tiles(area, TileSettings(mode="grid"), 0.1)
    assert [grid.strip for grid, _ in found] == [139]
    grid_settings = write_settings(tmp_path / "grid.toml", mode="grid")
    assert fetch_command(tmp_path, "bend", "--bake-settings", str(grid_settings)) == 0
    manifest = json.loads(
        (tmp_path / "data" / "raw" / "bend" / RELEASE / "manifest.json").read_text("utf-8")
    )
    assert manifest["outline"]["anchor"] is None
    assert manifest["region"]["mode"] == "grid" and manifest["region"]["parts"][0]["strip"] == 139


def test_large_area_accepted(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    areas = write_area(
        tmp_path / "areas", "big", "anchor = [100.52, 13.745]\nsize_m = [100000, 100000]\n"
    )
    area = load_area(areas, "big")
    assert area.size_m == (100_000.0, 100_000.0)
    assert fetch_command(tmp_path, "big") == 0
    err = capsys.readouterr().err
    assert "citybake: warning: area big:" in err and "10 000 tiles" in err
    assert (tmp_path / "data" / "raw" / "big" / RELEASE / "manifest.json").is_file()


def test_polygon_crossing_itself(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    eight = [[139.74, 35.67], [139.76, 35.69], [139.76, 35.67], [139.74, 35.69]]
    areas = write_area(
        tmp_path / "areas", "eight", f"anchor = [139.75, 35.68]\npolygon = {eight}\n"
    )
    with pytest.raises(CliError, match="polygon") as error:
        load_area(areas, "eight")
    assert "area eight" in str(error.value)
    (tmp_path / "catalog.json").write_text("{}", encoding="utf-8")  # unreadable: refused first
    assert fetch_command(tmp_path, "eight") == 1
    err = capsys.readouterr().err
    assert "area eight" in err and "polygon" in err


@pytest.mark.parametrize(
    ("polygon", "message"),
    [
        ([[10.0, 20.0], [10.1, 20.0], [10.0, 20.0]], "three distinct points"),
        ([[10.0, 20.0], [10.1, 20.0], [10.2, 20.0]], "simple polygon"),  # no area
        ([[10.0, 20.0], [10.1, 20.0], [10.1, 95.0]], "out of range"),
        ([[-100.0, 0.0], [90.0, 0.0], [90.0, 1.0], [-100.0, 1.0]], "180 degrees"),
        ([[10.0, 20.0], [10.1, 20.0]], "three distinct points"),
        ([[10.0, 20.0], [10.1], [10.1, 20.1]], "pairs"),
        ("not a list", "pairs"),
    ],
)
def test_polygon_checks(tmp_path: Path, polygon: object, message: str) -> None:
    areas = write_area(tmp_path / "areas", "x", f"polygon = {json.dumps(polygon)}\n")
    with pytest.raises(CliError, match=message) as error:
        load_area(areas, "x")
    assert "area x" in str(error.value) and "polygon" in str(error.value)


def test_closed_and_open_polygon_are_the_same(tmp_path: Path) -> None:
    write_area(tmp_path / "a", "x", f"anchor = [139.753, 35.685]\npolygon = {BEND}\n")
    write_area(tmp_path / "b", "x", f"anchor = [139.753, 35.685]\npolygon = {BEND + BEND[:1]}\n")
    assert load_area(tmp_path / "a", "x") == load_area(tmp_path / "b", "x")


def test_anchor_with_size_and_no_box(tmp_path: Path) -> None:
    areas = write_area(
        tmp_path / "areas", "x", "anchor = [139.753, 35.685]\nsize_m = [6000, 4000]\n"
    )
    area = load_area(areas, "x")
    assert area.polygon is None and area.size_m == (6000.0, 4000.0)
    tm = TransverseMercator(139.753, 35.685)
    coords = shapely.get_coordinates(area.outline())
    x, y = tm.forward(coords[:, 0], coords[:, 1])
    assert np.abs(np.abs(x).max() - 3000) < 1e-6 and np.abs(np.abs(y).max() - 2000) < 1e-6
    gaps = np.hypot(np.diff(x), np.diff(y))
    assert gaps.max() <= 100.0 + 1e-6  # points at most 100 m apart
    west, south, east, north = area.box.as_list()
    assert (west, south) == tuple(coords.min(axis=0)) and (east, north) == tuple(coords.max(axis=0))
    assert area.km2() == 24.0


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("", "needs an anchor with size_m, a polygon, or a box"),
        ("anchor = [139.753, 35.685]\n", "needs an anchor with size_m"),
        ("size_m = [100, 100]\n", "needs an anchor with size_m"),
        (f"anchor = [139.753, 35.685]\nsize_m = [100, 100]\npolygon = {BEND}\n", "not both"),
        ("anchor = [200.0, 35.0]\nsize_m = [100, 100]\n", "anchor"),
    ],
)
def test_incomplete_or_ambiguous_outline_refused(tmp_path: Path, text: str, message: str) -> None:
    areas = write_area(tmp_path / "areas", "x", text)
    with pytest.raises(CliError, match=message) as error:
        load_area(areas, "x")
    assert "area x" in str(error.value)


def test_tiles_of_a_test_area() -> None:
    area = load_area(REPO / "areas", "tokyo", mode="point")
    [(grid, tiles)] = area_tiles(area, TileSettings(), 0.1)
    assert grid.tm == TransverseMercator(139.753, 35.685)
    assert tiles == [(i, j) for i in range(-5, 5) for j in range(-5, 5)]
