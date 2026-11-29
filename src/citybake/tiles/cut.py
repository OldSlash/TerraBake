"""Lines at tile borders: the one cut function, and line pieces with their keys, distances,
cut codes, spans and heights.

The cut function: for a border line x = X and an edge from P to Q, the crossing's y is the
exact fraction (P_y (Q_x − P_x) + (Q_y − P_y)(X − P_x)) / (Q_x − P_x) of integers, rounded to
a whole unit with halves away from zero by integer division; a border y = Y is the same with
the axes swapped. The exact value does not depend on the edge's direction, so both tiles get
the same point. A vertex lying on the border is itself the cut point. Coordinates are checked to
lie within ±2^29 units, so every product fits in 64 bits.

Lines (segments, water lines, walls) come simplified, rounded and cleaned whole. Each line is
cut at every crossing of a tile border; each stretch between cuts belongs to the tile that owns
the midpoints of its edges (in doubled coordinates, so they stay integers), so a stretch along
a border belongs to the tile east or north of it; a stretch of no length after rounding is
dropped. A feature whose stretches all belong to one tile stays whole, with all its parts and
no key. A cut feature becomes one row per piece, one part each, with:

- its key: the first 8 bytes of the SHA-256 of its Overture id in UTF-8, unsigned, big-endian;
- its distance: the position of the piece's first point along the feature before
  simplification and rounding, which the layer gives per stored vertex (`along`, metres,
  parts in order with nothing between them): a stored vertex's own position, or for a point
  the cut added the position of the last stored vertex before it plus the length from that
  vertex to the point, √(dx² + dy²) in whole units from `citybake.ieeemath.norm` (exact
  integer squares, a correctly rounded root) times the unit; in decimetres with halves away
  from zero. Without positions, the stored vertices are the line: their running length,
  edge after edge, times the unit;
- its cut codes at the first and last vertex: 0 the line's own end, 1 a cut at a point the cut
  added inside an edge, 2 a cut at a vertex of the line lying on the border.

Spans of one kind and value that overlap or meet are merged first (on every line). A span goes
to every piece holding a stretch of it, trimmed to the piece; at a cut of code 2 every span
beginning or ending exactly at that vertex is also written in both pieces as a span of that
vertex alone. An added point takes the height interpolated at the exact crossing from its
edge's two ends, in decimetres with halves away from zero, and 1 or −1 where that gives 0
while an end of its edge is off the ground; a piece whose heights are all 0 stores none.
"""

from __future__ import annotations

import hashlib
from collections.abc import Sequence
from dataclasses import dataclass, field

import numpy as np

from citybake import ieeemath
from citybake.errors import CitybakeError
from citybake.geometry import line_positions, offsets_from_counts, ranges
from citybake.spans import decimetres
from citymap import LayerArrays, ListValues
from citymap.schema import SPAN_FIELDS

CUT_NONE = 0  # the line's own end
CUT_ADDED = 1  # a cut at a point the cut added inside an edge
CUT_VERTEX = 2  # a cut at a vertex of the line lying on the border

KEY_BYTES = 8
COORDINATE_LIMIT = 1 << 29  # |x|, |y| below this keep every product of the cut in 64 bits
DISTANCE_LIMIT_DM = (1 << 32) - 1  # the distance column is unsigned 32-bit
LINE_LISTS = ("spans", "zs", "node_vertex", "node_key")
NODE_LISTS = ("node_vertex", "node_key")  # the road graph's references, both or neither


# ------------------------------------------------------------------------- the cut function


def check_coordinates(*arrays: np.ndarray) -> None:
    """Refuse coordinates at or beyond ±2^29 units, where the cut's products could leave
    64 bits."""
    for values in arrays:
        if (
            len(values)
            and int(np.abs(np.asarray(values, dtype=np.int64)).max()) >= COORDINATE_LIMIT
        ):
            raise CitybakeError(f"coordinates must lie within +-{COORDINATE_LIMIT} units to be cut")


def divide_half_away(numerator: np.ndarray, denominator: np.ndarray) -> np.ndarray:
    """The integer nearest to numerator / denominator, halves away from zero, in exact
    integer arithmetic (int64). The denominator must not be 0."""
    a = np.asarray(numerator, dtype=np.int64)
    b = np.asarray(denominator, dtype=np.int64)
    a = np.where(b < 0, -a, a)
    b = np.abs(b)
    q = (2 * np.abs(a) + b) // (2 * b)
    return np.where(a < 0, -q, q)


def cut_points(
    px: np.ndarray,
    py: np.ndarray,
    qx: np.ndarray,
    qy: np.ndarray,
    axis: int,
    border: np.ndarray | int,
) -> tuple[np.ndarray, np.ndarray]:
    """The one cut function, on arrays of edges: where each edge from P to Q crosses its
    border line (x = border for axis 0, y = border for axis 1), rounded to whole units with
    halves away from zero; an end lying on the line is itself the cut point. Each edge must
    reach the line from both sides or touch it. The result is the same for Q to P."""
    p_on = np.asarray(px if axis == 0 else py, dtype=np.int64)
    p_off = np.asarray(py if axis == 0 else px, dtype=np.int64)
    q_on = np.asarray(qx if axis == 0 else qy, dtype=np.int64)
    q_off = np.asarray(qy if axis == 0 else qx, dtype=np.int64)
    line = np.broadcast_to(np.asarray(border, dtype=np.int64), p_on.shape)
    span = q_on - p_on
    crossing = (p_on != line) & (q_on != line)
    if np.any(crossing & (span == 0)):
        raise CitybakeError("an edge parallel to a border line has no crossing with it")
    numerator = p_off * span + (q_off - p_off) * (line - p_on)
    other = divide_half_away(numerator, np.where(crossing, span, 1))
    other = np.where(p_on == line, p_off, np.where(q_on == line, q_off, other))
    if axis == 0:
        return line.copy(), other
    return other, line.copy()


def cut_point(p: tuple[int, int], q: tuple[int, int], axis: int, border: int) -> tuple[int, int]:
    """`cut_points` for one edge: the cut point of the edge from p to q on the border line
    x = border (axis 0) or y = border (axis 1)."""
    check_coordinates(np.array([p[0], p[1], q[0], q[1]]), np.array([border]))
    x, y = cut_points(
        np.array([p[0]]), np.array([p[1]]), np.array([q[0]]), np.array([q[1]]), axis, border
    )
    return int(x[0]), int(y[0])


def heights_at(
    p_on: np.ndarray,
    q_on: np.ndarray,
    zp: np.ndarray,
    zq: np.ndarray,
    border: np.ndarray,
) -> np.ndarray:
    """The height at an edge's exact crossing with a border line, from the heights of its two
    ends in decimetres, halves away from zero: zp + (zq − zp)(border − p) / (q − p) along the
    crossing's axis (`p_on`, `q_on` the ends' coordinates across the line). Where that gives 0
    and an end is not at height 0, the crossing is not on the ground: 1 or −1, the sign of the
    exact height, or of the nearer end's when that height is exactly 0 (1 when both ends are
    as near). The same for Q to P. An end on the line gives its own height."""
    p_on = np.asarray(p_on, dtype=np.int64)
    q_on = np.asarray(q_on, dtype=np.int64)
    zp = np.asarray(zp, dtype=np.int64)
    zq = np.asarray(zq, dtype=np.int64)
    line = np.asarray(border, dtype=np.int64)
    span = q_on - p_on
    crossing = (p_on != line) & (q_on != line)
    numerator = zp * span + (zq - zp) * (line - p_on)
    z = divide_half_away(numerator, np.where(crossing, span, 1))
    exact_sign = np.sign(numerator) * np.sign(span)
    near_p = np.abs(line - p_on)
    near_q = np.abs(q_on - line)
    nearer_sign = np.where(near_p < near_q, np.sign(zp), np.where(near_q < near_p, np.sign(zq), 1))
    lifted = crossing & (z == 0) & ((zp != 0) | (zq != 0))
    z = np.where(lifted, np.where(exact_sign != 0, exact_sign, nearer_sign), z)
    return np.where(p_on == line, zp, np.where(q_on == line, zq, z))


# ------------------------------------------------------------------------- keys and spans


def line_key(overture_id: str) -> int:
    """The key of a cut line: the first 8 bytes of the SHA-256 of its Overture id in UTF-8,
    read as an unsigned big-endian integer."""
    digest = hashlib.sha256(overture_id.encode("utf-8")).digest()
    return int.from_bytes(digest[:KEY_BYTES], "big")


def merge_spans(spans: np.ndarray) -> np.ndarray:
    """Spans (rows of kind, value, first vertex, last vertex) with those of one kind and value
    that overlap or meet merged into one, sorted by kind, value and first vertex."""
    rows = np.asarray(spans, dtype=np.int64).reshape(-1, SPAN_FIELDS)
    if len(rows) == 0:
        return rows
    order = np.lexsort((rows[:, 3], rows[:, 2], rows[:, 1], rows[:, 0]))
    merged: list[list[int]] = []
    for kind, value, first, last in rows[order].tolist():
        top = merged[-1] if merged else None
        if top is not None and top[0] == kind and top[1] == value and first <= top[3]:
            top[3] = max(top[3], last)
        else:
            merged.append([kind, value, first, last])
    return np.array(merged, dtype=np.int64).reshape(-1, SPAN_FIELDS)


def piece_spans(spans: np.ndarray, first: int, last: int, start: int, end: int) -> np.ndarray:
    """The merged spans of a line (vertex indices over the cut line) for the piece over its
    vertices `first` to `last`, counted from the piece's first vertex: each span trimmed to the
    piece where a stretch of it lies there, and a span of one vertex at a cut end of code 2
    (`start`, `end` the piece's cut codes) for every span beginning or ending exactly there.
    Sorted by kind, value, first and last vertex."""
    out: list[tuple[int, int, int, int]] = []
    for kind, value, a, b in np.asarray(spans, dtype=np.int64).reshape(-1, SPAN_FIELDS).tolist():
        lo, hi = max(a, first), min(b, last)
        if lo < hi:
            out.append((kind, value, lo - first, hi - first))
        if start == CUT_VERTEX and first in (a, b):
            out.append((kind, value, 0, 0))
        if end == CUT_VERTEX and last in (a, b):
            out.append((kind, value, last - first, last - first))
    return np.array(sorted(out), dtype=np.int64).reshape(-1, SPAN_FIELDS)


# --------------------------------------------------------------------------- line pieces


@dataclass
class LinePieces:
    """The rows of one line layer after cutting, uncut features first, then the pieces of cut
    features, each group in input order. Per row: its tile (i, j), the input feature it comes
    from, its parts and vertices (x, y in units), whether it is a piece of a cut line, its key
    and distance in decimetres (0 on an uncut line), and its cut codes; and the layer's list
    columns (`spans`, `zs`) when it has them."""

    tile_i: np.ndarray
    tile_j: np.ndarray
    source: np.ndarray
    part_offsets: np.ndarray
    vertex_offsets: np.ndarray
    x: np.ndarray
    y: np.ndarray
    cut: np.ndarray  # bool
    key: np.ndarray  # uint64, 0 on an uncut line
    start_dm: np.ndarray  # uint32, 0 on an uncut line
    cut_start: np.ndarray  # uint8
    cut_end: np.ndarray  # uint8
    lists: dict[str, ListValues] = field(default_factory=dict)

    @property
    def row_count(self) -> int:
        return len(self.source)


def _list_values(rows: list[np.ndarray]) -> ListValues:
    counts = np.array([len(r) for r in rows], dtype=np.int64)
    values = np.concatenate(rows).astype(np.int64) if rows else np.zeros(0, dtype=np.int64)
    return ListValues(offsets_from_counts(counts), values)


def _feature_ranges(layer: LayerArrays) -> tuple[np.ndarray, np.ndarray]:
    """Per feature its first vertex and one past its last."""
    return (
        layer.vertex_offsets[layer.part_offsets[:-1]].astype(np.int64),
        layer.vertex_offsets[layer.part_offsets[1:]].astype(np.int64),
    )


def _heights(layer: LayerArrays, starts: np.ndarray, ends: np.ndarray) -> np.ndarray | None:
    """The height of every vertex in decimetres (0 where a feature stores none), or None when
    the layer has no `zs` column."""
    zs = layer.lists.get("zs")
    if zs is None:
        return None
    z = np.zeros(len(layer.x), dtype=np.int64)
    counts = np.diff(np.asarray(zs.offsets, dtype=np.int64))
    stored = np.flatnonzero(counts > 0)
    if np.any(counts[stored] != (ends - starts)[stored]):
        raise CitybakeError("a line's heights need one value per vertex, or none")
    if len(stored):
        z[ranges(starts[stored], counts[stored])] = np.asarray(zs.values, dtype=np.int64)
    return z


@dataclass
class _Refined:
    """The cut lines with every crossing inserted, as one array of points: per point x, y,
    height, whether the cut added it, and its vertex in the layer (-1 for an added point);
    per part its first point and one past its last; per point its part."""

    x: np.ndarray
    y: np.ndarray
    z: np.ndarray
    added: np.ndarray
    vertex: np.ndarray
    part_starts: np.ndarray
    part_ends: np.ndarray
    part: np.ndarray


def _crossings(
    x: np.ndarray, y: np.ndarray, z: np.ndarray, edges: np.ndarray, edge: int
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Every crossing of the given edges (by their first vertex) with a border line strictly
    inside them, ordered along each edge: its edge, x, y and height, and its order key."""
    px, py, qx, qy = x[edges], y[edges], x[edges + 1], y[edges + 1]
    zp, zq = z[edges], z[edges + 1]
    found: list[tuple[np.ndarray, ...]] = []
    for axis, (p_on, q_on) in enumerate(((px, qx), (py, qy))):
        lo, hi = np.minimum(p_on, q_on), np.maximum(p_on, q_on)
        first = lo // edge + 1  # the first border line strictly above lo
        count = np.maximum((hi - 1) // edge - first + 1, 0)  # and strictly below hi
        which = np.repeat(np.arange(len(edges), dtype=np.int64), count)
        step = np.arange(int(count.sum()), dtype=np.int64) - np.repeat(
            offsets_from_counts(count)[:-1], count
        )
        border = (np.repeat(first, count) + step) * edge
        cx, cy = cut_points(px[which], py[which], qx[which], qy[which], axis, border)
        cz = heights_at(p_on[which], q_on[which], zp[which], zq[which], border)
        # the order along the edge; float division is enough: two crossings it could misorder
        # lie within 1e-8 units of each other, near a tile corner, and both round to it
        t = (border - p_on[which]) / (q_on[which] - p_on[which])
        found.append((which, cx, cy, cz, t))
    which, cx, cy, cz, t = (np.concatenate(parts) for parts in zip(*found, strict=True))
    order = np.lexsort((t, which))
    return edges[which[order]], cx[order], cy[order], cz[order], t[order]


def _refine(
    layer: LayerArrays, z: np.ndarray, features: np.ndarray, edge: int
) -> tuple[_Refined, np.ndarray]:
    """The given features with every border crossing inserted, consecutive added points that
    rounding made equal kept once; and the first part of each feature (one past the last at
    the end)."""
    x = layer.x.astype(np.int64)
    y = layer.y.astype(np.int64)
    po = layer.part_offsets.astype(np.int64)
    vo = layer.vertex_offsets.astype(np.int64)
    part_counts = po[features + 1] - po[features]
    parts = ranges(po[features], part_counts)
    starts, ends = vo[parts], vo[parts + 1]
    vertices = ranges(starts, ends - starts)
    is_last = np.zeros(len(x), dtype=bool)
    is_last[ends - 1] = True
    edges = vertices[~is_last[vertices]]
    c_edge, cx, cy, cz, _ = _crossings(x, y, z, edges, edge)
    # every vertex followed by the crossings of the edge it starts
    per_vertex = np.zeros(len(x), dtype=np.int64)
    np.add.at(per_vertex, c_edge, 1)
    sizes = 1 + per_vertex[vertices]
    position = offsets_from_counts(sizes)[:-1]
    total = int(sizes.sum())
    out_x = np.zeros(total, dtype=np.int64)
    out_y = np.zeros(total, dtype=np.int64)
    out_z = np.zeros(total, dtype=np.int64)
    added = np.zeros(total, dtype=bool)
    vertex = np.full(total, -1, dtype=np.int64)
    out_x[position], out_y[position], out_z[position] = x[vertices], y[vertices], z[vertices]
    vertex[position] = vertices
    where = np.full(len(x), -1, dtype=np.int64)
    where[vertices] = position
    if len(c_edge):
        first_of_edge = np.searchsorted(c_edge, c_edge, side="left")
        rank = np.arange(len(c_edge), dtype=np.int64) - first_of_edge
        slot = where[c_edge] + 1 + rank
        out_x[slot], out_y[slot], out_z[slot] = cx, cy, cz
        added[slot] = True
    part = np.repeat(
        np.arange(len(parts), dtype=np.int64), np.diff(np.append(where[starts], total))
    )
    # crossings of two border lines at one point (a tile corner) round to one point
    same = np.zeros(total, dtype=bool)
    same[1:] = (
        added[1:]
        & added[:-1]
        & (out_x[1:] == out_x[:-1])
        & (out_y[1:] == out_y[:-1])
        & (part[1:] == part[:-1])
    )
    keep = ~same
    kept_part = part[keep]
    counts = np.bincount(kept_part, minlength=len(parts)).astype(np.int64)
    offsets = offsets_from_counts(counts)
    refined = _Refined(
        out_x[keep],
        out_y[keep],
        out_z[keep],
        added[keep],
        vertex[keep],
        offsets[:-1],
        offsets[1:],
        kept_part,
    )
    return refined, offsets_from_counts(part_counts)


def stored_positions(layer: LayerArrays, unit_m: float) -> np.ndarray:
    """Per vertex of a line layer its running length in metres along its feature's stored
    vertices, parts in order with nothing between them."""
    coords = np.column_stack([layer.x, layer.y]).astype(np.float64)
    part_feature = np.repeat(
        np.arange(layer.feature_count, dtype=np.int64), np.diff(layer.part_offsets)
    )
    return line_positions(coords, layer.vertex_offsets.astype(np.int64), part_feature) * unit_m


def cut_lines(
    layer: LayerArrays,
    ids: Sequence[str],
    edge: int,
    unit_m: float,
    along: np.ndarray | None = None,
) -> LinePieces:
    """Cut a line layer (in units, lines simplified, rounded and cleaned whole) at the borders
    of tiles of `edge` units. `ids` holds every feature's Overture id; `unit_m` turns lengths
    into metres for the distances; `along` gives each vertex's position in metres along its
    line before simplification (None: the stored vertices are the line). The layer's lists
    `spans` and `zs` are trimmed and interpolated; its other columns are the caller's, by
    `source`."""
    unknown = sorted(set(layer.lists) - set(LINE_LISTS))
    if unknown:
        raise CitybakeError(f"a line layer to cut has no list column {', '.join(unknown)}")
    if len(ids) != layer.feature_count:
        raise CitybakeError("a line layer to cut needs one Overture id per feature")
    x = layer.x.astype(np.int64)
    y = layer.y.astype(np.int64)
    check_coordinates(x, y)
    starts, ends = _feature_ranges(layer)
    z = _heights(layer, starts, ends)
    has_z = z is not None
    z_all = z if z is not None else np.zeros(len(x), dtype=np.int64)
    spans = layer.lists.get("spans")
    has_nodes = NODE_LISTS[0] in layer.lists
    if has_nodes != (NODE_LISTS[1] in layer.lists):
        raise CitybakeError("a line layer to cut needs both node lists or neither")
    features = layer.feature_count
    if np.any(np.diff(layer.vertex_offsets) < 2):
        raise CitybakeError("every part of a line to cut needs two vertices at least")
    if features == 0:
        return _assemble([], [], has_z, spans is not None, has_nodes)
    if along is None:
        along = stored_positions(layer, unit_m)
    elif len(along) != len(x):
        raise CitybakeError("a line layer to cut needs one position per vertex")
    tx, ty = x // edge, y // edge
    one_tile = (np.minimum.reduceat(tx, starts) == np.maximum.reduceat(tx, starts)) & (
        np.minimum.reduceat(ty, starts) == np.maximum.reduceat(ty, starts)
    )
    whole: list[_Row] = []
    for f in np.flatnonzero(one_tile).tolist():
        whole.append(_whole_row(layer, f, (int(tx[starts[f]]), int(ty[starts[f]])), spans))
    cut_features = np.flatnonzero(~one_tile)
    pieces: list[_Row] = []
    if len(cut_features):
        refined, first_part = _refine(layer, z_all, cut_features, edge)
        for n, f in enumerate(cut_features.tolist()):
            rows = _cut_feature(
                layer,
                f,
                refined,
                int(first_part[n]),
                int(first_part[n + 1]),
                edge,
                unit_m,
                spans,
                along,
            )
            if rows is None:  # every stretch in one tile: the feature stays whole
                owner = _owner_of_feature(refined, int(first_part[n]), edge)
                whole.append(_whole_row(layer, f, owner, spans))
                continue
            key = line_key(str(ids[f]))
            for row in rows:
                row.key = key
            pieces += rows
    return _assemble(whole, pieces, has_z, spans is not None, has_nodes)


@dataclass
class _Row:
    """One output row while it is built."""

    tile: tuple[int, int]
    source: int
    parts: list[tuple[np.ndarray, np.ndarray]]
    cut: bool = False
    key: int = 0
    start_dm: int = 0
    cut_start: int = CUT_NONE
    cut_end: int = CUT_NONE
    spans: np.ndarray | None = None
    zs: np.ndarray | None = None
    node_vertex: np.ndarray | None = None
    node_key: np.ndarray | None = None


def _whole_row(layer: LayerArrays, f: int, tile: tuple[int, int], spans: ListValues | None) -> _Row:
    """An uncut feature as it came, its equal spans merged."""
    parts = []
    for p in range(int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])):
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        parts.append((layer.x[a:b].astype(np.int64), layer.y[a:b].astype(np.int64)))
    zs = layer.lists.get("zs")
    row = _Row(
        tile=tile,
        source=f,
        parts=parts,
        spans=None if spans is None else merge_spans(spans.of(f)).reshape(-1),
        zs=None if zs is None else np.asarray(zs.of(f), dtype=np.int64),
    )
    if NODE_LISTS[0] in layer.lists:
        row.node_vertex = np.asarray(layer.lists[NODE_LISTS[0]].of(f), dtype=np.int64)
        row.node_key = np.asarray(layer.lists[NODE_LISTS[1]].of(f), dtype=np.int64)
    return row


def _edge_owners(refined: _Refined, a: int, b: int, edge: int) -> tuple[np.ndarray, np.ndarray]:
    """The tile of every edge of the refined points a..b-1 (one part): the tile owning the
    edge's midpoint, taken in doubled coordinates."""
    double = 2 * edge
    xs, ys = refined.x[a:b], refined.y[a:b]
    return (xs[:-1] + xs[1:]) // double, (ys[:-1] + ys[1:]) // double


def _owner_of_feature(refined: _Refined, first_part: int, edge: int) -> tuple[int, int]:
    a, b = int(refined.part_starts[first_part]), int(refined.part_ends[first_part])
    oi, oj = _edge_owners(refined, a, b, edge)
    return int(oi[0]), int(oj[0])


def _cut_feature(
    layer: LayerArrays,
    f: int,
    refined: _Refined,
    part_first: int,
    part_end: int,
    edge: int,
    unit_m: float,
    spans: ListValues | None,
    along: np.ndarray,
) -> list[_Row] | None:
    """The pieces of one feature from its refined points, or None when every stretch of it
    belongs to one tile."""
    # per part: the pieces as (first, last) refined indices, their tile and cut codes
    found: list[tuple[int, int, tuple[int, int], int, int]] = []
    tiles: set[tuple[int, int]] = set()
    for p in range(part_first, part_end):
        a, b = int(refined.part_starts[p]), int(refined.part_ends[p])
        oi, oj = _edge_owners(refined, a, b, edge)
        change = np.flatnonzero((oi[1:] != oi[:-1]) | (oj[1:] != oj[:-1])) + 1
        bounds = [0, *change.tolist(), b - a - 1]
        for s, e in zip(bounds[:-1], bounds[1:], strict=True):
            start = CUT_NONE if s == 0 else (CUT_ADDED if refined.added[a + s] else CUT_VERTEX)
            end = (
                CUT_NONE if e == b - a - 1 else (CUT_ADDED if refined.added[a + e] else CUT_VERTEX)
            )
            tile = (int(oi[s]), int(oj[s]))
            tiles.add(tile)
            found.append((a + s, a + e, tile, start, end))
    if len(tiles) == 1 and all(start == end == CUT_NONE for *_, start, end in found):
        return None
    # added points inside a piece are no cut (two crossings near a corner): not stored
    lo = int(refined.part_starts[part_first])
    hi = int(refined.part_ends[part_end - 1])
    inner = np.zeros(hi - lo, dtype=bool)
    for s, e, *_ in found:
        inner[s + 1 - lo : e - lo] = True
    keep = ~(refined.added[lo:hi] & inner)
    feature_vertex0 = int(layer.vertex_offsets[layer.part_offsets[f]])
    kept_index = np.full(hi - lo, -1, dtype=np.int64)  # refined index -> kept position
    kept = np.flatnonzero(keep)
    kept_index[kept] = np.arange(len(kept), dtype=np.int64)
    kx, ky = refined.x[lo:hi][kept], refined.y[lo:hi][kept]
    stored = refined.vertex[lo:hi][kept]  # the layer's vertex of each kept point, -1 if added
    # per kept point the last stored vertex at or before it (a cut point lies on an edge, so
    # that is the edge's first vertex, in the same part)
    before = np.maximum.accumulate(np.where(stored >= 0, np.arange(len(kept)), -1))
    # the kept position of every vertex of the feature (-1: not kept)
    where = np.full(int(layer.vertex_offsets[layer.part_offsets[f + 1]]) - feature_vertex0, -1)
    vertices = refined.vertex[lo:hi][kept]
    original = vertices >= 0
    where[vertices[original] - feature_vertex0] = np.flatnonzero(original)
    # spans in kept positions
    merged = None
    if spans is not None:
        merged = merge_spans(spans.of(f))
        if len(merged):
            merged = merged.copy()
            merged[:, 2] = where[merged[:, 2]]
            merged[:, 3] = where[merged[:, 3]]
    # node references in kept positions: a node lies on a vertex of the line, never on a point
    # the cut adds
    node_at = node_keys = None
    if NODE_LISTS[0] in layer.lists:
        node_at = where[np.asarray(layer.lists[NODE_LISTS[0]].of(f), dtype=np.int64)]
        node_keys = np.asarray(layer.lists[NODE_LISTS[1]].of(f), dtype=np.int64)
        if np.any(node_at < 0):
            raise CitybakeError("a node of a line to cut is not on one of its vertices")
    rows: list[_Row] = []
    for s, e, tile, start, end in found:
        first, last = int(kept_index[s - lo]), int(kept_index[e - lo])
        px, py = kx[first : last + 1], ky[first : last + 1]
        base = int(before[first])
        start_m = float(along[int(stored[base])])
        if base != first:
            step = ieeemath.norm(
                np.array([float(kx[first] - kx[base])]), np.array([float(ky[first] - ky[base])])
            )
            start_m += float(step[0]) * unit_m
        dm = decimetres(start_m)
        if dm > DISTANCE_LIMIT_DM:
            raise CitybakeError(f"a line piece starts {dm} dm along its line, past 32 bits")
        row = _Row(
            tile=tile,
            source=f,
            parts=[(px.copy(), py.copy())],
            cut=True,
            start_dm=dm,
            cut_start=start,
            cut_end=end,
        )
        if merged is not None:
            row.spans = piece_spans(merged, first, last, start, end).reshape(-1)
        if node_at is not None and node_keys is not None:
            inside = (node_at >= first) & (node_at <= last)
            row.node_vertex = node_at[inside] - first
            row.node_key = node_keys[inside]
        if "zs" in layer.lists:
            heights = refined.z[lo:hi][kept][first : last + 1]
            row.zs = heights.copy() if np.any(heights != 0) else np.zeros(0, dtype=np.int64)
        rows.append(row)
    return rows


def _assemble(
    whole: list[_Row], pieces: list[_Row], has_z: bool, has_spans: bool, has_nodes: bool = False
) -> LinePieces:
    rows = whole + pieces
    part_counts = np.array([len(r.parts) for r in rows], dtype=np.int64)
    vertex_counts = np.array([len(px) for r in rows for px, _ in r.parts], dtype=np.int64)
    xs = [px for r in rows for px, _ in r.parts]
    ys = [py for r in rows for _, py in r.parts]
    lists: dict[str, ListValues] = {}
    if has_nodes:
        empty = np.zeros(0, np.int64)
        lists[NODE_LISTS[0]] = _list_values(
            [r.node_vertex if r.node_vertex is not None else empty for r in rows]
        )
        lists[NODE_LISTS[1]] = _list_values(
            [r.node_key if r.node_key is not None else empty for r in rows]
        )
    if has_spans:
        lists["spans"] = _list_values(
            [r.spans if r.spans is not None else np.zeros(0, np.int64) for r in rows]
        )
    if has_z:
        lists["zs"] = _list_values(
            [r.zs if r.zs is not None else np.zeros(0, np.int64) for r in rows]
        )
    return LinePieces(
        tile_i=np.array([r.tile[0] for r in rows], dtype=np.int64),
        tile_j=np.array([r.tile[1] for r in rows], dtype=np.int64),
        source=np.array([r.source for r in rows], dtype=np.int64),
        part_offsets=offsets_from_counts(part_counts),
        vertex_offsets=offsets_from_counts(vertex_counts),
        x=np.concatenate(xs) if xs else np.zeros(0, dtype=np.int64),
        y=np.concatenate(ys) if ys else np.zeros(0, dtype=np.int64),
        cut=np.array([r.cut for r in rows], dtype=bool),
        key=np.array([r.key for r in rows], dtype=np.uint64),
        start_dm=np.array([r.start_dm for r in rows], dtype=np.uint32),
        cut_start=np.array([r.cut_start for r in rows], dtype=np.uint8),
        cut_end=np.array([r.cut_end for r in rows], dtype=np.uint8),
        lists=lists,
    )
