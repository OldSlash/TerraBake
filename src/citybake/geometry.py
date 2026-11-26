"""The geometric steps of the bake, on whole arrays of features.

In this order, for every layer: decode WKB, project to local metres, clip to the map box,
simplify with the layer's tolerance (protected vertices kept), round to the coordinate
unit with halves away from zero, clean (repeated vertices, vertices on a straight line),
validate (falling back once to the unsimplified form), and set the winding.

The output is flat arrays: per feature an offset into its parts (rings or line parts), per
part an offset into its vertices, integer x and y in units from the map's south-west
corner, and per part its role (outer or hole; line parts count as outer).
"""

from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, field, replace
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.errors import CitybakeError
from citybake.projection import AreaProjection
from citybake.spans import edge_lengths
from citybake.timing import StepTimer

ROLE_OUTER = 0
ROLE_HOLE = 1

DROP_OUTSIDE = "outside the map box"
DROP_INVALID = "invalid geometry"
DROP_WRONG_TYPE = "wrong geometry type"

POLYGON = 3
MULTIPOLYGON = 6
LINESTRING = 1
MULTILINESTRING = 5
GEOMETRYCOLLECTION = 7


# ------------------------------------------------------------------------ flat arrays


@dataclass
class FlatGeometry:
    """Features as flat arrays. Each offset array has one entry more than its items."""

    source_index: np.ndarray  # int64: the input row of each kept feature
    part_offsets: np.ndarray  # int64: per feature, its first part
    vertex_offsets: np.ndarray  # int64: per part, its first vertex
    x: np.ndarray  # int64: units east of the south-west corner
    y: np.ndarray  # int64: units north of it
    roles: np.ndarray  # uint8 per part: ROLE_OUTER or ROLE_HOLE
    dropped: Counter[str] = field(default_factory=Counter)
    fallbacks: int = 0  # features kept in their unsimplified form
    # lines only: per vertex its position in metres along the line before simplification and
    # rounding (parts in order, nothing between them); None when not known
    along: np.ndarray | None = None

    @property
    def feature_count(self) -> int:
        return len(self.source_index)

    @property
    def part_count(self) -> int:
        return len(self.roles)

    @property
    def vertex_count(self) -> int:
        return len(self.x)


def offsets_from_counts(counts: np.ndarray) -> np.ndarray:
    return np.concatenate([[0], np.cumsum(counts, dtype=np.int64)]).astype(np.int64)


def ranges(starts: np.ndarray, counts: np.ndarray) -> np.ndarray:
    """The concatenation of arange(start, start + count) for each pair."""
    counts = np.asarray(counts, dtype=np.int64)
    total = int(counts.sum())
    if total == 0:
        return np.zeros(0, dtype=np.int64)
    step = np.arange(total, dtype=np.int64) - np.repeat(offsets_from_counts(counts)[:-1], counts)
    return np.repeat(np.asarray(starts, dtype=np.int64), counts) + step


def take_features(geometry: FlatGeometry, order: np.ndarray) -> FlatGeometry:
    """The features at `order`, in that order."""
    order = np.asarray(order, dtype=np.int64)
    part_counts = np.diff(geometry.part_offsets)[order]
    parts = ranges(geometry.part_offsets[:-1][order], part_counts)
    vertex_counts = np.diff(geometry.vertex_offsets)[parts]
    vertices = ranges(geometry.vertex_offsets[:-1][parts], vertex_counts)
    return replace(
        geometry,
        source_index=geometry.source_index[order],
        part_offsets=offsets_from_counts(part_counts),
        vertex_offsets=offsets_from_counts(vertex_counts),
        x=geometry.x[vertices],
        y=geometry.y[vertices],
        roles=geometry.roles[parts],
        dropped=Counter(geometry.dropped),
        along=None if geometry.along is None else geometry.along[vertices],
    )


def line_positions(coords: np.ndarray, offsets: np.ndarray, feature: np.ndarray) -> np.ndarray:
    """Per vertex its position along its line: the running length of the edges before it
    (`ieeemath.norm`, added edge after edge), the parts of one feature (`feature` per part)
    in order with nothing between them."""
    out = np.zeros(len(coords), dtype=np.float64)
    if len(coords) == 0:
        return out
    counts = np.diff(offsets)
    step = np.zeros(len(coords), dtype=np.float64)
    if len(coords) > 1:
        step[1:] = ieeemath.norm(*np.diff(coords, axis=0).T)
    step[offsets[:-1][counts > 0]] = 0.0  # a part's first vertex adds nothing
    part_of = np.repeat(np.arange(len(counts)), counts)
    feature_of = np.asarray(feature, dtype=np.int64)[part_of]
    total = 0.0
    previous = -1
    values = step.tolist()
    features = feature_of.tolist()
    for v, (length, f) in enumerate(zip(values, features, strict=True)):
        if f != previous:
            total = 0.0
            previous = f
        total += length
        out[v] = total
    return out


# ----------------------------------------------------------------------------- rounding


def round_half_away(values: np.ndarray, unit: float) -> np.ndarray:
    """Metres to whole units: the nearest integer, halves away from zero.

    The values are multiplied by 1 / unit rather than divided by the unit: for the units in
    use (0.1, 0.2 and 0.25 m) the reciprocal is an exact integer, so 0.15 m becomes exactly
    1.5 units and rounds to 2. NumPy's own rounding would take halves to the even neighbour.
    """
    if not unit > 0:
        raise CitybakeError(f"the coordinate unit must be positive, not {unit}")
    scaled = np.asarray(values, dtype=np.float64) * (1.0 / unit)
    return (np.sign(scaled) * np.floor(np.abs(scaled) + 0.5)).astype(np.int64)


# --------------------------------------------------------------------- decode, project


DENSIFY_M = 1000.0  # an edge longer than this is divided before projecting
# A degree of latitude is at most 111 700 m and one of longitude at most 111 320 m, so a
# geometry whose bounding box spans less than this in degrees, added over both axes,
# cannot hold an edge longer than DENSIFY_M.
_DEGREES_BELOW_DENSIFY = DENSIFY_M / 111_700.0


def densify_coords(
    coords: np.ndarray, offsets: np.ndarray, max_m: float = DENSIFY_M
) -> tuple[np.ndarray, np.ndarray]:
    """Lines or rings in degrees (one row of lon, lat per vertex; `offsets` the first
    vertex of each, then the end) with every edge whose ellipsoid length exceeds `max_m`
    divided into the fewest equal pieces no longer than `max_m`, the new vertices
    interpolated linearly in longitude and latitude. Returns the coordinates and offsets."""
    n = len(coords)
    if n < 2:
        return coords, offsets
    lengths = edge_lengths(coords[:, 0], coords[:, 1])
    within = np.ones(n - 1, dtype=bool)
    ends = offsets[1:-1] - 1  # the last vertex of each line but the last
    within[ends[(ends >= 0) & (ends < n - 1)]] = False
    long = within & (lengths > max_m)
    if not long.any():
        return coords, offsets
    pieces = np.ones(n, dtype=np.int64)
    pieces[:-1][long] = np.ceil(lengths[long] / max_m).astype(np.int64)
    vertex = np.repeat(np.arange(n), pieces)
    first = np.concatenate([[0], np.cumsum(pieces)[:-1]])
    step = np.arange(len(vertex)) - first[vertex]
    t = step / pieces[vertex]
    after = np.minimum(vertex + 1, n - 1)
    out = coords[vertex] + (coords[after] - coords[vertex]) * t[:, None]
    new_offsets = np.concatenate([[0], np.cumsum(pieces)])[offsets]
    return out, new_offsets


def _densify_line(coords: np.ndarray) -> np.ndarray:
    out, _ = densify_coords(coords, np.array([0, len(coords)], dtype=np.int64))
    return out


def _densify_one(geometry: Any) -> Any:
    kind = int(shapely.get_type_id(geometry))
    if kind == LINESTRING:
        return shapely.linestrings(_densify_line(shapely.get_coordinates(geometry)))
    if kind == POLYGON:
        shell = _densify_line(shapely.get_coordinates(shapely.get_exterior_ring(geometry)))
        holes = [
            _densify_line(shapely.get_coordinates(shapely.get_interior_ring(geometry, k)))
            for k in range(int(shapely.get_num_interior_rings(geometry)))
        ]
        return shapely.Polygon(shell, holes)
    if kind in (MULTILINESTRING, MULTIPOLYGON, GEOMETRYCOLLECTION):
        parts = [_densify_one(part) for part in shapely.get_parts(geometry)]
        if kind == MULTILINESTRING:
            return shapely.MultiLineString(parts)
        if kind == MULTIPOLYGON:
            return shapely.MultiPolygon(parts)
        return shapely.GeometryCollection(parts)
    return geometry


def densify(geometries: np.ndarray) -> np.ndarray:
    """Geometries in degrees with every edge longer than DENSIFY_M divided, in degrees,
    into equal pieces (`densify_coords`). Geometries too small to hold such an edge are
    returned as they are."""
    geometries = np.asarray(geometries, dtype=object)
    if len(geometries) == 0:
        return geometries
    bounds = shapely.bounds(geometries)
    spread = (bounds[:, 2] - bounds[:, 0]) + (bounds[:, 3] - bounds[:, 1])
    candidates = np.flatnonzero(spread >= _DEGREES_BELOW_DENSIFY)
    if len(candidates) == 0:
        return geometries
    out = geometries.copy()
    for i in candidates.tolist():
        out[i] = _densify_one(geometries[i])
    return out


def project(geometries: np.ndarray, projection: AreaProjection) -> np.ndarray:
    """Geometries in degrees to the area's metres: long edges densified, then projected."""
    return shapely.transform(densify(geometries), projection.forward_coords)


def decode_and_project(wkb: np.ndarray | list[bytes], projection: AreaProjection) -> np.ndarray:
    """WKB in degrees to Shapely geometries in the area's metres."""
    geometries = shapely.from_wkb(np.asarray(wkb, dtype=object))
    return project(geometries, projection)


# ----------------------------------------------------------------------------- clipping


def map_extent(projection: AreaProjection) -> shapely.Polygon:
    """The area's extent in metres, as a polygon."""
    return shapely.box(*projection.extent)


def inside_by_box_centre(geometries: np.ndarray, projection: AreaProjection) -> np.ndarray:
    """True where the centre of a feature's bounding box lies inside the area's extent or
    on its edge."""
    if len(geometries) == 0:
        return np.zeros(0, dtype=bool)
    west, south, east, north = projection.extent
    bounds = shapely.bounds(geometries)
    cx = (bounds[:, 0] + bounds[:, 2]) / 2
    cy = (bounds[:, 1] + bounds[:, 3]) / 2
    return (cx >= west) & (cx <= east) & (cy >= south) & (cy <= north)


def clip_to_extent(geometries: np.ndarray, projection: AreaProjection) -> np.ndarray:
    """Lines cut at the area's extent, polygons intersected with it."""
    return shapely.intersection(geometries, map_extent(projection))


def simple_parts(geometries: np.ndarray, type_id: int) -> tuple[np.ndarray, np.ndarray]:
    """The non-empty single parts of the given type (Polygon or LineString) of each
    geometry, through multi-geometries and collections, and the feature of each part."""
    parts, feature = shapely.get_parts(geometries, return_index=True)
    while True:
        nested = np.isin(shapely.get_type_id(parts), (4, 5, 6, 7))
        if not nested.any():
            break
        inner, inner_index = shapely.get_parts(parts[nested], return_index=True)
        flat_feature = feature[nested][inner_index]
        parts = np.concatenate([parts[~nested], inner])
        feature = np.concatenate([feature[~nested], flat_feature])
        order = np.argsort(feature, kind="stable")
        parts, feature = parts[order], feature[order]
    keep = (shapely.get_type_id(parts) == type_id) & ~shapely.is_empty(parts)
    return parts[keep], feature[keep]


# ------------------------------------------------------------------------ simplification


def simplify_protected(coords: np.ndarray, protected: np.ndarray, tolerance: float) -> np.ndarray:
    """Douglas-Peucker on the stretches between protected vertices of one line.

    Every protected vertex ends a stretch, so it is kept; so are both ends of the line.
    Returns the mask of the input vertices that are kept.
    """
    keep = np.zeros(len(coords), dtype=bool)
    if len(coords) == 0:
        return keep
    cuts = np.unique(np.concatenate([[0], np.flatnonzero(protected), [len(coords) - 1]]))
    keep[cuts] = True
    if tolerance <= 0:
        keep[:] = True
        return keep
    for start, end in zip(cuts[:-1], cuts[1:], strict=True):
        if end - start < 2:
            continue
        stretch = coords[start : end + 1]
        simplified = shapely.get_coordinates(
            shapely.simplify(shapely.linestrings(stretch), tolerance, preserve_topology=False)
        )
        # Douglas-Peucker keeps a subset of the input vertices, in order
        position = 0
        for point in simplified[1:-1]:
            while not (stretch[position] == point).all():
                position += 1
            keep[start + position] = True
    return keep


# ------------------------------------------------------------------- to flat coordinates


def polygon_rings(
    parts: np.ndarray, part_feature: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Polygons to (feature of each ring, role of each ring, ring vertex offsets,
    coordinates), the closing vertex of every ring removed. The first ring of a polygon is
    its outer ring, the others its holes."""
    rings, ring_part = shapely.get_rings(parts, return_index=True)
    first = np.ones(len(rings), dtype=bool)
    first[1:] = ring_part[1:] != ring_part[:-1]
    roles = np.where(first, ROLE_OUTER, ROLE_HOLE).astype(np.uint8)
    coords, coord_ring = shapely.get_coordinates(rings, return_index=True)
    counts = np.bincount(coord_ring, minlength=len(rings)).astype(np.int64)
    closing = (np.cumsum(counts) - 1)[counts > 0]
    keep = np.ones(len(coords), dtype=bool)
    keep[closing] = False
    return (
        part_feature[ring_part],
        roles,
        offsets_from_counts(np.maximum(counts - 1, 0)),
        coords[keep],
    )


def line_parts(parts: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """LineStrings to (part vertex offsets, coordinates)."""
    coords, coord_part = shapely.get_coordinates(parts, return_index=True)
    counts = np.bincount(coord_part, minlength=len(parts)).astype(np.int64)
    return offsets_from_counts(counts), coords


# ------------------------------------------------------------------------------ cleaning


def neighbours(offsets: np.ndarray, closed: bool) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Previous and next vertex of each vertex within its part, and the part of each vertex.

    On a ring the first and last vertex are neighbours; on a line each end is its own
    neighbour on the open side.
    """
    counts = np.diff(offsets)
    part = np.repeat(np.arange(len(counts), dtype=np.int64), counts)
    index = np.arange(int(offsets[-1]), dtype=np.int64)
    start = offsets[:-1][part]
    end = offsets[1:][part] - 1
    if closed:
        prev = np.where(index == start, end, index - 1)
        nxt = np.where(index == end, start, index + 1)
    else:
        prev = np.where(index == start, index, index - 1)
        nxt = np.where(index == end, index, index + 1)
    return prev, nxt, part


def clean(
    x: np.ndarray,
    y: np.ndarray,
    offsets: np.ndarray,
    closed: bool,
    protected: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Remove repeated vertices and vertices on a straight line, except protected ones.

    On a ring a vertex whose two edges lie on one line is removed whether the ring runs on
    through it or turns back (a spike). On a line only a vertex the line runs straight
    through is removed, never an end. A pass never removes two neighbours; passes repeat
    until nothing changes. Returns x, y, offsets and the protected mask.
    """
    x, y, offsets, protected, _ = clean_with_index(x, y, offsets, closed, protected)
    return x, y, offsets, protected


def clean_with_index(
    x: np.ndarray,
    y: np.ndarray,
    offsets: np.ndarray,
    closed: bool,
    protected: np.ndarray | None = None,
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """`clean`, also returning the input index of every vertex kept. On a line a vertex
    equal to its next one is removed too, so that a repeated vertex next to a protected
    end goes rather than staying as an edge of no length."""
    parts = len(offsets) - 1
    if protected is None:
        protected = np.zeros(len(x), dtype=bool)
    kept_index = np.arange(len(x), dtype=np.int64)
    while True:
        prev, nxt, part = neighbours(offsets, closed)
        index = np.arange(len(x), dtype=np.int64)
        remove = (x == x[prev]) & (y == y[prev]) & (prev != index) & ~protected
        if not closed:
            remove |= (x == x[nxt]) & (y == y[nxt]) & (nxt != index) & ~protected
            remove &= ~(remove[prev] & (prev != index))
        if not remove.any():
            ax, ay = x - x[prev], y - y[prev]
            bx, by = x[nxt] - x, y[nxt] - y
            remove = ((ax * by - ay * bx) == 0) & ~protected
            if closed:
                remove &= np.diff(offsets)[part] > 3
            else:
                remove &= ((ax * bx + ay * by) > 0) & (prev != index) & (nxt != index)
            # of two marked neighbours keep the second for the next pass
            remove &= ~(remove[prev] & (prev != index))
        if not remove.any():
            return x, y, offsets, protected, kept_index
        keep = ~remove
        offsets = offsets_from_counts(np.bincount(part[keep], minlength=parts))
        x, y, protected, kept_index = x[keep], y[keep], protected[keep], kept_index[keep]


# ---------------------------------------------------------------------------- validation


def ring_twice_area(x: np.ndarray, y: np.ndarray, offsets: np.ndarray) -> np.ndarray:
    """Twice the signed area of each ring, exact in integers; counter-clockwise is positive."""
    out = np.zeros(len(offsets) - 1, dtype=np.int64)
    if len(x):
        _, nxt, part = neighbours(offsets, closed=True)
        np.add.at(out, part, x * y[nxt] - x[nxt] * y)
    return out


def closed_ring_coords(
    x: np.ndarray, y: np.ndarray, offsets: np.ndarray, rings: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """Coordinates of the chosen rings with the first vertex repeated at the end, and the
    ring of each coordinate, for building Shapely rings."""
    counts = np.diff(offsets)[rings]
    closed_offsets = offsets_from_counts(counts + 1)
    ring_id = np.repeat(np.arange(len(rings), dtype=np.int64), counts + 1)
    position = np.arange(int(closed_offsets[-1]), dtype=np.int64) - closed_offsets[:-1][ring_id]
    position = np.where(position == counts[ring_id], 0, position)
    source = offsets[:-1][rings][ring_id] + position
    return np.column_stack([x[source], y[source]]).astype(np.float64), ring_id


def rings_valid(x: np.ndarray, y: np.ndarray, offsets: np.ndarray) -> np.ndarray:
    """Per ring: at least three distinct vertices, a non-zero area and no self-crossing."""
    counts = np.diff(offsets)
    valid = (counts >= 3) & (ring_twice_area(x, y, offsets) != 0)
    candidates = np.flatnonzero(valid)
    if len(candidates):
        coords, ring_id = closed_ring_coords(x, y, offsets, candidates)
        valid[candidates] = shapely.is_simple(shapely.linearrings(coords, indices=ring_id))
    return valid


def set_winding(
    x: np.ndarray, y: np.ndarray, offsets: np.ndarray, roles: np.ndarray
) -> tuple[np.ndarray, np.ndarray]:
    """Outer rings counter-clockwise, holes clockwise: reverse the rings that run wrong,
    keeping each ring's first vertex in place."""
    area = ring_twice_area(x, y, offsets)
    wrong = np.where(roles == ROLE_OUTER, area < 0, area > 0)
    if not wrong.any():
        return x, y
    _, _, part = neighbours(offsets, closed=True)
    index = np.arange(len(x), dtype=np.int64)
    start = offsets[:-1][part]
    end = offsets[1:][part] - 1
    mirrored = np.where(index == start, index, start + end + 1 - index)
    source = np.where(wrong[part], mirrored, index)
    return x[source], y[source]


# ------------------------------------------------------------------------------ pipelines


@dataclass
class _Form:
    """One form (simplified or not) of every feature, as rounded, cleaned flat arrays."""

    part_feature: np.ndarray
    roles: np.ndarray
    offsets: np.ndarray
    x: np.ndarray
    y: np.ndarray
    part_ok: np.ndarray


def _polygon_form(
    parts: np.ndarray, part_feature: np.ndarray, unit: float, timer: StepTimer
) -> _Form:
    with timer.step("round"):
        ring_feature, roles, offsets, coords = polygon_rings(parts, part_feature)
        x = round_half_away(coords[:, 0], unit)
        y = round_half_away(coords[:, 1], unit)
    with timer.step("clean"):
        x, y, offsets, _ = clean(x, y, offsets, closed=True)
    with timer.step("validate"):
        valid = rings_valid(x, y, offsets)
    return _Form(ring_feature, roles, offsets, x, y, valid)


def _line_form(parts: np.ndarray, part_feature: np.ndarray, unit: float) -> _Form:
    offsets, coords = line_parts(parts)
    x = round_half_away(coords[:, 0], unit)
    y = round_half_away(coords[:, 1], unit)
    x, y, offsets, _ = clean(x, y, offsets, closed=False)
    ok = np.diff(offsets) >= 2
    roles = np.zeros(len(part_feature), dtype=np.uint8)
    return _Form(part_feature, roles, offsets, x, y, ok)


def _feature_ok(form: _Form, features: int, polygons: bool) -> np.ndarray:
    """A polygon feature is valid when all its rings are and it has an outer ring; a line
    feature when at least one part is (failed parts are left out)."""
    total = np.bincount(form.part_feature, minlength=features)
    good = np.bincount(form.part_feature, weights=form.part_ok, minlength=features)
    if polygons:
        outer = np.bincount(
            form.part_feature, weights=(form.roles == ROLE_OUTER) & form.part_ok, minlength=features
        )
        return (total > 0) & (good == total) & (outer > 0)
    return good > 0


def _assemble(
    forms: list[_Form], choice: np.ndarray, kept: np.ndarray, source: np.ndarray
) -> FlatGeometry:
    """Take, for each kept feature, its parts from the chosen form, in feature order."""
    rings: list[np.ndarray] = []
    form_of: list[np.ndarray] = []
    for number, form in enumerate(forms):
        selected = np.flatnonzero(
            kept[form.part_feature] & (choice[form.part_feature] == number) & form.part_ok
        )
        rings.append(selected)
        form_of.append(np.full(len(selected), number))
    feature = np.concatenate([forms[n].part_feature[r] for n, r in enumerate(rings)])
    order = np.argsort(feature, kind="stable")
    part_feature = feature[order]
    part_x: list[np.ndarray] = []
    part_y: list[np.ndarray] = []
    roles: list[np.ndarray] = []
    counts: list[np.ndarray] = []
    for n, r in enumerate(rings):
        f = forms[n]
        c = np.diff(f.offsets)[r]
        v = ranges(f.offsets[:-1][r], c)
        part_x.append(f.x[v])
        part_y.append(f.y[v])
        roles.append(f.roles[r])
        counts.append(c)
    all_counts = np.concatenate(counts)
    all_offsets = offsets_from_counts(all_counts)
    vertex_order = ranges(all_offsets[:-1][order], all_counts[order])
    x = np.concatenate(part_x)[vertex_order]
    y = np.concatenate(part_y)[vertex_order]
    kept_features = np.flatnonzero(kept)
    parts_per_feature = np.bincount(part_feature, minlength=len(kept))[kept_features]
    return FlatGeometry(
        source_index=source[kept_features],
        part_offsets=offsets_from_counts(parts_per_feature),
        vertex_offsets=offsets_from_counts(all_counts[order]),
        x=x,
        y=y,
        roles=np.concatenate(roles)[order].astype(np.uint8),
    )


def finish_polygons(
    parts: np.ndarray,
    part_feature: np.ndarray,
    features: int,
    unit: float,
    tolerance: float,
    timer: StepTimer | None = None,
) -> tuple[FlatGeometry, np.ndarray, np.ndarray]:
    """Single polygons (in metres) of `features` features through simplify, round, clean,
    validate (with the unsimplified fallback) and wind.

    Returns the flat geometry, whose `source_index` is the feature number, the features
    kept, and the features kept in their unsimplified form.
    """
    timer = timer or StepTimer()
    with timer.step("simplify"):
        simplified = (
            shapely.simplify(parts, tolerance, preserve_topology=False) if tolerance > 0 else parts
        )
        kept_simplified = ~shapely.is_empty(simplified)
    forms = [
        _polygon_form(simplified[kept_simplified], part_feature[kept_simplified], unit, timer),
        _polygon_form(parts, part_feature, unit, timer),
    ]
    with timer.step("validate"):
        ok_s = _feature_ok(forms[0], features, polygons=True)
        # a feature whose simplified form lost a part is not valid in that form
        parts_s = np.bincount(part_feature[kept_simplified], minlength=features)
        parts_o = np.bincount(part_feature, minlength=features)
        ok_s &= parts_s == parts_o
        ok_o = _feature_ok(forms[1], features, polygons=True)
        choice = np.where(ok_s, 0, 1)
        kept = ok_s | ok_o
        result = _assemble(forms, choice, kept, np.arange(features, dtype=np.int64))
    with timer.step("wind"):
        result.x, result.y = set_winding(result.x, result.y, result.vertex_offsets, result.roles)
    return result, kept, kept & ~ok_s


def bake_polygons(
    wkb: np.ndarray | list[bytes],
    projection: AreaProjection,
    unit: float,
    tolerance: float,
    whole: bool,
    timer: StepTimer | None = None,
) -> FlatGeometry:
    """Polygons through every step. `whole`: keep a feature whole when its bounding-box
    centre is inside the map box (buildings); otherwise intersect it with the box."""
    timer = timer or StepTimer()
    dropped: Counter[str] = Counter()
    with timer.step("decode"):
        decoded = shapely.from_wkb(np.asarray(wkb, dtype=object))
    with timer.step("project"):
        geometries = project(decoded, projection)
    with timer.step("clip"):
        types = shapely.get_type_id(geometries)
        right_type = np.isin(types, (POLYGON, MULTIPOLYGON))
        dropped[DROP_WRONG_TYPE] += int((~right_type).sum())
        if whole:
            inside = right_type & inside_by_box_centre(geometries, projection)
            dropped[DROP_OUTSIDE] += int((right_type & ~inside).sum())
        else:
            geometries = np.where(right_type, clip_to_extent(geometries, projection), geometries)
            inside = right_type & ~shapely.is_empty(geometries)
            dropped[DROP_OUTSIDE] += int((right_type & ~inside).sum())
        candidates = np.flatnonzero(inside)
        parts, part_feature = simple_parts(geometries[candidates], POLYGON)
        has_parts = np.bincount(part_feature, minlength=len(candidates)) > 0
        if whole is False:
            # clipping can leave only lines or points of a feature
            dropped[DROP_OUTSIDE] += int((~has_parts).sum())
    result, kept, fallback = finish_polygons(
        parts, part_feature, len(candidates), unit, tolerance, timer
    )
    dropped[DROP_INVALID] += int((has_parts & ~kept).sum())
    result.source_index = candidates[result.source_index]
    result.dropped = dropped
    result.fallbacks = int(fallback.sum())
    return result


def bake_lines(
    wkb: np.ndarray | list[bytes],
    projection: AreaProjection,
    unit: float,
    tolerance: float,
) -> FlatGeometry:
    """Lines through every step: cut at the map box, simplified, rounded, cleaned. A line
    that leaves the box and comes back is one feature with several parts."""
    dropped: Counter[str] = Counter()
    geometries = decode_and_project(wkb, projection)
    types = shapely.get_type_id(geometries)
    right_type = np.isin(types, (LINESTRING, MULTILINESTRING))
    dropped[DROP_WRONG_TYPE] += int((~right_type).sum())
    candidates = np.flatnonzero(right_type)
    clipped = clip_to_extent(geometries[candidates], projection)
    parts, part_feature = simple_parts(clipped, LINESTRING)
    features = len(candidates)
    has_parts = np.bincount(part_feature, minlength=features) > 0
    dropped[DROP_OUTSIDE] += int((~has_parts).sum())
    simplified = (
        shapely.simplify(parts, tolerance, preserve_topology=False) if tolerance > 0 else parts
    )
    forms = [_line_form(simplified, part_feature, unit), _line_form(parts, part_feature, unit)]
    ok_s = _feature_ok(forms[0], features, polygons=False)
    ok_o = _feature_ok(forms[1], features, polygons=False)
    choice = np.where(ok_s, 0, 1)
    kept = ok_s | ok_o
    dropped[DROP_INVALID] += int((has_parts & ~kept).sum())
    result = _assemble(forms, choice, kept, candidates)
    result.dropped = dropped
    result.fallbacks = int((kept & ~ok_s).sum())
    return result
