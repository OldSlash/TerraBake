"""The water layers: Overture water to the city file's `water_areas` and `water_lines`.

Dropped: features of subtype `physical` (they exist for labels and overlap the real
water) and points. Polygons are projected, intersected with the map box, repaired when
invalid, and merged into one set, so that pieces meeting at seams become one polygon and
islands stay holes; the set is split into one feature per polygon and passes the
polygon steps (simplify, round, clean, validate with the unsimplified fallback, wind). A
merge that fails keeps the clipped polygons unmerged and is counted. Lines are clipped,
simplified and stored with the kind of their class.
"""

from __future__ import annotations

import math
from collections import Counter
from dataclasses import dataclass
from typing import Any

import numpy as np
import shapely
from shapely.errors import GEOSException

from citybake.geometry import (
    DROP_INVALID,
    DROP_OUTSIDE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    bake_lines,
    clip_to_extent,
    finish_polygons,
    map_extent,
    project,
    simple_parts,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap.schema import WATER_LINE_KINDS

RAW_TYPE = "water"
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "sources")
TOLERANCE_KEY = "water"

DROP_LABEL = "label only"
DROP_POINT = "point"
DROP_LINE = "line (in water_lines)"
DROP_POLYGON = "polygon (in water_areas)"
DROP_WRONG_TYPE = "wrong geometry type"

KIND_CODES = {name: code for code, name in WATER_LINE_KINDS.items()}
# Overture water classes of lines to the format's kind codes; a class not listed is 0
LINE_KIND_BY_CLASS: dict[str, int] = {
    "river": KIND_CODES["river"],
    "stream": KIND_CODES["stream"],
    "canal": KIND_CODES["canal"],
    "drain": KIND_CODES["drain"],
    "ditch": KIND_CODES["ditch"],
    "fish_pass": KIND_CODES["other"],
    "tidal_channel": KIND_CODES["other"],
}

_union_all = shapely.union_all  # replaced in tests to force a failed merge


def line_kind(name: object) -> int:
    return LINE_KIND_BY_CLASS.get(name, 0) if isinstance(name, str) else 0


def _types(raw: RawLayer) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Decoded geometries, the label-only mask and the geometry type of each row."""
    geometries = shapely.from_wkb(raw.column("geometry_wkb"))
    label = raw.text("subtype") == "physical"
    return geometries, label, shapely.get_type_id(geometries)


def merge(clipped: np.ndarray) -> tuple[np.ndarray, bool]:
    """All clipped polygons merged and split into single polygons; on a geometry error,
    the clipped polygons themselves. Returns the polygons and whether the merge failed."""
    try:
        merged = _union_all(clipped)
    except GEOSException:
        parts, _ = simple_parts(clipped, POLYGON)
        return parts, True
    parts, _ = simple_parts(np.array([merged], dtype=object), POLYGON)
    return parts, False


@dataclass
class Merged:
    """Polygons of one set after clipping, repair and merging: the single polygons, the
    input row standing for each, the input rows that went in, and the figures."""

    polygons: np.ndarray
    owner: np.ndarray
    rows: np.ndarray
    outside: int
    repaired: int
    pieces: int
    failed: bool
    area_in: float
    area_clipped: float
    area_merged: float


def merge_in_box(
    polygons: np.ndarray, rows: np.ndarray, projection: AreaProjection, timer: StepTimer
) -> Merged:
    """Projected polygons repaired when invalid, intersected with the map box, merged into
    one set and split into single polygons. Each output polygon is credited to the inputs
    inside it; the first of them (in row order) stands for it in ids and order."""
    with timer.step("clip"):
        valid = shapely.is_valid(polygons)
        repaired = int((~valid).sum())
        candidates = polygons.copy()
        candidates[~valid] = shapely.make_valid(candidates[~valid])
        area_in = math.fsum(shapely.area(candidates).tolist()) if len(candidates) else 0.0
        clipped = clip_to_extent(candidates, projection)
        # keep only the polygon parts of what clipping left
        parts, part_row = simple_parts(clipped, POLYGON)
        has_area = np.bincount(part_row, weights=shapely.area(parts), minlength=len(rows)) > 0
        outside = int((~has_area).sum())
        rows = rows[has_area]
        pieces = np.array(
            [shapely.multipolygons(parts[part_row == i]) for i in np.flatnonzero(has_area)],
            dtype=object,
        )
        area_clipped = math.fsum(shapely.area(pieces).tolist()) if len(pieces) else 0.0
    with timer.step("merge"):
        merged, failed = merge(pieces) if len(pieces) else (np.zeros(0, dtype=object), False)
        area_merged = math.fsum(shapely.area(merged).tolist()) if len(merged) else 0.0
        owner = np.full(len(merged), -1, dtype=np.int64)
        if len(merged):
            tree = shapely.STRtree(merged)
            hits = tree.query(shapely.point_on_surface(pieces), predicate="intersects")
            for piece, polygon_index in zip(hits[0].tolist(), hits[1].tolist(), strict=True):
                if owner[polygon_index] < 0 or rows[piece] < owner[polygon_index]:
                    owner[polygon_index] = rows[piece]
            # an output polygon no probe point fell in (possible when a merge fails over a
            # piece that is split) takes the nearest input
            lost = np.flatnonzero(owner < 0)
            if len(lost):
                nearest = shapely.STRtree(pieces).nearest(merged[lost])
                owner[lost] = rows[nearest]
    return Merged(
        merged,
        owner,
        rows,
        outside,
        repaired,
        len(pieces),
        failed,
        area_in,
        area_clipped,
        area_merged,
    )


def bake_areas(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    read = raw.rows
    dropped: Counter[str] = Counter()
    with timer.step("decode"):
        decoded, label, types = _types(raw)
    with timer.step("project"):
        projected = project(decoded, projection)
    with timer.step("filter"):
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = ~polygon & ~line & np.isin(types, (0, 4))
        dropped[DROP_LABEL] = int(label.sum())
        dropped[DROP_POINT] = int((~label & point).sum())
        dropped[DROP_LINE] = int((~label & line).sum())
        dropped[DROP_WRONG_TYPE] = int((~label & ~polygon & ~line & ~point).sum())
        rows = np.flatnonzero(~label & polygon)
    m = merge_in_box(projected[rows], rows, projection, timer)
    dropped[DROP_OUTSIDE] = m.outside
    rows, merged, owner, failed = m.rows, m.polygons, m.owner, m.failed
    repaired, area_in, area_clipped, area_merged = (
        m.repaired,
        m.area_in,
        m.area_clipped,
        m.area_merged,
    )
    pieces_count = m.pieces
    geometry, kept, fallback = finish_polygons(
        merged,
        np.arange(len(merged), dtype=np.int64),
        len(merged),
        settings.unit_m,
        settings.tolerance(TOLERANCE_KEY),
        timer,
    )
    invalid_out = int(len(merged) - kept.sum())
    geometry.source_index = owner[geometry.source_index]
    geometry.fallbacks = int(fallback.sum())
    rings = np.diff(geometry.part_offsets)
    extent_area = float(map_extent(projection).area)
    figures: dict[str, Any] = {
        "read_by_subtype_and_type": _by_subtype_and_type(raw, types),
        "repaired_before_merge": repaired,
        "polygons_into_merge": pieces_count,
        "polygons_out_of_merge": len(merged),
        "failed_merges": int(failed),
        "polygons_in_failed_merge": pieces_count if failed else 0,
        "merged_polygons_dropped_no_area_or_invalid": invalid_out,
        "kept_unsimplified": geometry.fallbacks,
        "islands": int((geometry.roles == 1).sum()),
        "with_islands": int(np.sum(rings > 1)),
        "area_km2": {
            "inputs": round(area_in / 1e6, 4),
            "after_clipping": round(area_clipped / 1e6, 4),
            "after_merging": round(area_merged / 1e6, 4),
            "extent": round(extent_area / 1e6, 4),
        },
        "areas_consistent": area_merged <= area_clipped * (1 + 1e-9) + 1e-6
        and area_clipped <= extent_area * (1 + 1e-9),
    }
    return LayerOutput(
        name="water_areas",
        code=3,
        geometry=geometry,
        kind=np.zeros(geometry.feature_count, dtype=np.int64),
        columns={},
        read=read,
        dropped=dict(dropped),
        figures=figures,
        accounted=len(rows),
        source_rows=rows,
    )


def bake_water_lines(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    read = raw.rows
    dropped: Counter[str] = Counter()
    with timer.step("decode"):
        _, label, types = _types(raw)
    with timer.step("filter"):
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = ~polygon & ~line & np.isin(types, (0, 4))
        dropped[DROP_LABEL] = int(label.sum())
        dropped[DROP_POINT] = int((~label & point).sum())
        dropped[DROP_POLYGON] = int((~label & polygon).sum())
        dropped[DROP_WRONG_TYPE] = int((~label & ~polygon & ~line & ~point).sum())
        rows = np.flatnonzero(~label & line)
    with timer.step("clip"):
        geometry = bake_lines(
            raw.column("geometry_wkb")[rows],
            projection,
            settings.unit_m,
            settings.tolerance(TOLERANCE_KEY),
        )
    dropped[DROP_OUTSIDE] = geometry.dropped.get(DROP_OUTSIDE, 0)
    dropped[DROP_INVALID] = geometry.dropped.get(DROP_INVALID, 0)
    dropped[DROP_WRONG_TYPE] += geometry.dropped.get(DROP_WRONG_TYPE, 0)
    geometry.source_index = rows[geometry.source_index]
    kind = np.array(
        [line_kind(c) for c in raw.text("class")[geometry.source_index]], dtype=np.int64
    )
    figures: dict[str, Any] = {
        "by_kind": {WATER_LINE_KINDS[code]: int((kind == code).sum()) for code in WATER_LINE_KINDS},
        "classes_outside_table": int(
            sum(
                1
                for c in raw.text("class")[geometry.source_index]
                if isinstance(c, str) and c not in LINE_KIND_BY_CLASS
            )
        ),
        "with_several_parts": int((np.diff(geometry.part_offsets) > 1).sum()),
        "kept_unsimplified": geometry.fallbacks,
    }
    return LayerOutput(
        name="water_lines",
        code=4,
        geometry=geometry,
        kind=kind,
        columns={},
        read=read,
        dropped=dict(dropped),
        figures=figures,
    )


def _by_subtype_and_type(raw: RawLayer, types: np.ndarray) -> dict[str, dict[str, int]]:
    names = {0: "point", 1: "line", 3: "polygon", 4: "point", 5: "line", 6: "polygon"}
    out: dict[str, dict[str, int]] = {}
    for subtype, type_id in zip(raw.text("subtype"), types.tolist(), strict=True):
        entry = out.setdefault(str(subtype), {})
        name = names.get(type_id, "other")
        entry[name] = entry.get(name, 0) + 1
    return {k: dict(sorted(v.items())) for k, v in sorted(out.items())}
