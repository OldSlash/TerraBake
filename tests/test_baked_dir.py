"""`--baked-dir` of `bake`, `join` and `bake-terrain`, and `python -m citybake_cli`."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
import tomllib
from pathlib import Path
from types import ModuleType

from citybake.settings import BakeSettings
from citybake_cli import __version__
from citybake_cli.main import main
from terrain_fixture import TileServer, write_city_tiles
from test_terrain_bake import JAPAN, bake_file, fetch, serve_japan, settings_text, write_areas
from tile_bake_fixture import (
    Place,
    area,
    fetched,
    hashes,
    rich_rows,
    settings_file,
    shipped_settings,
    write_area,
)

REPO = Path(__file__).resolve().parents[1]


def compare_tool() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "compare_bakes", REPO / "tools" / "compare_bakes.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_module_runs_the_command_line() -> None:
    """Scenario: Version through the module."""
    done = subprocess.run(
        [sys.executable, "-m", "citybake_cli", "--version"], capture_output=True, text=True
    )
    assert done.returncode == 0
    assert done.stdout.strip() == f"citybake {__version__}"
    wrong = subprocess.run(
        [sys.executable, "-m", "citybake_cli", "nosuchcommand"], capture_output=True, text=True
    )
    assert wrong.returncode == 2
    assert wrong.stderr.startswith("usage: citybake")


def small_area(tmp_path: Path, mode: str = "point") -> tuple[Path, Path]:
    the_area = area("small", (139.753, 35.685), 2000)
    settings = shipped_settings(tiles={"mode": mode})
    data = fetched(tmp_path, [the_area], rich_rows(Place()), settings=settings)
    areas = write_area(
        tmp_path / "areas", "small", "anchor = [139.753, 35.685]\nsize_m = [2000, 2000]\n"
    )
    return data, areas


def test_bake_and_join_into_another_folder(tmp_path: Path) -> None:
    """Scenario: Tokyo into another folder (on a synthetic area)."""
    data, areas = small_area(tmp_path)
    common = ["--data-dir", str(data), "--areas-dir", str(areas)]
    common += ["--settings", str(REPO / "bake.toml"), "--ids"]
    assert main(["bake", "small", *common]) == 0
    assert main(["join", "small", *common]) == 0
    before = hashes(data / "baked")
    other = tmp_path / "other"
    assert main(["bake", "small", *common, "--baked-dir", str(other)]) == 0
    assert main(["join", "small", *common, "--baked-dir", str(other)]) == 0
    assert hashes(data / "baked") == before
    assert (other / "small" / "index.json").is_file()
    assert (other / "small.city.parquet").is_file()
    assert compare_tool().compare(data / "baked", other) == []


def test_grid_strips_into_another_folder(tmp_path: Path) -> None:
    """Scenario: Grid strips into another folder (on a synthetic area)."""
    data, areas = small_area(tmp_path, "grid")
    grid = settings_file(tmp_path / "grid.toml", tiles={"mode": "grid"})
    common = ["--data-dir", str(data), "--areas-dir", str(areas), "--settings", str(grid)]
    other = tmp_path / "other"
    assert main(["bake", "small", *common, "--baked-dir", str(other)]) == 0
    assert sorted(p.name for p in (other / "grid").iterdir() if p.is_dir()) == ["139"]
    assert not (data / "baked").exists()
    assert main(["bake", "small", *common]) == 0
    assert compare_tool().compare(data / "baked", other) == []


def test_terrain_into_another_folder(tmp_path: Path) -> None:
    server = TileServer()
    try:
        serve_japan(server)
        fetch(server, tmp_path, JAPAN)
        areas = write_areas(tmp_path, JAPAN)
        terrain = tmp_path / "terrain.toml"
        terrain.write_text(settings_text(server.base), encoding="utf-8")
        common = ["--data-dir", str(tmp_path), "--areas-dir", str(areas)]
        settings_path = bake_file(tmp_path)
        common += ["--settings", str(terrain), "--bake-settings", str(settings_path)]
        city = BakeSettings.from_mapping(tomllib.loads(settings_path.read_text(encoding="utf-8")))
        other = tmp_path / "other"
        write_city_tiles(other, JAPAN, city.tiles, city.unit_m)
        assert main(["bake-terrain", JAPAN.key, *common, "--baked-dir", str(other)]) == 0
        assert not (tmp_path / "baked").exists()
        write_city_tiles(tmp_path / "baked", JAPAN, city.tiles, city.unit_m)
        assert main(["bake-terrain", JAPAN.key, *common]) == 0
    finally:
        server.close()
    tiles = hashes(other / JAPAN.key / "tiles", "*.terrain.parquet")
    assert tiles
    assert tiles == hashes(tmp_path / "baked" / JAPAN.key / "tiles", "*.terrain.parquet")
