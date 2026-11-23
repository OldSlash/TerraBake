"""The arrays both candidates write and read back, and their split into blocks."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np


@dataclass
class LayerArrays:
    """One layer of one block as flat arrays (the reader's output shape)."""

    part_offsets: np.ndarray  # per feature, its first part; one entry more than features
    vertex_offsets: np.ndarray  # per part, its first vertex; one entry more than parts
    x: np.ndarray  # absolute units
    y: np.ndarray
    roles: np.ndarray  # per part: 0 outer, 1 hole
    attributes: dict[str, np.ndarray] = field(default_factory=dict)  # per feature, >= 0

    @property
    def feature_count(self) -> int:
        return len(self.part_offsets) - 1

    def equals(self, other: LayerArrays) -> bool:
        same = (
            np.array_equal(self.part_offsets, other.part_offsets)
            and np.array_equal(self.vertex_offsets, other.vertex_offsets)
            and np.array_equal(self.x, other.x)
            and np.array_equal(self.y, other.y)
            and np.array_equal(self.roles, other.roles)
            and sorted(self.attributes) == sorted(other.attributes)
        )
        return same and all(
            np.array_equal(self.attributes[k], other.attributes[k]) for k in self.attributes
        )


@dataclass
class Block:
    layer: int
    bx: int
    by: int
    origin_x: int  # the block's south-west corner in units
    origin_y: int
    arrays: LayerArrays
