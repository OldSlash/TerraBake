"""What a layer module takes and gives.

A layer module declares `NAME`, `CODE` (the format's layer code), `RAW_TYPE` (the Overture
type it reads), `COLUMNS` (the raw columns it reads), `DROP_REASONS`, and
`bake(raw, projection, settings, timer) -> LayerOutput`. The pipeline iterates over the
registry in `citybake.layers`, so a new layer is a new module and one line there.

A layer gives whole features, as the tile rules of `citybake.tiles` take them: lines
simplified, rounded and cleaned whole, with their spans and heights; polygons rounded at full
detail and repaired, unsimplified and unmerged (the merge and the simplification happen in
each tile); buildings and points finished. No layer clips to an area: which tiles a feature
reaches is the tiles' business.

Besides the features, a layer gives for every raw row its outcome in the layer (`reasons`):
None for a row the layer does not take at all, "" for a row given as a whole feature, or the
reason it was dropped. Its figures come in two parts that add up over the chunks of a set:
`labels`, a label per raw row for the figures that count rows read, and `summarise`, the
figures of any subset of its features (`citybake.figures`), which the pipeline calls with the
features a chunk is the first to write.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

import numpy as np

from citybake.figures import combine, counts, finish
from citybake.geometry import FlatGeometry
from citymap import ListValues


@dataclass
class RawLayer:
    """The raw rows of one Overture type, as arrays, one entry per row.

    `values` holds the columns the layer reads. Source datasets come as `first_dataset`
    (the dataset of each row's first source entry) and as pairs (`source_rows`,
    `source_datasets`) for every source entry. `last_reader`, when the bake of a set gives
    it, is per row the last chunk in baking order that reads the row.
    """

    values: dict[str, np.ndarray]
    source_rows: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=np.int64))
    source_datasets: np.ndarray = field(default_factory=lambda: np.zeros(0, dtype=object))
    last_reader: np.ndarray | None = None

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

    def datasets_of_rows(self) -> list[tuple[str, ...]]:
        """Per row, every dataset its source entries name, sorted, each once."""
        named: list[set[str]] = [set() for _ in range(self.rows)]
        for row, dataset in zip(
            self.source_rows.tolist(), self.source_datasets.tolist(), strict=True
        ):
            if dataset is not None:
                named[int(row)].add(str(dataset))
        return [tuple(sorted(found)) for found in named]


def no_figures(_: np.ndarray) -> dict[str, Any]:
    return {}


@dataclass(frozen=True)
class Figures:
    """The figures of any subset of a layer's features (`owned`, a mask over them): a
    function defined at a module's top level and the per-feature data it reads, given as
    keywords. Both can be sent to another process, where a closure could not."""

    function: Callable[..., dict[str, Any]]
    data: dict[str, Any]

    def __call__(self, owned: np.ndarray) -> dict[str, Any]:
        return self.function(owned, **self.data)


KEPT = ""  # the outcome of a raw row given as a whole feature


@dataclass
class LayerOutput:
    """One layer's whole features in input order (`geometry.source_index` the raw row of
    each), their `kind`, columns and list columns; per raw row its outcome (`reasons`: None,
    KEPT or a drop reason) and labels; and how its figures are made. `tolerance_m` is a
    polygon layer's simplification tolerance, applied in each tile."""

    name: str
    code: int
    geometry: FlatGeometry
    kind: np.ndarray
    columns: dict[str, np.ndarray]
    reasons: np.ndarray
    drop_reasons: tuple[str, ...] = ()
    lists: dict[str, ListValues] = field(default_factory=dict)
    labels: dict[str, np.ndarray] = field(default_factory=dict)
    tallies: dict[str, np.ndarray] = field(default_factory=dict)
    summarise: Callable[[np.ndarray], dict[str, Any]] = no_figures  # `Figures` in the layers
    tolerance_m: float = 0.0
    # figures of everything the layer was given, not of features: the segment network of a
    # chunk; listed per chunk, never added up over a set
    network: dict[str, Any] = field(default_factory=dict)
    # the segment layer with the road graph: the connector ids behind each node key, for
    # the messages of the graph's checks
    node_ids: dict[int, list[str]] = field(default_factory=dict)

    @property
    def read(self) -> int:
        """The raw rows the layer takes."""
        return sum(1 for r in self.reasons.tolist() if r is not None)

    @property
    def dropped(self) -> dict[str, int]:
        """Rows dropped by reason, every declared reason listed."""
        found = Counter(r for r in self.reasons.tolist() if r is not None and r != KEPT)
        return {
            **{reason: found.get(reason, 0) for reason in self.drop_reasons},
            **{reason: n for reason, n in sorted(found.items()) if reason not in self.drop_reasons},
        }

    @property
    def figures(self) -> dict[str, Any]:
        """The figures of every feature and row of this output, finished."""
        every = np.ones(self.geometry.feature_count, dtype=bool)
        rows = label_figures(self.labels, self.tallies)
        return finish(combine(self.summarise(every), rows))


def label_figures(labels: dict[str, np.ndarray], tallies: dict[str, np.ndarray]) -> dict[str, Any]:
    """The figures of raw rows: per label figure the count of each label (None labels
    nothing), per tally the number of rows it marks."""
    out: dict[str, Any] = {
        name: counts(v for v in values.tolist() if v is not None) for name, values in labels.items()
    }
    out.update({name: int(np.count_nonzero(values)) for name, values in tallies.items()})
    return out
