"""What a layer module takes and gives.

A layer module declares `NAME`, `CODE` (the format's layer code), `RAW_TYPE` (the Overture
type it reads), `COLUMNS` (the raw columns it reads), `DROP_REASONS`, and
`bake(raw, projection, settings, timer) -> LayerOutput`. The pipeline iterates over the
registry in `citybake.layers`, so a new layer is a new module and one line there.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.geometry import FlatGeometry
from citymap import ListValues


@dataclass
class RawLayer:
    """The raw rows of one Overture type, as arrays, one entry per row.

    `values` holds the columns the layer reads. Source datasets come as `first_dataset`
    (the dataset of each row's first source entry) and as pairs (`source_rows`,
    `source_datasets`) for every source entry.
    """

    values: dict[str, np.ndarray]
    source_rows: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    source_datasets: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=object))

    @property
    def rows(self) -> int:
        return len(self.values["id"])

    def column(self, name: str) -> np.ndarray:
        return self.values[name]

    def number(self, name: str) -> np.ndarray:
        """A numeric column as float64 with NaN for missing values."""
        return (
            np.array(
                [np.nan if v is None else float(v) for v in self.values[name]], dtype=np.float64
            )
            if self.values[name].dtype == object
            else self.values[name].astype(np.float64)
        )

    def flag(self, name: str) -> np.ndarray:
        """A boolean column with missing values as False."""
        values = self.values[name]
        if values.dtype == object:
            return np.array([bool(v) for v in values], dtype=bool)
        return np.nan_to_num(values.astype(np.float64), nan=0.0).astype(bool)

    def text(self, name: str) -> np.ndarray:
        return self.values[name].astype(object)

    def first_dataset(self) -> np.ndarray:
        first = np.full(self.rows, None, dtype=object)
        if len(self.source_rows):
            # the first entry of each row is the first time the row appears
            rows, index = np.unique(self.source_rows, return_index=True)
            first[rows] = self.source_datasets[index]
        return first


@dataclass
class LayerOutput:
    """One baked layer before blocks and order: geometry in input order, its per-feature
    `kind` and columns, and its accounting."""

    name: str
    code: int
    geometry: FlatGeometry
    kind: np.ndarray
    columns: dict[str, np.ndarray]
    read: int
    dropped: dict[str, int]
    figures: dict[str, Any]
    lists: dict[str, ListValues] = field(default_factory=dict)
    # input features that went into the written features, when that is not one each (a
    # merge); the accounting checks accounted + dropped == read
    accounted: int | None = None
    # input rows whose sources are credited, when more than the features' own rows
    source_rows: np.ndarray | None = None
