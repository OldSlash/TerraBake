"""The seams of baked terrain sets: every border two terrain tiles of a set share holds the
same heights and source keys from both sides, and every tile's points equal the set's
joined terrain grid where it is present. Runs on every point set and strip under
data/baked/ whose index has a terrain part; skipped without them, like the other tests that
need real data."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest

from citymap import read_terrain

REPO = Path(__file__).resolve().parents[1]
BAKED = REPO / "data" / "baked"


def terrain_sets(baked: Path = BAKED) -> list[Path]:
    found: list[Path] = []
    if not baked.is_dir():
        return found
    for path in [*sorted(baked.glob("*/index.json")), *sorted(baked.glob("grid/*/index.json"))]:
        index = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(index, dict) and "terrain" in index:
            found.append(path.parent)
    return found


def keys_of(terrain: Any) -> np.ndarray:
    names = np.array([""] + [s["key"] for s in terrain.header["sources"]], dtype=object)
    return names[terrain.sources]


def seam_problems(folder: Path) -> list[str]:
    """Every shared border of a terrain set where the two tiles disagree, and every tile
    whose points differ from the joined grid, by tile and point."""
    index = json.loads((folder / "index.json").read_text(encoding="utf-8"))
    part = index["terrain"]
    tiles = {(int(e["i"]), int(e["j"])): read_terrain(folder / e["file"]) for e in part["tiles"]}
    problems: list[str] = []
    for (i, j), tile in tiles.items():
        for (di, dj), mine, theirs in (
            ((1, 0), (slice(None), -1), (slice(None), 0)),
            ((0, 1), (-1, slice(None)), (0, slice(None))),
        ):
            other = tiles.get((i + di, j + dj))
            if other is None:
                continue
            differ = (tile.heights[mine] != other.heights[theirs]) | (
                keys_of(tile)[mine] != keys_of(other)[theirs]
            )
            if differ.any():
                n = int(np.flatnonzero(differ)[0])
                pair = f"tiles ({i}, {j}) and ({i + di}, {j + dj})"
                problems.append(f"{folder.name}: {pair} differ at border point {n}")
    area = (part.get("area") or {}).get("key")
    joined_path = folder.parent / f"{area}.terrain.parquet" if area else None
    if joined_path is not None and joined_path.is_file():
        joined = read_terrain(joined_path)
        if joined.header.get("system") == index.get("system"):
            i0, j0 = joined.first_point
            keys = keys_of(joined)
            for (i, j), tile in tiles.items():
                ti, tj = tile.first_point
                rows = slice(tj - j0, tj - j0 + tile.points_y)
                cols = slice(ti - i0, ti - i0 + tile.points_x)
                differ = (joined.heights[rows, cols] != tile.heights) | (
                    keys[rows, cols] != keys_of(tile)
                )
                if differ.any():
                    r, c = (int(v[0]) for v in np.nonzero(differ))
                    at = f"I = {ti + c}, J = {tj + r}"
                    problems.append(
                        f"{folder.name}: tile ({i}, {j}) differs from the joined grid at {at}"
                    )
    return problems


@pytest.mark.realdata
@pytest.mark.parametrize("folder", terrain_sets(), ids=lambda p: p.relative_to(BAKED).as_posix())
def test_baked_set_checked(folder: Path) -> None:
    """Scenario: Baked set checked."""
    assert seam_problems(folder) == []


def test_a_planted_difference_is_found(tmp_path: Path) -> None:
    golden = REPO / "testdata" / "golden"
    folder = tmp_path / "baked" / "pair"
    (folder / "tiles").mkdir(parents=True)
    west = (golden / "tile_west.terrain.parquet").read_bytes()
    (folder / "tiles" / "0_0.terrain.parquet").write_bytes(west)
    (folder / "tiles" / "1_0.terrain.parquet").write_bytes(
        (golden / "tile_east.terrain.parquet").read_bytes()
    )
    entries = [{"i": i, "j": 0, "file": f"tiles/{i}_0.terrain.parquet"} for i in (0, 1)]
    (folder / "index.json").write_text(
        json.dumps({"terrain": {"tiles": entries}}), encoding="utf-8"
    )
    assert seam_problems(folder) == []
    # the east tile replaced by the west one: their shared column now differs
    (folder / "tiles" / "1_0.terrain.parquet").write_bytes(west)
    problems = seam_problems(folder)
    assert problems and "tiles (0, 0) and (1, 0)" in problems[0]
