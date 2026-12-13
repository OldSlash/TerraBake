"""tools/check_seams.py: the seams of a grid folder, on two synthetic tiles of strip 135 holding a
bridge whose deck is cut at their border."""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np

from citymap import LayerArrays, city_bytes
from golden_cities import layer, listed, tile_header, with_pieces

REPO = Path(__file__).resolve().parents[1]
STRIP = 135
KEY = 11068046444225730969
# the deck's cut end in tile (0, 0): the line's end on the ground 80 units on, at (180, 20);
# its cut start in tile (1, 0): the line's start on the ground 80 units back, at (20, 20)
WEST_ANCHORS = [800, 80, 0]
EAST_ANCHORS = [800, -80, 0]


def check_tool() -> ModuleType:
    spec = importlib.util.spec_from_file_location("check_seams", REPO / "tools" / "check_seams.py")
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # its dataclasses look their module up
    spec.loader.exec_module(module)
    return module


def deck(
    points: list[tuple[int, int]], heights: list[int], piece: tuple[int, int, int, int]
) -> LayerArrays:
    """A segment layer of one bridge piece (a road at the given heights) of the line KEY."""
    segments = layer(2, [(0, 1, [(0, points)])])
    segments.columns = {
        "class": np.array([3], dtype=np.uint8),
        "subclass": np.array([0], dtype=np.uint8),
        "oneway": np.array([False]),
    }
    segments.lists = {"spans": listed([[1, 0, 0, len(points) - 1]]), "zs": listed([heights])}
    return with_pieces(segments, [piece])


def tile_bytes(i: int, segments: LayerArrays, anchors: list[int]) -> bytes:
    tile = {"mode": "grid", "strip": STRIP, "size_m": 10.0, "i": i, "j": 0, "corner": [100 * i, 0]}
    header: dict[str, Any] = tile_header(
        (135.0, 0.0),
        0.1,
        tile,
        [10.0 * i, 0.0, 10.0 * (i + 1), 10.0],
        [135.0, 0.0, 135.0001, 0.0001],
    )
    if anchors:
        header["cut_anchors"] = anchors
    return city_bytes(header, [segments])


def write_grid(root: Path, west: list[int], east: list[int] | None) -> Path:
    """A grid folder with tile (0, 0) and, unless `east` is None, tile (1, 0) of strip 135, of
    10 m at a unit of 0.1 m. The deck rises from the ground at (20, 20) to height 50 at
    (50, 20), is cut at (100, 20) on the border and comes down to the ground at (180, 20)."""
    grid = root / "grid"
    folder = grid / str(STRIP)
    folder.mkdir(parents=True)
    (grid / "set.json").write_text(
        json.dumps({"mode": "grid", "size_m": 10.0, "unit_m": 0.1}), encoding="utf-8"
    )
    piece = deck([(20, 20), (50, 20), (100, 20)], [0, 50, 50], (KEY, 0, 0, 1))
    (folder / "0_0.city.parquet").write_bytes(tile_bytes(0, piece, west))
    if east is not None:
        piece = deck([(100, 20), (150, 20), (180, 20)], [50, 50, 0], (KEY, 80, 1, 0))
        (folder / "1_0.city.parquet").write_bytes(tile_bytes(1, piece, east))
    return grid


def test_bridge_across_a_border_passes(tmp_path: Path) -> None:
    """Scenario: Bridge across a tile border."""
    grid = write_grid(tmp_path, WEST_ANCHORS, EAST_ANCHORS)
    tool = check_tool()
    result = tool.check_grid(grid)
    counts = result.total
    assert result.failures == []
    assert (counts.tiles, counts.borders_checked, counts.borders_open) == (2, 1, 6)
    assert (counts.cut_ends_checked, counts.cut_ends_open) == (2, 0)
    assert (counts.cut_ends_off_ground, counts.anchors_compared) == (2, 2)
    out = tmp_path / "out" / "seams.json"
    assert tool.main([str(grid), "--json", str(out)]) == 0
    written = json.loads(out.read_text(encoding="utf-8"))
    assert written["total"]["borders_checked"] == 1
    assert written["failures"] == []


def test_a_changed_anchor_fails(tmp_path: Path) -> None:
    grid = write_grid(tmp_path, WEST_ANCHORS, [801, -80, 0])
    tool = check_tool()
    result = tool.check_grid(grid)
    assert len(result.failures) == 1
    failure = result.failures[0]
    assert failure.tiles == ["135/1_0", "135/0_0"]
    assert (failure.layer, failure.key, failure.point) == ("segments", KEY, [100, 20])
    assert "[801, -80, 0]" in failure.problem and "[800, -80, 0]" in failure.problem
    assert result.total.failing_borders == 1
    assert tool.main([str(grid)]) == 1


def test_a_cut_end_not_met_fails(tmp_path: Path) -> None:
    grid = write_grid(tmp_path, WEST_ANCHORS, EAST_ANCHORS)
    # the east piece starts one unit higher: its start no longer meets the west piece's end
    piece = deck([(100, 20), (150, 20), (180, 20)], [51, 50, 0], (KEY, 80, 1, 0))
    (grid / str(STRIP) / "1_0.city.parquet").write_bytes(tile_bytes(1, piece, [-1, 0, 0]))
    result = check_tool().check_grid(grid)
    layers = {(f.layer, tuple(f.point or ())) for f in result.failures}
    assert ("segments", (100, 20)) in layers
    assert any("piece ends there" in f.problem for f in result.failures)
    assert any("piece starts there" in f.problem for f in result.failures)


def test_a_missing_neighbour_is_an_open_border(tmp_path: Path) -> None:
    """Scenario: Neighbour missing."""
    grid = write_grid(tmp_path, [-1, 0, 0], None)
    result = check_tool().check_grid(grid)
    counts = result.total
    assert result.failures == []
    assert (counts.tiles, counts.borders_checked, counts.borders_open) == (1, 0, 4)
    assert (counts.cut_ends_checked, counts.cut_ends_open) == (0, 1)
    assert (counts.anchors_compared, counts.anchors_open) == (1, 0)


def test_a_removed_neighbour_is_not_a_failure(tmp_path: Path) -> None:
    # the west tile still holds the anchor of the east tile's line, which is gone
    grid = write_grid(tmp_path, WEST_ANCHORS, None)
    result = check_tool().check_grid(grid)
    assert result.failures == []
    assert (result.total.cut_ends_open, result.total.anchors_open) == (1, 1)
    assert result.open_differences[0].tiles == ["135/0_0", "135/1_0"]


def test_displaced_deck_reports_both_positions(tmp_path: Path) -> None:
    grid = write_grid(tmp_path, WEST_ANCHORS, EAST_ANCHORS)
    moved = deck([(100, 29), (150, 20), (180, 20)], [50, 50, 0], (KEY, 80, 1, 0))
    (grid / str(STRIP) / "1_0.city.parquet").write_bytes(tile_bytes(1, moved, [-1, 0, 0]))
    result = check_tool().check_grid(grid)
    assert result.total.failing_borders == 1
    assert {
        tuple(f.point or [])
        for f in result.failures
        if f.layer == "segments" and f.key == KEY and set(f.tiles) == {"135/0_0", "135/1_0"}
    } >= {(100, 20), (100, 29)}
