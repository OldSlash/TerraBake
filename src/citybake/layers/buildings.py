"""The building layer: Overture buildings to the city file's `buildings` layer.

Kept: not underground, bounding-box centre inside the map box, footprint at least the
minimum area. Holes below the minimum hole area are closed. Height: `height`, else floors
times the floor height, else the class default, else the fallback; the source is stored.
The group code (the layer's `kind`) comes from the subtype first, then the class.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake.geometry import (
    DROP_INVALID,
    DROP_OUTSIDE,
    DROP_WRONG_TYPE,
    MULTIPOLYGON,
    POLYGON,
    finish_polygons,
    inside_by_box_centre,
    round_half_away,
    simple_parts,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import LocalProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer

NAME = "buildings"
CODE = 1
RAW_TYPE = "building"
COLUMNS = (
    "id",
    "geometry_wkb",
    "height",
    "min_height",
    "num_floors",
    "is_underground",
    "has_parts",
    "class",
    "subtype",
    "sources",
)

DROP_UNDERGROUND = "underground"
DROP_SMALL = "below minimum area"
DROP_REASONS = (DROP_UNDERGROUND, DROP_WRONG_TYPE, DROP_OUTSIDE, DROP_SMALL, DROP_INVALID)

# Height source codes of the format
SOURCE_UNKNOWN, SOURCE_MEASURED, SOURCE_FLOORS, SOURCE_CLASS, SOURCE_FALLBACK = 0, 1, 2, 3, 4
SOURCE_NAMES = {0: "unknown", 1: "measured", 2: "floors", 3: "class default", 4: "fallback"}

# Group codes of the format
GROUP_UNKNOWN = 0
RESIDENTIAL, COMMERCIAL, INDUSTRIAL, CIVIC, RELIGIOUS = 1, 2, 3, 4, 5
TRANSPORT, AGRICULTURAL, OUTBUILDING, OTHER = 6, 7, 8, 9

GROUP_BY_SUBTYPE: dict[str, int] = {
    "residential": RESIDENTIAL,
    "commercial": COMMERCIAL,
    "industrial": INDUSTRIAL,
    "civic": CIVIC,
    "education": CIVIC,
    "medical": CIVIC,
    "religious": RELIGIOUS,
    "transportation": TRANSPORT,
    "agricultural": AGRICULTURAL,
    "outbuilding": OUTBUILDING,
    "service": OTHER,
    "entertainment": OTHER,
    "military": OTHER,
}

GROUP_BY_CLASS: dict[str, int] = {
    **dict.fromkeys(
        (
            "house",
            "detached",
            "residential",
            "apartments",
            "terrace",
            "semidetached_house",
            "dormitory",
            "bungalow",
            "cabin",
            "static_caravan",
            "houseboat",
            "allotment_house",
        ),
        RESIDENTIAL,
    ),
    **dict.fromkeys(
        ("commercial", "retail", "office", "hotel", "kiosk", "supermarket"), COMMERCIAL
    ),
    **dict.fromkeys(
        ("industrial", "warehouse", "factory", "manufacture", "storage_tank"), INDUSTRIAL
    ),
    **dict.fromkeys(
        (
            "public",
            "civic",
            "government",
            "school",
            "university",
            "college",
            "kindergarten",
            "library",
            "hospital",
            "post_office",
            "fire_station",
        ),
        CIVIC,
    ),
    **dict.fromkeys(
        (
            "religious",
            "temple",
            "shrine",
            "church",
            "chapel",
            "cathedral",
            "mosque",
            "synagogue",
            "monastery",
            "presbytery",
            "wayside_shrine",
        ),
        RELIGIOUS,
    ),
    **dict.fromkeys(("transportation", "train_station", "parking", "hangar"), TRANSPORT),
    **dict.fromkeys(("agricultural", "barn", "stable", "greenhouse"), AGRICULTURAL),
    **dict.fromkeys(
        (
            "outbuilding",
            "garage",
            "garages",
            "carport",
            "shed",
            "roof",
            "hut",
            "shelter",
            "boathouse",
            "guardhouse",
            "toilets",
        ),
        OUTBUILDING,
    ),
    **dict.fromkeys(
        (
            "service",
            "stadium",
            "grandstand",
            "pavilion",
            "sports_centre",
            "sports_hall",
            "bridge_structure",
        ),
        OTHER,
    ),
}


def group_code(subtype: Any, building_class: Any) -> int:
    """The group of a building: from its subtype, else from its class, else unknown."""
    if isinstance(subtype, str) and subtype in GROUP_BY_SUBTYPE:
        return GROUP_BY_SUBTYPE[subtype]
    if isinstance(building_class, str) and building_class in GROUP_BY_CLASS:
        return GROUP_BY_CLASS[building_class]
    return GROUP_UNKNOWN


def heights(
    raw: RawLayer, rows: np.ndarray, settings: BakeSettings
) -> tuple[np.ndarray, np.ndarray, Counter[str]]:
    """Height in metres and its source code for the given rows, and how many buildings
    each class default served."""
    s = settings.buildings
    height = raw.number("height")[rows]
    floors = raw.number("num_floors")[rows]
    classes = raw.text("class")[rows]
    class_default = np.array(
        [s.class_height_m.get(c, np.nan) if isinstance(c, str) else np.nan for c in classes],
        dtype=np.float64,
    )
    measured = np.isfinite(height) & (height > 0)
    from_floors = ~measured & np.isfinite(floors) & (floors > 0)
    from_class = ~measured & ~from_floors & np.isfinite(class_default)
    source = np.full(len(rows), SOURCE_FALLBACK, dtype=np.uint8)
    source[from_class] = SOURCE_CLASS
    source[from_floors] = SOURCE_FLOORS
    source[measured] = SOURCE_MEASURED
    value = np.full(len(rows), s.fallback_height_m, dtype=np.float64)
    value[from_class] = class_default[from_class]
    value[from_floors] = floors[from_floors] * s.floor_height_m
    value[measured] = height[measured]
    used = Counter(str(c) for c in classes[from_class])
    return value, source, used


def to_decimetres(metres: np.ndarray) -> np.ndarray:
    return np.clip(round_half_away(np.nan_to_num(metres, nan=0.0), 0.1), 0, 65535).astype(np.uint16)


def close_small_holes(parts: np.ndarray, min_area: float) -> tuple[np.ndarray, int]:
    """Polygons with holes smaller than `min_area` removed, and how many were removed."""
    out = parts.copy()
    removed = 0
    with_holes = np.flatnonzero(shapely.get_num_interior_rings(parts) > 0)
    for index in with_holes:
        polygon = parts[index]
        holes = list(polygon.interiors)
        keep = [h for h in holes if shapely.Polygon(h).area >= min_area]
        if len(keep) != len(holes):
            removed += len(holes) - len(keep)
            out[index] = shapely.Polygon(polygon.exterior, keep)
    return out, removed


def bake(
    raw: RawLayer, projection: LocalProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    s = settings.buildings
    read = raw.rows
    dropped: Counter[str] = Counter({reason: 0 for reason in DROP_REASONS})
    with timer.step("decode"):
        decoded = shapely.from_wkb(raw.column("geometry_wkb"))
    with timer.step("project"):
        projected = shapely.transform(decoded, projection.forward_coords)
    with timer.step("clip"):
        underground = raw.flag("is_underground")
        right_type = np.isin(shapely.get_type_id(projected), (POLYGON, MULTIPOLYGON))
        inside = inside_by_box_centre(projected, projection)
        dropped[DROP_UNDERGROUND] = int(underground.sum())
        dropped[DROP_WRONG_TYPE] = int((~underground & ~right_type).sum())
        dropped[DROP_OUTSIDE] = int((~underground & right_type & ~inside).sum())
        candidates = np.flatnonzero(~underground & right_type & inside)
    with timer.step("filter"):
        area = shapely.area(projected[candidates])
        big = area >= s.min_area_m2
        dropped[DROP_SMALL] = int((~big).sum())
        candidates = candidates[big]
        parts, part_feature = simple_parts(projected[candidates], POLYGON)
        parts, holes_closed = close_small_holes(parts, s.min_hole_area_m2)
        rings_before = shapely.get_num_interior_rings(parts) + 1
        vertices_before = np.bincount(
            part_feature,
            weights=shapely.get_num_coordinates(parts) - rings_before,
            minlength=len(candidates),
        )
    geometry, kept, fallback = finish_polygons(
        parts, part_feature, len(candidates), settings.unit_m, settings.tolerance(NAME), timer
    )
    dropped[DROP_INVALID] = int((~kept).sum())
    rows = candidates[geometry.source_index]
    geometry.source_index = rows
    geometry.fallbacks = int(fallback.sum())
    height_m, source, class_used = heights(raw, rows, settings)
    min_height = raw.number("min_height")[rows]
    min_height_dm = to_decimetres(
        np.where(np.isfinite(min_height) & (min_height > 0), min_height, 0)
    )
    subtypes = raw.text("subtype")[rows]
    classes = raw.text("class")[rows]
    kind = np.array(
        [group_code(st, c) for st, c in zip(subtypes, classes, strict=True)], dtype=np.int64
    )
    vertices_after = np.diff(geometry.vertex_offsets[geometry.part_offsets])
    figures: dict[str, Any] = {
        "height_source": {
            SOURCE_NAMES[code]: int((source == code).sum()) for code in sorted(SOURCE_NAMES)
        },
        "data_source": dict(sorted(Counter(str(d) for d in raw.first_dataset()[rows]).items())),
        "class_default_used": dict(sorted(class_used.items())),
        "group": {str(code): int((kind == code).sum()) for code in range(10)},
        "holes_closed": holes_closed,
        "kept_unsimplified": geometry.fallbacks,
        "with_parts": int(raw.flag("has_parts")[rows].sum()),
        "with_lower_height": int((min_height_dm > 0).sum()),
        "vertices_before_simplification": vertex_figures(vertices_before[kept]),
        "vertices_after_simplification": vertex_figures(vertices_after),
    }
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={
            "height_dm": to_decimetres(height_m),
            "min_height_dm": min_height_dm,
            "height_source": source,
            "has_parts": raw.flag("has_parts")[rows],
        },
        read=read,
        dropped=dict(dropped),
        figures=figures,
    )


def vertex_figures(counts: np.ndarray) -> dict[str, float]:
    if len(counts) == 0:
        return {"median": 0.0, "mean": 0.0, "p95": 0.0}
    values = np.asarray(counts, dtype=np.float64)
    return {
        "median": float(np.median(values)),
        "mean": round(float(values.mean()), 3),
        "p95": float(np.percentile(values, 95)),
    }
