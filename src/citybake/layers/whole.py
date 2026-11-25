"""Whole features for the tiles (`citybake.tiles`): lines simplified, rounded and cleaned
whole; polygons repaired, rounded at full detail and cleaned, unsimplified; and the figures
of the polygons a tile holds.

Lines: each part of a line (a LineString, or each part of a MultiLineString) is simplified
with the layer's tolerance, rounded to the unit with halves away from zero and cleaned
(repeated vertices and vertices on a straight line removed); a part left with fewer than two
distinct vertices is left out, and a line whose simplified form loses every part falls back
to its unsimplified form. A line with no part left is invalid.

Polygons: an invalid polygon is repaired with GEOS's `make_valid` in metres; each polygon
part is rounded at full detail and cleaned as a closed ring; a ring left with fewer than three
vertices or no area is left out, and an outer ring left out takes its holes with it. A feature
with no outer ring left is invalid. Rings may still touch or cross themselves after rounding:
the clip of each tile makes every piece valid on the unit grid.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.figures import Area
from citybake.geometry import (
    LINESTRING,
    MULTILINESTRING,
    POLYGON,
    ROLE_HOLE,
    ROLE_OUTER,
    FlatGeometry,
    clean,
    clean_with_index,
    line_parts,
    line_positions,
    offsets_from_counts,
    ranges,
    ring_twice_area,
    round_half_away,
    simple_parts,
)
from citybake.timing import StepTimer
from citymap import LayerArrays


def _empty() -> FlatGeometry:
    zero = np.zeros(0, dtype=np.int64)
    return FlatGeometry(
        source_index=zero,
        part_offsets=np.zeros(1, dtype=np.int64),
        vertex_offsets=np.zeros(1, dtype=np.int64),
        x=zero,
        y=zero,
        roles=np.zeros(0, dtype=np.uint8),
    )


@dataclass
class _LineForm:
    x: np.ndarray
    y: np.ndarray
    offsets: np.ndarray
    ok: np.ndarray  # per part: at least two distinct vertices
    source: np.ndarray  # per vertex: its vertex among the unsimplified parts


def _line_form(
    offsets: np.ndarray, coords: np.ndarray, source: np.ndarray, unit: float
) -> _LineForm:
    x = round_half_away(coords[:, 0], unit)
    y = round_half_away(coords[:, 1], unit)
    x, y, offsets, _, kept = clean_with_index(x, y, offsets, closed=False)
    return _LineForm(x, y, offsets, np.diff(offsets) >= 2, source[kept])


def _simplified_parts(
    parts: np.ndarray, offsets: np.ndarray, coords: np.ndarray, tolerance: float
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The parts simplified with the tolerance: vertex offsets, coordinates and per vertex its
    vertex among the unsimplified parts (each vertex carries its number as Z, which the
    simplifier keeps)."""
    count = len(coords)
    if tolerance <= 0:
        return offsets, coords, np.arange(count, dtype=np.int64)
    xyz = np.column_stack([coords[:, :2], np.arange(count, dtype=np.float64)])
    lines = shapely.linestrings(xyz, indices=np.repeat(np.arange(len(parts)), np.diff(offsets)))
    simplified = shapely.simplify(lines, tolerance, preserve_topology=False)
    out, part = shapely.get_coordinates(simplified, include_z=True, return_index=True)
    counts = np.bincount(part, minlength=len(parts)).astype(np.int64)
    return offsets_from_counts(counts), out[:, :2], out[:, 2].astype(np.int64)


@dataclass
class WholeLines:
    """Lines finished whole: the geometry (`source_index` the input number of each kept
    line), and per input whether it had a line type, whether it was kept and whether it was
    kept unsimplified."""

    geometry: FlatGeometry
    right_type: np.ndarray
    kept: np.ndarray
    fallback: np.ndarray


def whole_lines(
    geometries: np.ndarray, unit: float, tolerance: float, timer: StepTimer | None = None
) -> WholeLines:
    """Projected lines (LineString or MultiLineString, one per input) finished whole."""
    timer = timer or StepTimer()
    count = len(geometries)
    types = shapely.get_type_id(geometries) if count else np.zeros(0, dtype=np.int64)
    right_type = np.isin(types, (LINESTRING, MULTILINESTRING))
    candidates = np.flatnonzero(right_type)
    kept = np.zeros(count, dtype=bool)
    fallback = np.zeros(count, dtype=bool)
    if len(candidates) == 0:
        return WholeLines(_empty(), right_type, kept, fallback)
    parts, part_feature = simple_parts(geometries[candidates], LINESTRING)
    if len(parts) == 0:
        return WholeLines(_empty(), right_type, kept, fallback)
    plain_offsets, plain_coords = line_parts(parts)
    along = line_positions(plain_coords, plain_offsets, part_feature)
    with timer.step("simplify"):
        simple = _simplified_parts(parts, plain_offsets, plain_coords, tolerance)
    with timer.step("round"):
        forms = [
            _line_form(*simple, unit),
            _line_form(plain_offsets, plain_coords, np.arange(len(plain_coords)), unit),
        ]
    with timer.step("validate"):
        features = len(candidates)
        good_s = np.bincount(part_feature, weights=forms[0].ok, minlength=features) > 0
        good_o = np.bincount(part_feature, weights=forms[1].ok, minlength=features) > 0
        choice = np.where(good_s, 0, 1)
        keep = good_s | good_o
        part_choice = choice[part_feature]
        use = keep[part_feature] & np.where(part_choice == 0, forms[0].ok, forms[1].ok)
        shift = len(forms[0].x)
        all_x = np.concatenate([forms[0].x, forms[1].x])
        all_y = np.concatenate([forms[0].y, forms[1].y])
        all_source = np.concatenate([forms[0].source, forms[1].source])
        starts = np.where(part_choice == 0, forms[0].offsets[:-1], forms[1].offsets[:-1] + shift)
        sizes = np.where(part_choice == 0, np.diff(forms[0].offsets), np.diff(forms[1].offsets))
        chosen = np.flatnonzero(use)
        gathered = ranges(starts[chosen], sizes[chosen])
        parts_per_feature = np.bincount(part_feature[chosen], minlength=features)
        kept_features = np.flatnonzero(keep)
    geometry = FlatGeometry(
        source_index=candidates[kept_features],
        part_offsets=offsets_from_counts(parts_per_feature[kept_features]),
        vertex_offsets=offsets_from_counts(sizes[chosen].astype(np.int64)),
        x=all_x[gathered].astype(np.int64),
        y=all_y[gathered].astype(np.int64),
        roles=np.zeros(len(chosen), dtype=np.uint8),
        along=along[all_source[gathered]],
    )
    kept[candidates[keep]] = True
    fallback[candidates[keep & ~good_s]] = True
    geometry.fallbacks = int(fallback.sum())
    return WholeLines(geometry, right_type, kept, fallback)


@dataclass
class WholePolygons:
    """Polygons repaired and rounded whole: the geometry (`source_index` the input number of
    each kept polygon; per part its role, outer rings each followed by their holes), and per
    input whether it was repaired and whether it was kept."""

    geometry: FlatGeometry
    repaired: np.ndarray
    kept: np.ndarray


def whole_polygons(
    geometries: np.ndarray, unit: float, timer: StepTimer | None = None
) -> WholePolygons:
    """Projected polygons (Polygon or MultiPolygon, one per input), repaired where invalid,
    rounded at full detail and cleaned."""
    timer = timer or StepTimer()
    count = len(geometries)
    kept = np.zeros(count, dtype=bool)
    if count == 0:
        return WholePolygons(_empty(), np.zeros(0, dtype=bool), kept)
    with timer.step("repair"):
        valid = np.asarray(shapely.is_valid(geometries), dtype=bool)
        repaired = ~valid
        fixed = geometries.copy()
        if repaired.any():
            fixed[repaired] = shapely.make_valid(fixed[repaired])
        parts, part_feature = simple_parts(fixed, POLYGON)
    if len(parts) == 0:
        return WholePolygons(_empty(), repaired, kept)
    with timer.step("round"):
        rings, ring_part = shapely.get_rings(parts, return_index=True)
        first = np.ones(len(rings), dtype=bool)
        first[1:] = ring_part[1:] != ring_part[:-1]
        roles = np.where(first, ROLE_OUTER, ROLE_HOLE).astype(np.uint8)
        coords, coord_ring = shapely.get_coordinates(rings, return_index=True)
        sizes = np.bincount(coord_ring, minlength=len(rings)).astype(np.int64)
        closing = (np.cumsum(sizes) - 1)[sizes > 0]
        keep_vertex = np.ones(len(coords), dtype=bool)
        keep_vertex[closing] = False
        offsets = offsets_from_counts(np.maximum(sizes - 1, 0))
        x = round_half_away(coords[keep_vertex, 0], unit)
        y = round_half_away(coords[keep_vertex, 1], unit)
    with timer.step("clean"):
        x, y, offsets, _ = clean(x, y, offsets, closed=True)
    with timer.step("validate"):
        ring_ok = (np.diff(offsets) >= 3) & (ring_twice_area(x, y, offsets) != 0)
        # a polygon part whose outer ring is gone loses its holes too
        outer_ok = np.zeros(len(parts), dtype=bool)
        outer_ok[ring_part[first]] = ring_ok[first]
        use = ring_ok & outer_ok[ring_part]
        ring_feature = part_feature[ring_part]
        has_outer = (
            np.bincount(ring_feature[use & first], minlength=len(fixed)) > 0
            if use.any()
            else np.zeros(len(fixed), dtype=bool)
        )
        chosen = np.flatnonzero(use)
        gathered = ranges(offsets[:-1][chosen], np.diff(offsets)[chosen])
        rings_per_feature = np.bincount(ring_feature[chosen], minlength=len(fixed))
        kept_features = np.flatnonzero(has_outer)
    geometry = FlatGeometry(
        source_index=kept_features.astype(np.int64),
        part_offsets=offsets_from_counts(rings_per_feature[kept_features].astype(np.int64)),
        vertex_offsets=offsets_from_counts(np.diff(offsets)[chosen].astype(np.int64)),
        x=x[gathered].astype(np.int64),
        y=y[gathered].astype(np.int64),
        roles=roles[chosen],
    )
    kept[kept_features] = True
    return WholePolygons(geometry, repaired, kept)


def twice_areas(geometry: FlatGeometry) -> np.ndarray:
    """Per feature, twice its area in square units (outer rings less holes), exact."""
    if geometry.feature_count == 0:
        return np.zeros(0, dtype=np.int64)
    ring = np.abs(ring_twice_area(geometry.x, geometry.y, geometry.vertex_offsets))
    signed = np.where(geometry.roles == ROLE_HOLE, -ring, ring)
    part_feature = np.repeat(
        np.arange(geometry.feature_count, dtype=np.int64), np.diff(geometry.part_offsets)
    )
    return np.bincount(part_feature, weights=signed, minlength=geometry.feature_count).astype(
        np.int64
    )


def _layer_geometry(layer: LayerArrays) -> FlatGeometry:
    return FlatGeometry(
        source_index=np.arange(layer.feature_count, dtype=np.int64),
        part_offsets=np.asarray(layer.part_offsets, dtype=np.int64),
        vertex_offsets=np.asarray(layer.vertex_offsets, dtype=np.int64),
        x=np.asarray(layer.x, dtype=np.int64),
        y=np.asarray(layer.y, dtype=np.int64),
        roles=np.asarray(layer.roles, dtype=np.uint8),
    )


def perimeter_m(geometry: FlatGeometry, unit: float) -> float:
    """The length of every ring of the features, in metres."""
    if geometry.vertex_count == 0:
        return 0.0
    x = geometry.x.astype(np.int64)
    y = geometry.y.astype(np.int64)
    counts = np.diff(geometry.vertex_offsets)
    following = np.arange(len(x), dtype=np.int64) + 1
    last = geometry.vertex_offsets[1:] - 1
    following[last[counts > 0]] = geometry.vertex_offsets[:-1][counts > 0]
    lengths = ieeemath.norm(
        (x[following] - x).astype(np.float64), (y[following] - y).astype(np.float64)
    )
    return float(lengths.sum()) * unit


def polygon_tile_figures(
    layer: LayerArrays, unit: float, kinds: dict[int, str] | None = None
) -> dict[str, Any]:
    """The figures of one polygon layer of one tile: polygons, holes, polygons with holes,
    twice their area in square units and their perimeter in metres; per kind when `kinds`
    names them."""
    geometry = _layer_geometry(layer)
    areas = twice_areas(geometry)
    holes = np.bincount(
        np.repeat(np.arange(geometry.feature_count), np.diff(geometry.part_offsets)),
        weights=geometry.roles == ROLE_HOLE,
        minlength=geometry.feature_count,
    )
    out: dict[str, Any] = {
        "polygons": geometry.feature_count,
        "holes": int(holes.sum()),
        "with_holes": int((holes > 0).sum()),
        "area_km2_in_tiles": Area(int(areas.sum()), unit),
        "perimeter_km_in_tiles": perimeter_m(geometry, unit) / 1000.0,
    }
    if kinds is not None:
        kind = np.asarray(layer.kind, dtype=np.int64)
        out["by_kind"] = {
            kinds[code]: {
                "polygons": int((kind == code).sum()),
                "area_km2_in_tiles": Area(int(areas[kind == code].sum()), unit),
            }
            for code in sorted(set(kind.tolist()))
        }
    return out
