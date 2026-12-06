"""The arrays a city file holds, as the writer takes them and the reader returns them."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np


@dataclass
class ListValues:
    """A list column as flat arrays: per feature an offset into `values`, with one entry
    more than the features."""

    offsets: np.ndarray
    values: np.ndarray

    def of(self, feature: int) -> np.ndarray:
        return self.values[int(self.offsets[feature]) : int(self.offsets[feature + 1])]

    def take(self, order: np.ndarray) -> ListValues:
        """The lists of the features at `order`, in that order."""
        order = np.asarray(order, dtype=np.int64)
        counts = np.diff(self.offsets)[order]
        offsets = np.concatenate([[0], np.cumsum(counts, dtype=np.int64)]).astype(np.int64)
        total = int(offsets[-1])
        if total == 0:
            return ListValues(offsets, self.values[:0])
        step = np.arange(total, dtype=np.int64) - np.repeat(offsets[:-1], counts)
        return ListValues(offsets, self.values[np.repeat(self.offsets[:-1][order], counts) + step])


@dataclass
class LayerArrays:
    """One layer as flat arrays. Each offset array has one entry more than its items.

    `x` and `y` are absolute, in units from the origin of the file's coordinate system.
    `columns` holds the columns the layer adds, one value per feature; `lists` its list
    columns. `nulls` holds, for a column that may be null (`line_key` and `piece_start_dm`
    of the line piece columns), a boolean mask per feature, True where the value is null;
    the value in `columns` under a null is 0. A column missing from `nulls` has no nulls.
    `line_key` is an np.uint64 array and never passes through floating point.
    """

    code: int
    block: np.ndarray  # per feature: block index, or -1 for the whole-map block
    kind: np.ndarray  # per feature: code from the layer's table, 0 unknown
    part_offsets: np.ndarray  # per feature: its first part
    vertex_offsets: np.ndarray  # per part: its first vertex
    x: np.ndarray
    y: np.ndarray
    roles: np.ndarray  # per part: 0 outer, 1 hole; infrastructure also 2 line, 3 point
    columns: dict[str, np.ndarray] = field(default_factory=dict)
    lists: dict[str, ListValues] = field(default_factory=dict)
    nulls: dict[str, np.ndarray] = field(default_factory=dict)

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
