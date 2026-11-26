"""A joiner for the tests: the pieces of cut lines, gathered from tile layers, joined back into
their features by key, distance and cut codes. A piece starting with code 0 begins a part; one
starting with code 1 or 2 goes on from the piece before it, whose last vertex it shares; a shared
point of code 1 was added by the cut and is removed, one of code 2 is a vertex of the line and
is kept once. The spans the cut split are merged again (which also takes in the spans of one
vertex at code-2 cuts), and heights follow the vertices."""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass

import numpy as np

from citybake.tiles.cut import CUT_ADDED, CUT_NONE, merge_spans
from citymap import LayerArrays
from tile_fixture import Point, Row, rows_of


@dataclass
class Joined:
    """One line rebuilt from its pieces: its parts, its spans (merged, of one or more edges)
    and the height of every vertex (all 0 when no piece stored any), and its kind and the
    columns its pieces share."""

    parts: list[list[Point]]
    spans: list[tuple[int, int, int, int]]
    zs: list[int]
    kind: int
    columns: dict[str, int | None]


def _heights(row: Row, count: int) -> list[int]:
    return list(row.zs) if row.zs else [0] * count


def _chain(pieces: list[Row]) -> list[Row]:
    """The pieces in line order: by distance, a tie decided by the piece that goes on from
    the one before (code and point), else by one that begins a part."""
    remaining = sorted(pieces, key=lambda r: int(r.columns["piece_start_dm"] or 0))
    chain: list[Row] = []
    while remaining:
        least = remaining[0].columns["piece_start_dm"]
        candidates = [r for r in remaining if r.columns["piece_start_dm"] == least]
        previous = chain[-1] if chain else None
        if previous is not None and previous.columns["cut_end"] != CUT_NONE:
            end = previous.parts[0][-1]
            fitting = [
                r
                for r in candidates
                if r.columns["cut_start"] == previous.columns["cut_end"] and r.parts[0][0] == end
            ]
        else:
            fitting = [r for r in candidates if r.columns["cut_start"] == CUT_NONE]
        chosen = fitting[0] if fitting else candidates[0]
        chain.append(chosen)
        remaining.remove(chosen)
    return chain


def join_rows(pieces: list[Row]) -> Joined:
    """The pieces of one cut line joined back."""
    chain = _chain(pieces)
    points: list[Point] = []
    heights: list[int] = []
    added: list[bool] = []
    part_sizes: list[int] = []
    spans: list[tuple[int, int, int, int]] = []
    for row in chain:
        (part,) = row.parts
        z = _heights(row, len(part))
        if row.columns["cut_start"] == CUT_NONE:
            offset = len(points)
            part_sizes.append(len(part))
            points += part
            heights += z
            added += [False] * len(part)
        else:
            assert points and points[-1] == part[0], "a piece does not start where the last ended"
            assert heights[-1] == z[0], "two pieces give the shared point two heights"
            offset = len(points) - 1
            added[-1] = row.columns["cut_start"] == CUT_ADDED
            part_sizes[-1] += len(part) - 1
            points += part[1:]
            heights += z[1:]
            added += [False] * (len(part) - 1)
        spans += [(k, v, a + offset, b + offset) for k, v, a, b in row.spans]
    merged = merge_spans(np.array(spans, dtype=np.int64).reshape(-1, 4))
    merged = merged[merged[:, 2] < merged[:, 3]]
    keep = ~np.array(added, dtype=bool)
    new_index = np.cumsum(keep) - 1
    assert keep[merged[:, 2]].all() and keep[merged[:, 3]].all(), "a span ends at an added point"
    out_spans = [
        (int(k), int(v), int(new_index[a]), int(new_index[b])) for k, v, a, b in merged.tolist()
    ]
    parts: list[list[Point]] = []
    start = 0
    for size in part_sizes:
        window = keep[start : start + size].tolist()
        part = [p for p, k in zip(points[start : start + size], window, strict=True) if k]
        parts.append(part)
        start += size
    columns = {
        name: value
        for name, value in chain[0].columns.items()
        if name not in ("line_key", "piece_start_dm", "cut_start", "cut_end")
    }
    return Joined(
        parts=parts,
        spans=sorted(out_spans),
        zs=[h for h, k in zip(heights, keep.tolist(), strict=True) if k],
        kind=chain[0].kind,
        columns=columns,
    )


def join_layers(layers: Iterable[LayerArrays]) -> tuple[dict[int, Joined], list[Row]]:
    """Every cut line of the given tile layers (one layer code) joined back, by key; and the
    rows of the lines that were not cut."""
    by_key: dict[int, list[Row]] = defaultdict(list)
    uncut: list[Row] = []
    for layer in layers:
        for row in rows_of(layer):
            key = row.columns["line_key"]
            if key is None:
                uncut.append(row)
            else:
                by_key[key].append(row)
    return {key: join_rows(rows) for key, rows in by_key.items()}, uncut
