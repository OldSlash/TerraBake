"""The arrays a city file holds, as the writer takes them and the reader returns them."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass
class LayerArrays:
    """One layer as flat arrays. Each offset array has one entry more than its items.

    `x` and `y` are absolute, in units from the map's south-west corner. `columns` holds the
    columns the layer adds, one value per feature.
    """

    code: int
    block: np.ndarray  # per feature: block index, or -1 for the whole-map block
    kind: np.ndarray  # per feature: code from the layer's table, 0 unknown
    part_offsets: np.ndarray  # per feature: its first part
    vertex_offsets: np.ndarray  # per part: its first vertex
    x: np.ndarray
    y: np.ndarray
    roles: np.ndarray  # per part: 0 outer, 1 hole
    columns: dict[str, np.ndarray] = field(default_factory=dict)

    @property
    def feature_count(self) -> int:
        return len(self.part_offsets) - 1

    @property
    def part_count(self) -> int:
        return len(self.vertex_offsets) - 1


@dataclass(frozen=True)
class RowGroupInfo:
    """One row group as the header lists it: one layer of one block."""

    layer: int
    block: int
    rows: int
    start: int
    length: int
    crc32: int
    first_feature: int  # index of its first feature within its layer


@dataclass
class CityFile:
    """A city file as read: the header, and each layer in order of its code."""

    header: dict[str, Any]
    layers: dict[str, LayerArrays]
    row_groups: list[RowGroupInfo]
