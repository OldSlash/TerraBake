"""Figures of a bake gathered over the chunks of a tile set and finished once.

A figure tree is a nested dict whose leaves add up over chunks: whole numbers and floats are
summed, `Values` (one value per feature) are gathered and finished into a summary over the
whole set (medians and percentiles), `Items` are gathered and sorted, `Area` holds twice an
area in square units as an exact integer, and text and booleans are settings that must be
equal in every chunk. `combine` adds two trees, `finish` turns a tree into the report's form.

A `Stored` leaf stands for `Values` or `Items` kept outside memory while chunks are added
(the command keeps them in files): `combine` joins two such leaves of the same place in the
tree, and `finish` loads one at a time and finishes it as the leaf it stands for.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

import numpy as np

SUMMARY = "summary"  # median, mean and 95th percentile
GRADES = "grades"  # largest, 95th percentile and count
ERRORS = "errors"  # count, largest and 99th percentile


@dataclass
class Values:
    """One value per feature, summarised over the set when finished (`how`)."""

    values: np.ndarray
    how: str = SUMMARY
    bound: float | None = None  # with ERRORS: the largest error allowed, listed beside them


@dataclass
class Items:
    """Entries listed one per feature, sorted when finished."""

    items: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class Area:
    """Twice an area in square coordinate units, exact; finished as km²."""

    twice_units2: int
    unit_m: float


class Stored:
    """A `Values` or `Items` leaf kept outside memory. A subclass gives `joined`, the leaf
    with a later chunk's leaf of the same place added, and `loaded`, the `Values` or `Items`
    it stands for, with every value as it was given and in the order given."""

    def joined(self, other: Stored) -> Stored:
        raise NotImplementedError

    def loaded(self) -> Values | Items:
        raise NotImplementedError


def combine(a: Any, b: Any) -> Any:
    """Two figure trees added: dicts key by key, leaves by their kind."""
    if a is None:
        return b
    if b is None:
        return a
    if isinstance(a, Mapping):
        if not isinstance(b, Mapping):
            raise ValueError("figure trees of different shapes")
        out: dict[str, Any] = {}
        left: Mapping[str, Any] = a  # pyright: ignore[reportUnknownVariableType]
        right: Mapping[str, Any] = b  # pyright: ignore[reportUnknownVariableType]
        for key in [*left, *(k for k in right if k not in left)]:
            out[key] = combine(left.get(key), right.get(key))
        return out
    if isinstance(a, Values) and isinstance(b, Values):
        return Values(np.concatenate([a.values, b.values]), a.how, a.bound)
    if isinstance(a, Items) and isinstance(b, Items):
        return Items([*a.items, *b.items])
    if isinstance(a, Stored) and isinstance(b, Stored):
        return a.joined(b)
    if isinstance(a, Area) and isinstance(b, Area):
        return Area(a.twice_units2 + b.twice_units2, a.unit_m)
    if isinstance(a, bool | str) or isinstance(b, bool | str):
        if a != b:
            raise ValueError(f"a setting differs between chunks: {a!r} and {b!r}")
        return a
    return a + b


def summary(values: np.ndarray) -> dict[str, float]:
    """Median, mean (3 decimals) and 95th percentile of per-feature counts."""
    if len(values) == 0:
        return {"median": 0.0, "mean": 0.0, "p95": 0.0}
    data = np.asarray(values, dtype=np.float64)
    return {
        "median": float(np.median(data)),
        "mean": round(float(data.mean()), 3),
        "p95": float(np.percentile(data, 95)),
    }


def _finish_values(leaf: Values) -> Any:
    data = np.asarray(leaf.values, dtype=np.float64)
    if leaf.how == SUMMARY:
        return summary(data)
    if leaf.how == GRADES:
        return {
            "max": round(float(data.max()), 4) if len(data) else 0.0,
            "p95": round(float(np.percentile(data, 95)), 4) if len(data) else 0.0,
            "edges": len(data),
        }
    if leaf.how == ERRORS:
        out: dict[str, Any] = {
            "checked": len(data),
            "max": round(float(data.max()), 4) if len(data) else 0.0,
            "p99": round(float(np.percentile(data, 99)), 4) if len(data) else 0.0,
        }
        if leaf.bound is not None:
            out["bound"] = leaf.bound
        return out
    raise ValueError(f"no summary named {leaf.how!r}")


def finish(tree: Any) -> Any:
    """A figure tree in the report's form."""
    if isinstance(tree, Mapping):
        items: Mapping[str, Any] = tree  # pyright: ignore[reportUnknownVariableType]
        return {key: finish(value) for key, value in items.items()}
    if isinstance(tree, Stored):
        return finish(tree.loaded())
    if isinstance(tree, Values):
        return _finish_values(tree)
    if isinstance(tree, Items):
        return sorted(tree.items, key=lambda item: (str(item.get("id", "")), repr(item)))
    if isinstance(tree, Area):
        return round(tree.twice_units2 * tree.unit_m * tree.unit_m / 2.0 / 1e6, 4)
    if isinstance(tree, float):
        return round(tree, 4)
    if isinstance(tree, np.integer):
        return int(tree)  # pyright: ignore[reportUnknownArgumentType]
    return tree


def counts(labels: Any) -> dict[str, int]:
    """How often each label occurs, sorted by label."""
    found: dict[str, int] = {}
    for label in labels:
        found[str(label)] = found.get(str(label), 0) + 1
    return dict(sorted(found.items()))
