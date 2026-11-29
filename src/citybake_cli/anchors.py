"""The ground anchors beyond the cut ends of city files, as the terrain fetch and the terrain
bake need them.

A city file's `cut_anchors` holds, per cut end off the ground of its segment layer (in file
order, the start before the end), the distance to the ground anchor beyond the cut and the
anchor's x and y less the cut point's; −1, 0, 0 where the whole line holds none. The anchor's
point is the cut point plus that offset, in units of the file's system; its grid cell is that
point divided by the terrain grid's spacing, rounded down, so that the four grid points
(I, J), (I + 1, J), (I, J + 1) and (I + 1, J + 1) surround it.
"""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from pathlib import Path

import numpy as np

from citybake_cli.errors import CliError
from citymap import CityFile, CitymapError, read_city
from citymap.schema import CUT_ANCHORS, off_ground_cut_ends

SEGMENTS = "segments"
Cell = tuple[int, int]


def anchor_points(city: CityFile) -> list[tuple[int, int]]:
    """The points of a city file's anchors in units of its system, in the order of its
    `cut_anchors`, leaving out the cut ends without an anchor beyond."""
    values = city.header.get(CUT_ANCHORS) or []
    segments = city.layers.get(SEGMENTS)
    if not values or segments is None or "cut_start" not in segments.columns:
        return []
    zs = segments.lists.get("zs")
    ends = off_ground_cut_ends(
        segments.columns["cut_start"],
        segments.columns["cut_end"],
        None if zs is None else zs.offsets,
        None if zs is None else zs.values,
    )
    out: list[tuple[int, int]] = []
    for n, (row, side) in enumerate(ends):
        distance, dx, dy = (int(v) for v in values[3 * n : 3 * n + 3])
        if distance < 0:
            continue
        first = int(segments.vertex_offsets[int(segments.part_offsets[row])])
        last = int(segments.vertex_offsets[int(segments.part_offsets[row + 1])]) - 1
        v = first if side == 0 else last
        out.append((int(segments.x[v]) + dx, int(segments.y[v]) + dy))
    return out


def cell_units(cell_m: float, unit_m: float) -> int:
    """The terrain grid's spacing in whole units of the city files."""
    units = round(cell_m / unit_m)
    if units < 1 or abs(units * unit_m - cell_m) > 1e-9 * cell_m:
        raise CliError(
            f"the terrain grid's spacing {cell_m:g} m is not a whole number of the city files' "
            f"unit {unit_m:g} m"
        )
    return units


def anchor_cells(points: Iterable[tuple[int, int]], cell: int) -> list[Cell]:
    """The grid cell (I, J) of each anchor point: its x and y over the spacing in units,
    rounded down."""
    return [(x // cell, y // cell) for x, y in points]


def cell_points(cells: Sequence[Cell]) -> tuple[np.ndarray, np.ndarray]:
    """The whole indices of the four grid points of each cell, in the order (I, J),
    (I + 1, J), (I, J + 1), (I + 1, J + 1)."""
    i = np.array([c[0] for c in cells], dtype=np.int64)
    j = np.array([c[1] for c in cells], dtype=np.int64)
    di = np.array([0, 1, 0, 1], dtype=np.int64)
    dj = np.array([0, 0, 1, 1], dtype=np.int64)
    return (i[:, None] + di[None, :]).ravel(), (j[:, None] + dj[None, :]).ravel()


def read_anchor_points(path: Path) -> list[tuple[int, int]]:
    """The anchor points of the city file at `path` (`anchor_points`)."""
    try:
        city = read_city(path.read_bytes(), layers=[SEGMENTS])
    except (OSError, CitymapError) as error:
        raise CliError(f"cannot read the anchors of {path}: {error}") from error
    return anchor_points(city)
