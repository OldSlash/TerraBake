"""Small layers in units for the tile tests: lines, polygons and points built from Python
lists, and the rows of a tile layer read back as Python values."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np

from citybake.geometry import offsets_from_counts
from citymap import LayerArrays, ListValues

Point = tuple[int, int]


def _offsets(counts: Sequence[int]) -> np.ndarray:
    return offsets_from_counts(np.array(counts, dtype=np.int64))


def _lists(values: Sequence[Sequence[int]]) -> ListValues:
    flat = [v for row in values for v in row]
    return ListValues(_offsets([len(row) for row in values]), np.array(flat, dtype=np.int64))


def layer_of(
    code: int,
    features: Sequence[Sequence[Sequence[Point]]],
    kinds: Sequence[int] | None = None,
    roles: Sequence[Sequence[int]] | None = None,
    columns: Mapping[str, Sequence[int] | np.ndarray] | None = None,
    spans: Sequence[Sequence[tuple[int, int, int, int]]] | None = None,
    zs: Sequence[Sequence[int]] | None = None,
) -> LayerArrays:
    """A layer of features, each a list of parts, each part a list of (x, y) in units. For
    polygons the first part of each polygon is its outer ring (`roles` gives 0 outer, 1 hole
    per part; outer by default)."""
    xs = [p[0] for feature in features for part in feature for p in part]
    ys = [p[1] for feature in features for part in feature for p in part]
    part_counts = [len(feature) for feature in features]
    vertex_counts = [len(part) for feature in features for part in feature]
    role_values = (
        [r for feature_roles in roles for r in feature_roles]
        if roles is not None
        else [0] * len(vertex_counts)
    )
    lists: dict[str, ListValues] = {}
    if spans is not None:
        lists["spans"] = _lists([[v for span in row for v in span] for row in spans])
    if zs is not None:
        lists["zs"] = _lists(zs)
    n = len(features)
    return LayerArrays(
        code=code,
        block=np.zeros(n, dtype=np.int64),
        kind=np.array(kinds if kinds is not None else [0] * n, dtype=np.int64),
        part_offsets=_offsets(part_counts),
        vertex_offsets=_offsets(vertex_counts),
        x=np.array(xs, dtype=np.int64),
        y=np.array(ys, dtype=np.int64),
        roles=np.array(role_values, dtype=np.uint8),
        columns={k: np.asarray(v) for k, v in (columns or {}).items()},
        lists=lists,
    )


@dataclass
class Row:
    """One row of a layer as Python values."""

    kind: int
    parts: list[list[Point]]
    roles: list[int]
    columns: dict[str, int | None] = field(default_factory=dict)
    spans: list[tuple[int, int, int, int]] = field(default_factory=list)
    zs: list[int] = field(default_factory=list)
    # the road graph's lists of a segment row (`node_vertex` and `node`), when the layer has
    # them
    nodes: dict[str, list[int]] = field(default_factory=dict)


def rows_of(layer: LayerArrays) -> list[Row]:
    """Every row of a layer, its nulls as None."""
    out: list[Row] = []
    for f in range(layer.feature_count):
        parts: list[list[Point]] = []
        roles: list[int] = []
        for p in range(int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])):
            a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
            parts.append(list(zip(layer.x[a:b].tolist(), layer.y[a:b].tolist(), strict=True)))
            roles.append(int(layer.roles[p]))
        columns: dict[str, int | None] = {}
        for name, values in layer.columns.items():
            null = name in layer.nulls and bool(layer.nulls[name][f])
            columns[name] = None if null else int(values[f])
        spans = layer.lists["spans"].of(f).tolist() if "spans" in layer.lists else []
        out.append(
            Row(
                kind=int(layer.kind[f]),
                parts=parts,
                roles=roles,
                columns=columns,
                spans=[tuple(spans[k : k + 4]) for k in range(0, len(spans), 4)],  # pyright: ignore[reportArgumentType]
                zs=layer.lists["zs"].of(f).tolist() if "zs" in layer.lists else [],
                nodes={
                    name: layer.lists[name].of(f).tolist()
                    for name in ("node_vertex", "node")
                    if name in layer.lists
                },
            )
        )
    return out
