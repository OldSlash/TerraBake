"""Ground anchors of cut road and rail lines, and the anchor beyond every cut end off the
ground: the tile header's `cut_anchors` and `anchorless_rows`.

A ground anchor of a part of a line is a vertex at height 0, a tunnel mouth (a vertex between
an edge inside a tunnel span and one outside it), or the part's first or last vertex when the
edge at it lies outside a tunnel; a part with none of these is anchored at its first and last
vertex. The line of a cut piece is the line the tiles hold: its pieces of one key joined at
their cut points, a point the cut added between two pieces not being a vertex of it, and a cut
end off the ground at the edge of those tiles no end anchor.

A walk along such a line only ever passes through pieces with a cut end off the ground: it
stops at the first anchor, every vertex at height 0 is one, and a cut point off the ground is
off the ground in both pieces that share it (a point the cut adds takes height 0 only when its
edge lies on the ground). So each tile's segment layer gives, per row with a cut end off the
ground, a `Piece`: its key, its ends, its length and its first and last own anchor. `resolve`
joins the pieces it is given at their cut points and gives every cut end off the ground the
nearest anchor at or beyond its cut: the distance in centimetres along the stored vertices,
halves away from zero, and the anchor's x and y less the cut point's; (−1, 0, 0) when the line
leaves the pieces given before an anchor; and for a line without any anchor its end in that
direction, the rows of it with an end of their own then listed. Distances are sums of edge
lengths (`citybake.ieeemath.norm` of whole differences, times the unit) taken in the order of
the walk, so that any set of pieces holding the same line gives the same integers.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field

import numpy as np

from citybake import ieeemath
from citybake.tiles.grid import TileGrid
from citymap import LayerArrays
from citymap.schema import NO_ANCHOR, SPAN_FIELDS

TUNNEL_SPAN = 2  # the span kind of a tunnel (`citymap.schema.SPAN_KINDS`)
CUT_NONE = 0

TileId = tuple[int | None, int, int]  # (strip in grid mode or None, i, j)
EndId = tuple[TileId, int, int]  # (tile, row, 0 for the start or 1 for the end)


def centimetres(metres: float) -> int:
    """Metres to whole centimetres, halves away from zero."""
    scaled = metres * 100.0
    return int(math.copysign(math.floor(abs(scaled) + 0.5), scaled))


def tunnel_edges(spans: Sequence[int] | np.ndarray, count: int) -> np.ndarray:
    """Whether each edge of a row of `count` vertices lies in one of its tunnel spans (the
    row's `spans` list, four integers a span, its vertices numbered from the row's first)."""
    edges = np.zeros(max(count - 1, 0), dtype=bool)
    for kind, _, a, b in np.asarray(spans, dtype=np.int64).reshape(-1, SPAN_FIELDS).tolist():
        if kind != TUNNEL_SPAN:
            continue
        lo, hi = max(a, 0), min(b, count - 1)
        if lo < hi:
            edges[lo:hi] = True
    return edges


def rule_anchors(
    z: Sequence[int] | np.ndarray,
    tunnel: Sequence[bool] | np.ndarray,
    open_start: bool = False,
    open_end: bool = False,
) -> np.ndarray:
    """The vertices of one part that the anchor rule names, without the rule for a part that
    has none: at height 0, a tunnel mouth, or an end whose edge lies outside a tunnel and that
    is not open (a cut end off the ground, `open_start`, `open_end`)."""
    heights = np.asarray(z, dtype=np.int64)
    n = len(heights)
    inside = np.asarray(tunnel, dtype=bool)
    before = np.zeros(n, dtype=bool)
    after = np.zeros(n, dtype=bool)
    before[1:] = inside
    after[:-1] = inside
    inner = np.zeros(n, dtype=bool)
    inner[1:-1] = True
    mouth = inner & (before != after)
    end = ~inner & ~before & ~after
    if n and open_start:
        end[0] = False
    if n and open_end:
        end[-1] = False
    return np.flatnonzero((heights == 0) | mouth | end).astype(np.int64)


def ground_anchors(
    z: Sequence[int] | np.ndarray, tunnel: Sequence[bool] | np.ndarray
) -> np.ndarray:
    """The ground anchors of one whole part of a road or rail line, as indices of its
    vertices: those `rule_anchors` names, or its first and last vertex when it names none."""
    found = rule_anchors(z, tunnel)
    if len(found):
        return found
    n = len(z)
    return np.array([0, n - 1] if n > 1 else [0], dtype=np.int64)


@dataclass(frozen=True)
class Piece:
    """A row of a tile's segment layer with a cut end off the ground. Its ends are (x, y,
    height, cut code) with whether the edge at that end lies in a tunnel; `first` and `last`
    are its first and last own anchor (the rule's, its cut ends off the ground not ends) as
    (metres from its start, or from its end for `last`, x, y), None without one; `length_m`
    its length along its stored vertices. `start_dm` is its distance along its line, which
    tells two pieces starting at one point apart."""

    tile: TileId
    row: int
    key: int
    start_dm: int
    start: tuple[int, int, int, int]
    end: tuple[int, int, int, int]
    start_tunnel: bool
    end_tunnel: bool
    length_m: float
    first: tuple[float, int, int] | None
    last: tuple[float, int, int] | None

    @property
    def needs_start(self) -> bool:
        return self.start[3] != CUT_NONE and self.start[2] != 0

    @property
    def needs_end(self) -> bool:
        return self.end[3] != CUT_NONE and self.end[2] != 0

    @property
    def own_start(self) -> bool:
        return self.start[3] == CUT_NONE

    @property
    def own_end(self) -> bool:
        return self.end[3] == CUT_NONE


def _lengths_m(xs: np.ndarray, ys: np.ndarray, unit_m: float) -> np.ndarray:
    """The running length in metres at every vertex of a row, edge after edge."""
    if len(xs) < 2:
        return np.zeros(len(xs), dtype=np.float64)
    steps = ieeemath.norm(np.diff(xs).astype(np.float64), np.diff(ys).astype(np.float64))
    out = np.zeros(len(xs), dtype=np.float64)
    total = 0.0
    for n, step in enumerate(np.asarray(steps, dtype=np.float64).tolist(), start=1):
        total += step * unit_m
        out[n] = total
    return out


def pieces_of(layer: LayerArrays, tile: TileId, unit_m: float) -> list[Piece]:
    """The pieces of a tile's segment layer that have a cut end off the ground, in file
    order."""
    if layer.feature_count == 0 or "cut_start" not in layer.columns:
        return []
    starts = np.asarray(layer.columns["cut_start"], dtype=np.int64)
    ends = np.asarray(layer.columns["cut_end"], dtype=np.int64)
    zs = layer.lists.get("zs")
    spans = layer.lists.get("spans")
    keys = np.asarray(layer.columns["line_key"], dtype=np.uint64)
    distances = np.asarray(layer.columns["piece_start_dm"], dtype=np.int64)
    out: list[Piece] = []
    for row in range(layer.feature_count):
        if not starts[row] and not ends[row]:
            continue
        z = np.zeros(0, dtype=np.int64) if zs is None else np.asarray(zs.of(row), dtype=np.int64)
        if not len(z) or (not (starts[row] and z[0]) and not (ends[row] and z[-1])):
            continue
        a = int(layer.vertex_offsets[int(layer.part_offsets[row])])
        b = int(layer.vertex_offsets[int(layer.part_offsets[row]) + 1])
        xs = layer.x[a:b].astype(np.int64)
        ys = layer.y[a:b].astype(np.int64)
        tunnel = tunnel_edges([] if spans is None else spans.of(row), b - a)
        need_start = bool(starts[row]) and bool(z[0])
        need_end = bool(ends[row]) and bool(z[-1])
        anchors = rule_anchors(z, tunnel, need_start, need_end)
        along = _lengths_m(xs, ys, unit_m)
        length = float(along[-1])
        first = last = None
        if len(anchors):
            f, g = int(anchors[0]), int(anchors[-1])
            first = (float(along[f]), int(xs[f]), int(ys[f]))
            last = (length - float(along[g]), int(xs[g]), int(ys[g]))
        out.append(
            Piece(
                tile=tile,
                row=row,
                key=int(keys[row]),
                start_dm=int(distances[row]),
                start=(int(xs[0]), int(ys[0]), int(z[0]), int(starts[row])),
                end=(int(xs[-1]), int(ys[-1]), int(z[-1]), int(ends[row])),
                start_tunnel=bool(tunnel[0]) if len(tunnel) else False,
                end_tunnel=bool(tunnel[-1]) if len(tunnel) else False,
                length_m=length,
                first=first,
                last=last,
            )
        )
    return out


@dataclass
class SeamResult:
    """Per cut end off the ground its three integers, and per tile the rows of lines without
    a ground anchor that have an end of their own."""

    anchors: dict[EndId, tuple[int, int, int]] = field(default_factory=dict)
    listed: dict[TileId, set[int]] = field(default_factory=dict)
    touched: set[tuple[TileId, int]] = field(default_factory=set)  # (tile, row) resolved


def _chains(pieces: Sequence[Piece]) -> list[list[Piece]]:
    """The pieces joined at their cut points off the ground into the lines they hold, each in
    the order of its line: a piece's end goes on in the piece of the same key and strip that
    starts at the same point, height and cut code, the nearest in distance at or after its
    own when two do."""
    starting: dict[tuple[int | None, int, int, int, int, int], list[Piece]] = {}
    for p in pieces:
        if p.needs_start:
            x, y, z, code = p.start
            starting.setdefault((p.tile[0], p.key, x, y, z, code), []).append(p)
    for group in starting.values():
        group.sort(key=lambda p: (p.start_dm, p.tile, p.row))
    after: dict[int, Piece] = {}
    claimed: set[int] = set()
    for p in sorted(pieces, key=lambda p: (p.key, p.start_dm, p.tile, p.row)):
        if not p.needs_end:
            continue
        x, y, z, code = p.end
        group = starting.get((p.tile[0], p.key, x, y, z, code), [])
        free = [q for q in group if id(q) not in claimed and q is not p]
        if not free:
            continue
        later = [q for q in free if q.start_dm >= p.start_dm]
        q = later[0] if later else free[0]
        after[id(p)] = q
        claimed.add(id(q))
    chains: list[list[Piece]] = []
    seen: set[int] = set()
    ordered = sorted(pieces, key=lambda p: (p.tile, p.row))
    for p in ordered:
        if id(p) in claimed or id(p) in seen:
            continue
        chain: list[Piece] = []
        q: Piece | None = p
        while q is not None and id(q) not in seen:
            seen.add(id(q))
            chain.append(q)
            q = after.get(id(q))
        chains.append(chain)
    for p in ordered:  # rings of pieces cut at every end
        if id(p) in seen:
            continue
        chain = []
        q = p
        while q is not None and id(q) not in seen:
            seen.add(id(q))
            chain.append(q)
            q = after.get(id(q))
        chains.append(chain)
    return chains


def _forward(chain: Sequence[Piece], k: int) -> tuple[float, int, int] | None:
    """The nearest anchor beyond the end of piece k of a chain: (metres, x, y), or None."""
    total = 0.0
    for m in range(k, len(chain) - 1):
        here, there = chain[m], chain[m + 1]
        if here.end_tunnel != there.start_tunnel:  # a tunnel mouth at the cut point
            return total, here.end[0], here.end[1]
        if there.first is not None:
            return total + there.first[0], there.first[1], there.first[2]
        total += there.length_m
    return None


def _backward(chain: Sequence[Piece], k: int) -> tuple[float, int, int] | None:
    """The nearest anchor beyond the start of piece k of a chain: (metres, x, y), or None."""
    total = 0.0
    for m in range(k, 0, -1):
        here, there = chain[m], chain[m - 1]
        if here.start_tunnel != there.end_tunnel:
            return total, here.start[0], here.start[1]
        if there.last is not None:
            return total + there.last[0], there.last[1], there.last[2]
        total += there.length_m
    return None


def _anchorless(chain: Sequence[Piece]) -> bool:
    """Whether the line a chain holds has no anchor of the rule anywhere."""
    if any(p.first is not None for p in chain):
        return False
    return all(a.end_tunnel == b.start_tunnel for a, b in zip(chain, chain[1:], strict=False))


def _to_end(chain: Sequence[Piece], k: int) -> tuple[float, int, int]:
    """The line's last vertex seen from the end of piece k: (metres, x, y)."""
    total = 0.0
    for m in range(k + 1, len(chain)):
        total += chain[m].length_m
    last = chain[-1]
    return total, last.end[0], last.end[1]


def _to_start(chain: Sequence[Piece], k: int) -> tuple[float, int, int]:
    """The line's first vertex seen from the start of piece k: (metres, x, y)."""
    total = 0.0
    for m in range(k - 1, -1, -1):
        total += chain[m].length_m
    first = chain[0]
    return total, first.start[0], first.start[1]


def resolve(pieces: Iterable[Piece], only: set[TileId] | None = None) -> SeamResult:
    """The anchor of every cut end off the ground of the given pieces, on the lines they hold
    joined at their cut points, and the rows of lines without a ground anchor; with `only`,
    of the lines that hold a piece of one of those tiles (the pieces of the others are given
    for those lines' sake)."""
    result = SeamResult()
    for chain in _chains(list(pieces)):
        if only is not None and not any(p.tile in only for p in chain):
            continue
        none_at_all = _anchorless(chain)
        for k, p in enumerate(chain):
            result.touched.add((p.tile, p.row))
            if none_at_all and (p.own_start or p.own_end):
                result.listed.setdefault(p.tile, set()).add(p.row)
            for side, needed in ((0, p.needs_start), (1, p.needs_end)):
                if not needed:
                    continue
                cx, cy = (p.start if side == 0 else p.end)[:2]
                found = _backward(chain, k) if side == 0 else _forward(chain, k)
                if found is None and none_at_all:
                    found = _to_start(chain, k) if side == 0 else _to_end(chain, k)
                if found is None:
                    result.anchors[(p.tile, p.row, side)] = NO_ANCHOR
                else:
                    metres, ax, ay = found
                    result.anchors[(p.tile, p.row, side)] = (centimetres(metres), ax - cx, ay - cy)
    return result


def open_ends(pieces: Iterable[Piece], only: set[TileId]) -> list[tuple[Piece, int]]:
    """The ends off the ground at which the lines through the given pieces that hold a piece
    of one of the tiles `only` leave those pieces: (piece, 0 for its start or 1 for its
    end)."""
    out: list[tuple[Piece, int]] = []
    for chain in _chains(list(pieces)):
        if not any(p.tile in only for p in chain):
            continue
        if chain[0].needs_start:
            out.append((chain[0], 0))
        if chain[-1].needs_end:
            out.append((chain[-1], 1))
    return out


def tiles_across(grid: TileGrid, piece: Piece, side: int) -> list[TileId]:
    """The tiles beyond a piece's cut end: across the border its cut point lies on, and at a
    corner across both borders and diagonally."""
    strip, i, j = piece.tile
    x, y = (piece.start if side == 0 else piece.end)[:2]
    x0, y0 = grid.corner(i, j)
    di = [-1] if x == x0 else [1] if x == x0 + grid.edge else []
    dj = [-1] if y == y0 else [1] if y == y0 + grid.edge else []
    out = [(strip, i + a, j) for a in di] + [(strip, i, j + b) for b in dj]
    out += [(strip, i + a, j + b) for a in di for b in dj]
    return out


def merged_fields(
    pieces: Sequence[Piece],
    result: SeamResult,
    tile: TileId,
    held: tuple[Sequence[int], Sequence[int]],
) -> tuple[list[int], list[int]]:
    """The fields of a tile of which only some lines were resolved: their cut ends and rows
    from `result`, every other cut end and listed row as the tile holds it (`held`)."""
    held_anchors, held_rows = held
    anchors: list[int] = []
    n = 0
    for p in sorted(pieces, key=lambda p: p.row):
        for side, needed in ((0, p.needs_start), (1, p.needs_end)):
            if not needed:
                continue
            if (p.tile, p.row) in result.touched:
                anchors += list(result.anchors[(tile, p.row, side)])
            else:
                anchors += [int(v) for v in held_anchors[3 * n : 3 * n + 3]]
            n += 1
    resolved = {row for t, row in result.touched if t == tile}
    rows = {int(r) for r in held_rows if int(r) not in resolved}
    rows |= result.listed.get(tile, set())
    return anchors, sorted(rows)


def tile_fields(
    pieces: Sequence[Piece], result: SeamResult, tile: TileId
) -> tuple[list[int], list[int]]:
    """A tile's `cut_anchors` (three integers per cut end off the ground, in file order, the
    start before the end) and `anchorless_rows`, from its pieces in file order; both empty
    when it has none."""
    anchors: list[int] = []
    for p in sorted(pieces, key=lambda p: p.row):
        if p.needs_start:
            anchors += list(result.anchors[(tile, p.row, 0)])
        if p.needs_end:
            anchors += list(result.anchors[(tile, p.row, 1)])
    return anchors, sorted(result.listed.get(tile, set()))


def header_changes(anchors: Sequence[int], rows: Sequence[int]) -> Mapping[str, list[int] | None]:
    """The header fields of a tile's seams, None for a field it does not hold."""
    from citymap.schema import ANCHORLESS_ROWS, CUT_ANCHORS

    return {CUT_ANCHORS: list(anchors) or None, ANCHORLESS_ROWS: list(rows) or None}
