"""Blocks and order.

Blocks are squares of the block edge counted from the origin of the file's coordinate
system: a feature's block has column floor(x / B) and row floor(y / B) of the centre of its
bounding box, in units. The grid starts at the block of the extent's south-west corner
(`BlockGrid.first`, the header's `block_min`); a block's index is
(row - first row) * columns + (column - first column). Each feature goes whole into its
block; a feature wider or taller than a block, and every feature of a layer the format
keeps whole (terrain points), goes into the block of the whole map (index -1). Blocks
follow the Morton curve of their column and row counted from the first block, the
whole-map block last; inside a block features follow the Morton curve of their
box centre's offset from the block's corner, ties broken by a stable key (the Overture id).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

from citybake.geometry import FlatGeometry, take_features

WHOLE_MAP = -1

_MASKS = (
    (16, 0x0000FFFF0000FFFF),
    (8, 0x00FF00FF00FF00FF),
    (4, 0x0F0F0F0F0F0F0F0F),
    (2, 0x3333333333333333),
    (1, 0x5555555555555555),
)


def _spread(values: np.ndarray) -> np.ndarray:
    v = values.astype(np.uint64) & np.uint64(0xFFFFFFFF)
    for shift, mask in _MASKS:
        v = (v | (v << np.uint64(shift))) & np.uint64(mask)
    return v


def morton(x: np.ndarray, y: np.ndarray) -> np.ndarray:
    """Interleave the bits of two non-negative 32-bit integers: x in the even bits."""
    return _spread(x) | (_spread(y) << np.uint64(1))


def box_extents(geometry: FlatGeometry) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Per feature: the centre of its bounding box (rounded down), its width and height."""
    if geometry.feature_count == 0:
        empty = np.zeros(0, dtype=np.int64)
        return empty, empty, empty, empty
    starts = geometry.vertex_offsets[geometry.part_offsets[:-1]]
    xmin = np.minimum.reduceat(geometry.x, starts)
    xmax = np.maximum.reduceat(geometry.x, starts)
    ymin = np.minimum.reduceat(geometry.y, starts)
    ymax = np.maximum.reduceat(geometry.y, starts)
    return (xmin + xmax) // 2, (ymin + ymax) // 2, xmax - xmin, ymax - ymin


@dataclass(frozen=True)
class BlockGrid:
    """The block grid over an area's extent: the block edge in units, the column and row of
    the first (south-west) block, and the number of columns and rows."""

    block_units: int
    first: tuple[int, int]
    columns: int
    rows: int

    @classmethod
    def over(cls, extent_units: tuple[int, int, int, int], block_units: int) -> BlockGrid:
        """The grid of the blocks that the extent (west, south, east, north in units from
        the origin) touches."""
        west, south, east, north = extent_units
        c0, r0 = west // block_units, south // block_units
        return cls(
            block_units,
            (c0, r0),
            east // block_units - c0 + 1,
            north // block_units - r0 + 1,
        )

    def header(self) -> dict[str, Any]:
        return {"block_min": [self.first[0], self.first[1]], "blocks_x": self.columns}


def assign_blocks(
    geometry: FlatGeometry, grid: BlockGrid, whole_map: bool = False
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Per feature: block index (-1 for the whole map), block column and row counted from
    the grid's first block, and the box centre. A centre that rounding put just past the
    extent's edge stays in the edge's block. With `whole_map` every feature goes into the
    whole-map block (a layer of `citymap.schema.WHOLE_MAP_LAYERS`)."""
    cx, cy, width, height = box_extents(geometry)
    b = grid.block_units
    c0, r0 = grid.first
    bx = np.clip(cx // b - c0, 0, grid.columns - 1)
    by = np.clip(cy // b - r0, 0, grid.rows - 1)
    whole = (width > b) | (height > b) | whole_map
    index = np.where(whole, WHOLE_MAP, by * grid.columns + bx)
    bx = np.where(whole, 0, bx)
    by = np.where(whole, 0, by)
    return index, bx, by, cx, cy


def sort_order(
    index: np.ndarray,
    bx: np.ndarray,
    by: np.ndarray,
    cx: np.ndarray,
    cy: np.ndarray,
    grid: BlockGrid,
    keys: np.ndarray,
) -> np.ndarray:
    """The file order: blocks along the Morton curve, the whole-map block last; inside a
    block the Morton curve of the box centres' offsets from the block's corner (from the
    grid's corner for the whole-map block); ties by `keys`."""
    whole, block_code, local = order_keys(index, bx, by, cx, cy, grid)
    return np.lexsort((keys, local, block_code, whole))


def order_keys(
    index: np.ndarray,
    bx: np.ndarray,
    by: np.ndarray,
    cx: np.ndarray,
    cy: np.ndarray,
    grid: BlockGrid,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per feature the keys of the file order, each the feature's own: whether it lies in
    the whole-map block, its block's Morton code, and the Morton code of its box centre's
    offset from the block's corner."""
    whole = index == WHOLE_MAP
    b = grid.block_units
    corner_x = (grid.first[0] + np.where(whole, 0, bx)) * b
    corner_y = (grid.first[1] + np.where(whole, 0, by)) * b
    local = morton(np.maximum(cx - corner_x, 0), np.maximum(cy - corner_y, 0))
    return whole, morton(bx, by), local


def block_order(
    geometry: FlatGeometry, grid: BlockGrid, keys: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """The file order of the features and each ordered feature's block index."""
    index, bx, by, cx, cy = assign_blocks(geometry, grid)
    order = sort_order(index, bx, by, cx, cy, grid, keys)
    return order, index[order]


def ordered(
    geometry: FlatGeometry, grid: BlockGrid, keys: np.ndarray
) -> tuple[FlatGeometry, np.ndarray, np.ndarray]:
    """The features in file order, their block indices, and the permutation used."""
    order, blocks = block_order(geometry, grid, keys)
    return take_features(geometry, order), blocks, order
