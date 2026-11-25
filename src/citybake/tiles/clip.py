"""Areas at tile borders: water areas, green areas and land use clipped to a tile in integers,
repaired and merged per kind on the unit grid, then simplified with the tile's border kept.

Each ring is clipped against the tile's four border lines one after the other
(Sutherland–Hodgman), and every crossing comes from the one cut function
(`citybake.tiles.cut.cut_points`) applied to the ring's own edge as it came, never to an edge
shortened by an earlier border line, so that both tiles of a border compute the same point. A
stretch the clip lays along a border line is crossed by the next border line only at the
tile's corner, exactly. A ring that leaves the tile and comes back comes out as one ring running
along the border and back; GEOS on the unit grid splits it into proper polygons with the same
vertices (`make_valid` with the method `structure` where the ring is invalid, then
`set_precision` at grid 1). Holes are clipped like outer rings and taken out of their clipped
outer ring by a difference at grid 1; the pieces of one kind (water areas all together, green
areas and land use per kind) are merged by a union at grid 1. Every input vertex is a whole
unit already, so the grid moves none; it rounds only points where pieces cross inside the
tile, its own way (halves upward), and those are not cut points. A union that moved such a
point onto the border, changing the stretches of the border the pieces cover, is not used: the
pieces of that kind stay unmerged in that tile and are counted.

Then the polygon steps of `citybake.geometry` run as in the bake, with every vertex on the
tile's border protected: simplify (Douglas–Peucker between protected vertices, never reducing a
stretch between two vertices on one border line to an edge along it), clean, validate with the
unsimplified fallback, wind. An edge of a polygon whose two ends lie on the same border line of
the tile is that border, not a shore or an outline; no column marks it.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import shapely
from shapely.errors import GEOSException

from citybake.errors import CitybakeError
from citybake.geometry import (
    POLYGON,
    ROLE_OUTER,
    clean,
    offsets_from_counts,
    polygon_rings,
    ranges,
    rings_valid,
    set_winding,
    simple_parts,
)
from citybake.tiles.cut import check_coordinates, cut_points

GRID_SIZE = 1.0  # the unit grid for GEOS


# --------------------------------------------------------------------------- one ring


def _following(values: np.ndarray) -> np.ndarray:
    """Each element's cyclic successor (`np.roll(values, -1)`, faster on small arrays)."""
    return np.concatenate((values[1:], values[:1]))


def _clip_half(
    x: np.ndarray,
    y: np.ndarray,
    origin: tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray],
    axis: int,
    border: int,
    keep_above: bool,
) -> tuple[np.ndarray, np.ndarray, tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]]:
    """One Sutherland–Hodgman step: the ring (x, y; edge k from vertex k to k + 1, cyclic)
    clipped to the closed half-plane on one side of a border line. `origin` holds for every
    edge the two ends of the edge it lies on as the ring came (px, py, qx, qy); a crossing is
    computed from those. Returns the clipped ring and the origins of its edges."""
    px, py, qx, qy = origin
    along = x if axis == 0 else y
    side = np.sign(along - border) * (1 if keep_above else -1)
    side_next = _following(side)
    cross = side * side_next < 0
    emit_end = side_next >= 0
    counts = cross.astype(np.int64) + emit_end
    total = int(counts.sum())
    if total == 0:
        empty = np.zeros(0, dtype=np.int64)
        return empty, empty, (empty, empty, empty, empty)
    first = offsets_from_counts(counts)[:-1]
    out_x = np.zeros(total, dtype=np.int64)
    out_y = np.zeros(total, dtype=np.int64)
    # per output point: the edge it was emitted for, and whether the output edge ending at it
    # lies along the border line (a run between an exit and an entry) rather than on that edge
    edge_of = np.zeros(total, dtype=np.int64)
    run = np.zeros(total, dtype=bool)
    k = np.flatnonzero(cross)
    if len(k):
        cx, cy = cut_points(px[k], py[k], qx[k], qy[k], axis, border)
        slot = first[k]
        out_x[slot], out_y[slot], edge_of[slot] = cx, cy, k
        run[slot] = side[k] < 0  # an entry: the edge before it runs along the border
    k = np.flatnonzero(emit_end)
    slot = first[k] + cross[k]
    out_x[slot], out_y[slot], edge_of[slot] = _following(x)[k], _following(y)[k], k
    run[slot] = ~((side[k] >= 0) | cross[k])
    # the edge starting at each output point is the edge ending at the next one
    run_from = _following(run)
    edge_from = _following(edge_of)
    next_x, next_y = _following(out_x), _following(out_y)
    new_origin = (
        np.where(run_from, out_x, px[edge_from]),
        np.where(run_from, out_y, py[edge_from]),
        np.where(run_from, next_x, qx[edge_from]),
        np.where(run_from, next_y, qy[edge_from]),
    )
    return out_x, out_y, new_origin


def clip_ring(
    x: np.ndarray, y: np.ndarray, square: tuple[int, int, int, int]
) -> tuple[np.ndarray, np.ndarray]:
    """A ring (whole units, no closing vertex) clipped to a tile's square (west, south, east,
    north in units) against its four border lines, every crossing from the one cut function on
    the ring's own edges. The result may run along the border and back, and holds each point
    once where rounding made two consecutive points equal; fewer than three points mean
    nothing of the ring lies in the square."""
    x = np.asarray(x, dtype=np.int64)
    y = np.asarray(y, dtype=np.int64)
    west, south, east, north = (int(v) for v in square)
    empty = np.zeros(0, dtype=np.int64)
    origin = (x, y, _following(x), _following(y))
    for axis, border, keep_above in (
        (0, west, True),
        (0, east, False),
        (1, south, True),
        (1, north, False),
    ):
        along = x if axis == 0 else y
        low, high = int(along.min()), int(along.max())
        if (low >= border) if keep_above else (high <= border):
            continue  # the whole ring lies on the kept side of this line
        if (high <= border) if keep_above else (low >= border):
            return empty, empty  # nothing of it lies beyond the line: no area is left
        x, y, origin = _clip_half(x, y, origin, axis, border, keep_above)
        if len(x) == 0:
            return x, y
    same = (x == np.concatenate((x[-1:], x[:-1]))) & (y == np.concatenate((y[-1:], y[:-1])))
    if same.all():
        return x[:1], y[:1]
    return x[~same], y[~same]


# ------------------------------------------------------------------------ simplification


def simplify_rings(
    x: np.ndarray,
    y: np.ndarray,
    offsets: np.ndarray,
    protected: np.ndarray,
    tolerance: float,
    square: tuple[int, int, int, int] | None = None,
) -> np.ndarray:
    """Douglas–Peucker (GEOS) on every stretch of every ring between protected vertices, all
    at once: each vertex carries its index through GEOS as Z. A ring without a protected
    vertex is one closed stretch from its first vertex, as GEOS simplifies a ring. With a
    tile's `square`, a stretch between two vertices on one border line keeps at least one
    vertex off it (`_keep_off_border`). Returns the mask of the vertices kept; protected
    vertices are always kept."""
    counts = np.diff(offsets)
    marks = np.asarray(protected, dtype=bool).copy()
    ring = np.repeat(np.arange(len(counts), dtype=np.int64), counts)
    marked = np.bincount(ring, weights=marks, minlength=len(counts)) > 0
    marks[offsets[:-1][~marked & (counts > 0)]] = True
    keep = marks.copy()
    if tolerance <= 0:
        keep[:] = True
        return keep
    mark = np.flatnonzero(marks)
    if len(mark) == 0:
        return keep
    mark_ring = ring[mark]
    start = offsets[:-1][mark_ring]
    position = mark - start
    # the next marked vertex of the same ring, past the ring's end for the last one
    following = np.roll(position, -1)
    same_ring = np.roll(mark_ring, -1) == mark_ring
    same_ring[-1] = False  # the last mark wraps to the first, of its own ring
    first_of_ring = position[np.searchsorted(mark_ring, mark_ring, side="left")]
    following = np.where(same_ring, following, first_of_ring + counts[mark_ring])
    length = following - position + 1
    inner = length >= 3
    if not inner.any():
        return keep
    sizes = length[inner]
    step = ranges(position[inner], sizes)
    stretch = np.repeat(np.arange(int(inner.sum()), dtype=np.int64), sizes)
    owner_ring = np.repeat(mark_ring[inner], sizes)
    vertex = offsets[:-1][owner_ring] + step % counts[owner_ring]
    xyz = np.column_stack([x[vertex], y[vertex], vertex]).astype(np.float64)
    simplified = shapely.simplify(
        shapely.linestrings(xyz, indices=stretch), tolerance, preserve_topology=False
    )
    keep[shapely.get_coordinates(simplified, include_z=True)[:, 2].astype(np.int64)] = True
    if square is not None:
        _keep_off_border(x, y, vertex, sizes, keep, square)
    return keep


def _keep_off_border(
    x: np.ndarray,
    y: np.ndarray,
    vertex: np.ndarray,
    sizes: np.ndarray,
    keep: np.ndarray,
    square: tuple[int, int, int, int],
) -> None:
    """A stretch whose two ends lie on one border line of the square and which Douglas–Peucker
    reduced to its ends would become an edge along that line, a border on one side of the seam
    and an outline on the other: keep its vertex farthest from the line."""
    west, south, east, north = square
    first = offsets_from_counts(sizes.astype(np.int64))[:-1]
    last = first + sizes - 1
    a, b = vertex[first], vertex[last]
    for s in np.flatnonzero(a != b).tolist():
        va, vb = int(a[s]), int(b[s])
        inner = vertex[int(first[s]) + 1 : int(last[s])]
        if keep[inner].any():
            continue
        if x[va] == x[vb] and int(x[va]) in (west, east):
            distance = np.abs(x[inner] - x[va])
        elif y[va] == y[vb] and int(y[va]) in (south, north):
            distance = np.abs(y[inner] - y[va])
        else:
            continue
        keep[inner[int(np.argmax(distance))]] = True


@dataclass
class TilePolygons:
    """The polygons of one area layer in one tile, as the polygon steps leave them: per
    polygon its kind, its rings (outer first, then holes; offsets, x and y in units, roles),
    the id standing for it (the smallest id of the inputs merged into it) and the inputs it
    holds; and how many polygons fell back to their unsimplified form or were dropped, and
    how many kinds were kept unmerged."""

    kind: np.ndarray
    part_offsets: np.ndarray
    vertex_offsets: np.ndarray
    x: np.ndarray
    y: np.ndarray
    roles: np.ndarray
    ids: list[str] = field(default_factory=list)
    sources: list[list[int]] = field(default_factory=list)
    fallbacks: int = 0
    dropped: int = 0
    unmerged: int = 0  # kinds kept unmerged because the union changed the border

    @property
    def feature_count(self) -> int:
        return len(self.kind)


def _empty_polygons() -> TilePolygons:
    zero = np.zeros(0, dtype=np.int64)
    return TilePolygons(zero, np.zeros(1, np.int64), np.zeros(1, np.int64), zero, zero, zero)


def on_border(x: np.ndarray, y: np.ndarray, square: tuple[int, int, int, int]) -> np.ndarray:
    """True for points lying on one of the square's four border lines."""
    west, south, east, north = square
    return (x == west) | (x == east) | (y == south) | (y == north)


def _form(
    x: np.ndarray,
    y: np.ndarray,
    offsets: np.ndarray,
    protected: np.ndarray,
    keep: np.ndarray,
    ring_polygon: np.ndarray,
    polygons: int,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """The kept vertices cleaned (protected ones kept): x, y, ring offsets, and per polygon
    whether every one of its rings is valid."""
    counts = np.bincount(
        np.repeat(np.arange(len(offsets) - 1), np.diff(offsets))[keep], minlength=len(offsets) - 1
    )
    cx, cy, coffsets, _ = clean(
        x[keep], y[keep], offsets_from_counts(counts.astype(np.int64)), True, protected[keep]
    )
    valid = rings_valid(cx, cy, coffsets)
    rings = np.bincount(ring_polygon, minlength=polygons)
    good = np.bincount(ring_polygon, weights=valid, minlength=polygons)
    return cx, cy, coffsets, (rings > 0) & (good == rings)


def finish_tile_polygons(
    polygons: np.ndarray, square: tuple[int, int, int, int], tolerance: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Single polygons on the unit grid through the polygon steps with every vertex on the
    square's border protected: simplify with `tolerance` (units), clean, validate (falling back
    once to the unsimplified, cleaned form), wind. Returns the polygons kept, the part offsets,
    vertex offsets, x, y and roles of the kept polygons, and which kept polygons fell back."""
    count = len(polygons)
    ring_polygon, roles, offsets, coords = polygon_rings(polygons, np.arange(count, dtype=np.int64))
    x = coords[:, 0].astype(np.int64)
    y = coords[:, 1].astype(np.int64)
    protected = on_border(x, y, square)
    every = np.ones(len(x), dtype=bool)
    keep = simplify_rings(x, y, offsets, protected, tolerance, square)
    forms = [
        _form(x, y, offsets, protected, keep, ring_polygon, count),
        _form(x, y, offsets, protected, every, ring_polygon, count),
    ]
    ok_simplified, ok_plain = forms[0][3], forms[1][3]
    kept = ok_simplified | ok_plain
    choice = np.where(ok_simplified, 0, 1)
    # both forms hold every ring, in the same order; take each kept ring from its polygon's form
    (x0, y0, offsets0, _), (x1, y1, offsets1, _) = forms
    ring_choice = choice[ring_polygon]
    starts = np.where(ring_choice == 0, offsets0[:-1], offsets1[:-1] + len(x0))
    sizes = np.where(ring_choice == 0, np.diff(offsets0), np.diff(offsets1))
    selected = np.flatnonzero(kept[ring_polygon])
    gathered = ranges(starts[selected], sizes[selected])
    out_x = np.concatenate([x0, x1])[gathered]
    out_y = np.concatenate([y0, y1])[gathered]
    vertex_offsets = offsets_from_counts(sizes[selected].astype(np.int64))
    out_roles = roles[selected].astype(np.uint8)
    out_x, out_y = set_winding(out_x, out_y, vertex_offsets, out_roles)
    rings_per_polygon = np.bincount(ring_polygon[selected], minlength=count)[kept]
    return (
        kept,
        offsets_from_counts(rings_per_polygon.astype(np.int64)),
        vertex_offsets,
        out_x,
        out_y,
        out_roles,
        (choice == 1)[kept],
    )


# ------------------------------------------------------------------------- one tile


@dataclass
class AreaPolygons:
    """One polygon layer of an area as the clip takes it: per feature its kind and Overture
    id, per part (outer ring, then its holes) its role, the rings in whole units without a
    closing vertex. Features are rounded at full detail and repaired."""

    kind: np.ndarray
    part_offsets: np.ndarray
    vertex_offsets: np.ndarray
    x: np.ndarray
    y: np.ndarray
    roles: np.ndarray
    ids: Sequence[str]

    def __post_init__(self) -> None:
        if len(self.ids) != len(self.kind) or len(self.part_offsets) != len(self.kind) + 1:
            raise CitybakeError("a polygon layer needs one kind and one id per feature")
        check_coordinates(np.asarray(self.x), np.asarray(self.y))
        self.x = np.asarray(self.x, dtype=np.int64)
        self.y = np.asarray(self.y, dtype=np.int64)
        starts = self.vertex_offsets[self.part_offsets[:-1]]
        if len(self.x) and len(starts):
            self._bounds = (
                np.minimum.reduceat(self.x, starts),
                np.minimum.reduceat(self.y, starts),
                np.maximum.reduceat(self.x, starts),
                np.maximum.reduceat(self.y, starts),
            )
        else:
            zero = np.zeros(len(self.kind), dtype=np.int64)
            self._bounds = (zero, zero, zero, zero)

    def overlapping(self, square: tuple[int, int, int, int]) -> np.ndarray:
        """The features whose bounding box shares area with the square."""
        west, south, east, north = square
        xmin, ymin, xmax, ymax = self._bounds
        return np.flatnonzero((xmin < east) & (xmax > west) & (ymin < north) & (ymax > south))


def _on_grid(x: np.ndarray, y: np.ndarray) -> Any:
    """A clipped ring as a valid polygon on the unit grid. A ring the clip left running along
    the border and back is invalid: GEOS's `make_valid` with the method `structure` takes it
    apart first (the precision reducer alone fails on some of them with a topology error,
    found with random polygons on 2026-11-25), then `set_precision` at grid 1."""
    polygon = shapely.polygons(np.column_stack([x, y]).astype(np.float64))
    if not shapely.is_valid(polygon):
        polygon = shapely.make_valid(polygon, method="structure", keep_collapsed=False)
    return shapely.set_precision(polygon, GRID_SIZE)


Runs = tuple[tuple[tuple[int, int], ...], ...]


def border_runs(geometries: np.ndarray, square: tuple[int, int, int, int]) -> Runs:
    """Per border line of the square (west, east, south, north), the stretches that edges of
    the polygons lying on that line cover, merged, as (from, to) along the line."""
    parts, _ = simple_parts(np.asarray(geometries, dtype=object), POLYGON)
    coords, ring = shapely.get_coordinates(shapely.get_rings(parts), return_index=True)
    a, b = coords[:-1], coords[1:]
    same = ring[:-1] == ring[1:]
    west, south, east, north = square
    found: list[tuple[tuple[int, int], ...]] = []
    for axis, line in ((0, west), (0, east), (1, south), (1, north)):
        on = same & (a[:, axis] == line) & (b[:, axis] == line)
        ends = np.sort(np.column_stack([a[on, 1 - axis], b[on, 1 - axis]]), axis=1)
        merged: list[list[int]] = []
        for lo, hi in sorted((int(p), int(q)) for p, q in ends.tolist()):
            if merged and lo <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], hi)
            else:
                merged.append([lo, hi])
        found.append(tuple((lo, hi) for lo, hi in merged))
    return tuple(found)


def merge_pieces(pieces: np.ndarray, square: tuple[int, int, int, int]) -> Any | None:
    """The pieces of one kind in a tile (valid, on the unit grid) merged by a union at grid 1,
    or None when the union changed the stretches of the border the pieces cover. GEOS snaps a
    point where two pieces cross to the grid, and one lying within half a unit of a border
    line can land on it and change what that side of the seam covers (found with random
    polygons on 2026-11-25); the pieces are then kept unmerged, as the bake keeps the clipped
    polygons when a merge fails. A GEOS error also gives None."""
    try:
        merged = shapely.union_all(pieces, grid_size=GRID_SIZE)
    except GEOSException:
        return None
    if border_runs(np.array([merged], dtype=object), square) != border_runs(pieces, square):
        return None
    return merged


def _piece(layer: AreaPolygons, feature: int, square: tuple[int, int, int, int]) -> Any:
    """One feature clipped to the square and made valid on the unit grid: each outer ring
    clipped and set on the grid, its holes clipped, set on the grid and taken out by a
    difference at grid 1. An empty geometry when nothing of it lies in the square."""
    pieces: list[Any] = []
    outer: Any = None
    holes: list[Any] = []

    def close() -> None:
        if outer is None:
            return
        if holes:
            pieces.append(
                shapely.difference(
                    outer, shapely.union_all(holes, grid_size=GRID_SIZE), grid_size=GRID_SIZE
                )
            )
        else:
            pieces.append(outer)

    for p in range(int(layer.part_offsets[feature]), int(layer.part_offsets[feature + 1])):
        a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
        cx, cy = clip_ring(layer.x[a:b], layer.y[a:b], square)
        polygon = _on_grid(cx, cy) if len(cx) >= 3 else shapely.Polygon()
        if int(layer.roles[p]) == ROLE_OUTER:
            close()
            outer, holes = polygon, []
        elif not shapely.is_empty(polygon):
            holes.append(polygon)
    close()
    kept = [g for g in pieces if not shapely.is_empty(g)]
    if not kept:
        return shapely.Polygon()
    return shapely.union_all(kept, grid_size=GRID_SIZE) if len(kept) > 1 else kept[0]


def _owners(parts: np.ndarray, pieces: np.ndarray, features: list[int]) -> list[set[int]]:
    """Per merged polygon, the input features whose piece lies in it (a point on the surface
    of each piece); a polygon no such point falls in takes the nearest piece's feature."""
    owners: list[set[int]] = [set() for _ in range(len(parts))]
    if len(parts) == 0:
        return owners
    tree = shapely.STRtree(parts)
    hit_piece, hit_part = tree.query(shapely.point_on_surface(pieces), predicate="intersects")
    for piece, part in zip(hit_piece.tolist(), hit_part.tolist(), strict=True):
        owners[part].add(features[piece])
    for n, found in enumerate(owners):
        if not found:
            found.add(features[int(shapely.STRtree(pieces).nearest(parts[n]))])
    return owners


def clip_tile(
    layer: AreaPolygons,
    square: tuple[int, int, int, int],
    tolerance: float,
    by_kind: bool,
) -> TilePolygons:
    """The polygons of a layer in one tile: every feature overlapping the square clipped and
    made valid, the pieces merged (per kind when `by_kind`, otherwise all together as kind 0)
    by a union at grid 1 and split into single polygons, each standing for the smallest id of
    the inputs whose piece lies in it; then the polygon steps with the border protected and
    `tolerance` in units. No polygon of zero area is kept."""
    candidates = layer.overlapping(square)
    groups: dict[int, list[tuple[int, Any]]] = defaultdict(list)
    for f in candidates.tolist():
        piece = _piece(layer, f, square)
        if shapely.is_empty(piece) or shapely.area(piece) == 0.0:
            continue
        groups[int(layer.kind[f]) if by_kind else 0].append((f, piece))
    if not groups:
        return _empty_polygons()
    merged_all: list[Any] = []
    kinds: list[int] = []
    sources: list[list[int]] = []
    unmerged = 0
    for kind in sorted(groups):
        entries = groups[kind]
        pieces = np.array([g for _, g in entries], dtype=object)
        piece_parts, piece_feature = simple_parts(pieces, POLYGON)
        merged = merge_pieces(pieces, square) if len(pieces) > 1 else pieces[0]
        if merged is None:
            unmerged += 1
            parts = piece_parts
            owners = [{entries[int(n)][0]} for n in piece_feature.tolist()]
        else:
            parts, _ = simple_parts(np.array([merged], dtype=object), POLYGON)
            owners = _owners(parts, piece_parts, [entries[int(n)][0] for n in piece_feature])
        keep = shapely.area(parts) > 0
        merged_all += list(parts[keep])
        kinds += [kind] * int(keep.sum())
        sources += [sorted(found) for found, k in zip(owners, keep.tolist(), strict=True) if k]
    if not merged_all:
        return _empty_polygons()
    polygons = np.array(merged_all, dtype=object)
    kept, part_offsets, vertex_offsets, x, y, roles, fell_back = finish_tile_polygons(
        polygons, square, tolerance
    )
    kept_index = np.flatnonzero(kept)
    kept_sources = [sources[n] for n in kept_index.tolist()]
    return TilePolygons(
        kind=np.array(kinds, dtype=np.int64)[kept_index],
        part_offsets=part_offsets,
        vertex_offsets=vertex_offsets,
        x=x,
        y=y,
        roles=roles,
        ids=[min(str(layer.ids[f]) for f in found) for found in kept_sources],
        sources=kept_sources,
        fallbacks=int(fell_back.sum()),
        dropped=int((~kept).sum()),
        unmerged=unmerged,
    )
