"""Areas given as grid tiles (`tiles = [[strip, i, j], ...]`): exactly those tiles are fetched
and baked in grid mode, and a file of tiles that point mode cannot take, or that is empty,
repeats a tile, names a strip out of range or gives an outline beside them, is refused."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from citybake.settings import TileSettings
from citybake.tiles.grid import TileGrid, grid_tiles
from citybake_cli.areas import all_area_keys, area_from_mapping, area_tiles, load_area
from citybake_cli.errors import CliError
from citybake_cli.fetch import fetch_region
from citybake_cli.main import main
from citybake_cli.tile_set import tile_places
from tile_bake_fixture import (
    REPO,
    Place,
    bake_into,
    fetched,
    rich_rows,
    shipped_settings,
    write_area,
)

WEST = (135.3, 34.7)
GRID = {"mode": "grid"}


def tile_at(point: tuple[float, float], size_m: float = 1000.0) -> tuple[int, int, int]:
    """The grid tile of strip 135 holding a point."""
    grid = TileGrid.grid(135, size_m, 0.1)
    x, y = grid.units([point[0]], [point[1]])
    i, j = grid.tile_of(x, y)
    return 135, int(i[0]), int(j[0])


def tiles_area(tiles: list[Any], **more: Any) -> Any:
    return area_from_mapping("two", {"name": "Two", "tiles": tiles, **more})


def test_two_tiles_baked(tmp_path: Path) -> None:
    """Scenario: Two tiles. Exactly the two tiles listed are fetched and baked."""
    strip, i, j = tile_at(WEST)
    the_area = tiles_area([[strip, i, j], [strip, i + 1, j]])
    settings = shipped_settings(tiles=GRID)
    data = fetched(tmp_path, [the_area], rich_rows(Place(WEST)), settings=settings)
    baked, report = bake_into(data, "two", the_area, tmp_path / "baked", settings)
    assert tile_places(baked / "135", "grid") == [(i, j), (i + 1, j)]
    assert report["set"]["tiles"] == 2
    assert report["set"]["km2"] == 2.0
    region = fetch_region(the_area, settings.tiles, settings.unit_m)
    assert [part.tiles for part in region.parts] == [(i, j, i + 1, j)]


def test_tiles_of_two_strips_grouped() -> None:
    the_area = tiles_area([[136, 0, 5], [135, 2, 3], [135, 1, 3]])
    found = area_tiles(the_area, TileSettings(mode="grid", size_m=4000.0), 0.1)
    assert [(g.strip, cells) for g, cells in found] == [(135, [(1, 3), (2, 3)]), (136, [(0, 5)])]


def test_point_mode_refused(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Point mode. The command exits with code 1 naming the area and `tiles`."""
    areas = write_area(tmp_path / "areas", "two", "tiles = [[135, 0, 0], [135, 1, 0]]\n")
    code = main(["fetch", "two", "--areas-dir", str(areas), "--data-dir", str(tmp_path / "data")])
    assert code == 1
    err = capsys.readouterr().err
    assert "area two" in err and "tiles" in err and "grid mode" in err
    assert not (tmp_path / "data").exists()


def test_repeated_tile_refused(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    """Scenario: Repeated tile, refused before any network access."""
    areas = write_area(tmp_path / "areas", "two", "tiles = [[135, 0, 0], [135, 0, 0]]\n")
    settings = tmp_path / "grid.toml"
    from tile_bake_fixture import settings_file

    settings_file(settings, tiles=GRID)
    code = main(
        ["fetch", "two", "--areas-dir", str(areas), "--data-dir", str(tmp_path / "data")]
        + ["--bake-settings", str(settings), "--source", "http://127.0.0.1:9/nowhere"]
    )
    assert code == 1
    err = capsys.readouterr().err
    assert "area two" in err and "[135, 0, 0]" in err and "twice" in err


@pytest.mark.parametrize(
    ("value", "more", "words"),
    [
        ([], {}, "non-empty"),
        ([[180, 0, 0]], {}, "strip 180"),
        ([[-181, 0, 0]], {}, "strip -181"),
        ([[135, 0]], {}, "is not [strip, i, j]"),
        ([[135, 0.5, 0]], {}, "is not [strip, i, j]"),
        ([[135, 0, 0]], {"anchor": [135.3, 34.7]}, "anchor"),
        ([[135, 0, 0]], {"size_m": [100, 100]}, "size_m"),
        ([[135, 0, 0]], {"box": [135, 34, 136, 35]}, "box"),
        ([[135, 0, 0]], {"polygon": [[135, 34], [136, 34], [136, 35]]}, "polygon"),
    ],
)
def test_bad_tiles_refused(value: Any, more: dict[str, Any], words: str) -> None:
    with pytest.raises(CliError) as caught:
        tiles_area(value, **more)
    message = str(caught.value)
    assert "area two" in message and words in message


def test_existing_areas_give_the_same_tiles() -> None:
    """The area files of the repository give the tiles their outlines give, in both modes."""
    for key in all_area_keys(REPO / "areas"):
        area = load_area(REPO / "areas", key)
        assert area.tiles is None
        for size in (1000.0, 4000.0):
            found = area_tiles(area, TileSettings(mode="grid", size_m=size), 0.1)
            expected = grid_tiles(area.outline(), size, 0.1)
            assert [(g.strip, c) for g, c in found] == [(g.strip, c) for g, c in expected], key
