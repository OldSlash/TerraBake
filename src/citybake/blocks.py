"""Blocks and order.

Each feature goes whole into the block that holds the centre of its bounding box; a feature
wider or taller than a block goes into the block of the whole map (index -1). Blocks
follow the Morton curve of their column and row, the whole-map block last; inside a block
features follow the Morton curve of their box centre on the unit grid, ties broken by a
stable key (the Overture id).
"""

from __future__ import annotations

import math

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


def blocks_across(width_units: float, block_units: int) -> int:
    """Number of block columns over the map's width."""
    return max(1, math.ceil(width_units / block_units))


def assign_blocks(
    geometry: FlatGeometry, block_units: int, blocks_x: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Per feature: block index (-1 for the whole map), block column and row, box centre."""
    cx, cy, width, height = box_extents(geometry)
    bx = np.maximum(cx, 0) // block_units
    by = np.maximum(cy, 0) // block_units
    whole = (width > block_units) | (height > block_units)
    index = np.where(whole, WHOLE_MAP, by * blocks_x + bx)
    bx = np.where(whole, 0, bx)
    by = np.where(whole, 0, by)
    return index, bx, by, cx, cy


def sort_order(
    index: np.ndarray,
    bx: np.ndarray,
    by: np.ndarray,
    cx: np.ndarray,
    cy: np.ndarray,
    block_units: int,
    keys: np.ndarray,
) -> np.ndarray:
    """The file order: blocks along the Morton curve, the whole-map block last; inside a
    block the Morton curve of the box centres; ties by `keys`."""
    whole = index == WHOLE_MAP
    origin_x = np.where(whole, 0, bx * block_units)
    origin_y = np.where(whole, 0, by * block_units)
    local = morton(np.maximum(cx - origin_x, 0), np.maximum(cy - origin_y, 0))
    return np.lexsort((keys, local, morton(bx, by), whole))


def block_order(
    geometry: FlatGeometry, block_units: int, blocks_x: int, keys: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """The file order of the features and each ordered feature's block index."""
    index, bx, by, cx, cy = assign_blocks(geometry, block_units, blocks_x)
    order = sort_order(index, bx, by, cx, cy, block_units, keys)
    return order, index[order]


def ordered(
    geometry: FlatGeometry, block_units: int, blocks_x: int, keys: np.ndarray
) -> tuple[FlatGeometry, np.ndarray, np.ndarray]:
    """The features in file order, their block indices, and the permutation used."""
    order, blocks = block_order(geometry, block_units, blocks_x, keys)
    return take_features(geometry, order), blocks, order
