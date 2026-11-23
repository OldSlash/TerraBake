"""Blocks and order: each feature goes whole into the block that holds the centre of its
bounding box; inside a block, features follow the Morton curve of that centre, ties broken
by a stable key (the Overture id)."""

from __future__ import annotations

import numpy as np

from citybake.geometry import FlatGeometry, take_features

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


def box_centres(geometry: FlatGeometry) -> tuple[np.ndarray, np.ndarray]:
    """Centre of each feature's bounding box, in whole units (rounded down)."""
    starts = geometry.vertex_offsets[geometry.part_offsets[:-1]]
    if geometry.feature_count == 0:
        empty = np.zeros(0, dtype=np.int64)
        return empty, empty
    xmin = np.minimum.reduceat(geometry.x, starts)
    xmax = np.maximum.reduceat(geometry.x, starts)
    ymin = np.minimum.reduceat(geometry.y, starts)
    ymax = np.maximum.reduceat(geometry.y, starts)
    return (xmin + xmax) // 2, (ymin + ymax) // 2


def assign_blocks(
    geometry: FlatGeometry, block_units: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Block column and row of each feature, and its centre. `block_units` 0 means one block
    for the whole map."""
    cx, cy = box_centres(geometry)
    if block_units <= 0:
        zero = np.zeros(len(cx), dtype=np.int64)
        return zero, zero, cx, cy
    return np.maximum(cx, 0) // block_units, np.maximum(cy, 0) // block_units, cx, cy


def block_order(
    geometry: FlatGeometry, block_units: int, keys: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The file order of the features: blocks along the Morton curve of their position,
    inside a block the Morton curve of the box centres, ties by `keys`. Returns the
    permutation and each ordered feature's block column and row."""
    bx, by, cx, cy = assign_blocks(geometry, block_units)
    origin_x = bx * block_units
    origin_y = by * block_units
    local = morton(np.maximum(cx - origin_x, 0), np.maximum(cy - origin_y, 0))
    order = np.lexsort((keys, local, morton(bx, by)))
    return order, bx[order], by[order]


def ordered(
    geometry: FlatGeometry, block_units: int, keys: np.ndarray
) -> tuple[FlatGeometry, np.ndarray, np.ndarray]:
    order, bx, by = block_order(geometry, block_units, keys)
    return take_features(geometry, order), bx, by
