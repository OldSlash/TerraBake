"""The `Values` and `Items` of a bake's figure trees in files, while the chunks are baked.

Each leaf of a tree (a layer's figures or its tile figures, at one path of keys) has a file
of its own in a folder of the bake's partial folder: `Values` are appended as little-endian
doubles, `Items` as one JSON line each, chunk after chunk. When the report is finished, one
leaf's file is read at a time. Doubles come back bit for bit, the values that were integers
or booleans as the doubles they are turned into for their summary anyway, and every JSON
line as the entry written (the entries hold text and numbers only), in the order given; so
the summaries are the ones of the values held in memory.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from citybake.figures import SUMMARY, Items, Stored, Values


@dataclass(frozen=True)
class StoredValues(Stored):
    """A `Values` leaf in a file of little-endian doubles, `count` of them so far."""

    path: Path
    count: int
    how: str = SUMMARY
    bound: float | None = None

    def joined(self, other: Stored) -> Stored:
        if not isinstance(other, StoredValues) or other.path != self.path:
            raise ValueError("stored values of different leaves")
        return StoredValues(self.path, self.count + other.count, self.how, self.bound)

    def loaded(self) -> Values:
        data = np.fromfile(self.path, dtype="<f8").astype(np.float64)
        if len(data) != self.count:
            raise ValueError(f"{self.path} holds {len(data)} values, not {self.count}")
        return Values(data, self.how, self.bound)


@dataclass(frozen=True)
class StoredItems(Stored):
    """An `Items` leaf in a file of JSON lines, `count` of them so far."""

    path: Path
    count: int

    def joined(self, other: Stored) -> Stored:
        if not isinstance(other, StoredItems) or other.path != self.path:
            raise ValueError("stored items of different leaves")
        return StoredItems(self.path, self.count + other.count)

    def loaded(self) -> Items:
        with self.path.open(encoding="utf-8") as lines:
            entries: list[dict[str, Any]] = [json.loads(line) for line in lines]
        if len(entries) != self.count:
            raise ValueError(f"{self.path} holds {len(entries)} items, not {self.count}")
        return Items(entries)


class FigureStore:
    """A folder of files for the `Values` and `Items` of figure trees, one file per leaf."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.files: dict[tuple[str, ...], Path] = {}

    def _file(self, path: tuple[str, ...], suffix: str) -> Path:
        found = self.files.get(path)
        if found is None:
            self.folder.mkdir(parents=True, exist_ok=True)
            found = self.folder / f"{len(self.files):05d}{suffix}"
            self.files[path] = found
        return found

    def put(self, tree: Any, *path: str) -> Any:
        """The tree with its `Values` and `Items` appended to their files and replaced by
        stored leaves; `path` names the tree (its layer and kind), so that every leaf has a
        file of its own."""
        if isinstance(tree, Mapping):
            items: Mapping[str, Any] = tree  # pyright: ignore[reportUnknownVariableType]
            return {key: self.put(value, *path, str(key)) for key, value in items.items()}
        if isinstance(tree, Values):
            data = np.asarray(tree.values, dtype=np.float64)
            file = self._file(path, ".f64")
            with file.open("ab") as out:
                out.write(data.astype("<f8").tobytes())
            return StoredValues(file, len(data), tree.how, tree.bound)
        if isinstance(tree, Items):
            file = self._file(path, ".jsonl")
            with file.open("a", encoding="utf-8", newline="\n") as out:
                for item in tree.items:
                    out.write(json.dumps(item, ensure_ascii=False) + "\n")
            return StoredItems(file, len(tree.items))
        return tree
