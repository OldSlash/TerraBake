"""The building layer: Overture buildings to the city file's `buildings` layer.

Kept: not underground, footprint at least the minimum area (measured in projected metres on
the whole footprint). Holes below the minimum hole area are closed. A building is finished
whole (simplified, rounded, cleaned, validated, wound); the tile owning the centre of its box
takes it (`citybake.tiles`). Height: `height`, else floors times the floor height, else the
class default, else the fallback; the source is stored. The group code (the layer's `kind`)
comes from the subtype first, then the class.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake.figures import Values, counts, summary
from citybake.geometry import (
    DROP_INVALID,
    DROP_WRONG_TYPE,
    MULTIPOLYGON,
    POLYGON,
    densify,
    finish_polygons,
    round_half_away,
    simple_parts,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.projection import AreaProjection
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
DROP_REASONS = (DROP_UNDERGROUND, DROP_WRONG_TYPE, DROP_SMALL, DROP_INVALID)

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


def close_small_holes(parts: np.ndarray, min_area: float) -> tuple[np.ndarray, np.ndarray]:
    """Polygons with holes smaller than `min_area` removed, and how many each lost."""
    out = parts.copy()
    removed = np.zeros(len(parts), dtype=np.int64)
    with_holes = np.flatnonzero(shapely.get_num_interior_rings(parts) > 0)
    for index in with_holes:
        polygon = parts[index]
        holes = list(polygon.interiors)
        keep = [h for h in holes if shapely.Polygon(h).area >= min_area]
        if len(keep) != len(holes):
            removed[index] = len(holes) - len(keep)
            out[index] = shapely.Polygon(polygon.exterior, keep)
    return out, removed


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    s = settings.buildings
    reasons = np.full(raw.rows, KEPT, dtype=object)
    with timer.step("decode"):
        decoded = shapely.from_wkb(raw.column("geometry_wkb"))
    with timer.step("densify"):
        dense = densify(decoded)
    with timer.step("project"):
        projected = shapely.transform(dense, projection.forward_coords)
    with timer.step("filter"):
        underground = raw.flag("is_underground")
        right_type = np.isin(shapely.get_type_id(projected), (POLYGON, MULTIPOLYGON))
        reasons[underground] = DROP_UNDERGROUND
        reasons[~underground & ~right_type] = DROP_WRONG_TYPE
        candidates = np.flatnonzero(~underground & right_type)
        area = shapely.area(projected[candidates])
        big = area >= s.min_area_m2
        reasons[candidates[~big]] = DROP_SMALL
        candidates = candidates[big]
        parts, part_feature = simple_parts(projected[candidates], POLYGON)
        parts, holes_removed = close_small_holes(parts, s.min_hole_area_m2)
        holes_closed = np.bincount(part_feature, weights=holes_removed, minlength=len(candidates))
        rings_before = shapely.get_num_interior_rings(parts) + 1
        vertices_before = np.bincount(
            part_feature,
            weights=shapely.get_num_coordinates(parts) - rings_before,
            minlength=len(candidates),
        )
    geometry, kept, fallback = finish_polygons(
        parts, part_feature, len(candidates), settings.unit_m, settings.tolerance(NAME), timer
    )
    reasons[candidates[~kept]] = DROP_INVALID
    rows = candidates[geometry.source_index]
    geometry.source_index = rows
    geometry.fallbacks = int(fallback.sum())
    height_m, source, _ = heights(raw, rows, settings)
    min_height = raw.number("min_height")[rows]
    min_height_dm = to_decimetres(
        np.where(np.isfinite(min_height) & (min_height > 0), min_height, 0)
    )
    subtypes = raw.text("subtype")[rows]
    classes = raw.text("class")[rows]
    kind = np.array(
        [group_code(st, c) for st, c in zip(subtypes, classes, strict=True)], dtype=np.int64
    )
    has_parts = raw.flag("has_parts")[rows]
    first = raw.first_dataset()[rows]
    vertices_after = np.diff(geometry.vertex_offsets[geometry.part_offsets])
    kept_index = np.flatnonzero(kept)
    holes_of_kept = holes_closed[kept_index]
    before_of_kept = vertices_before[kept_index]
    fell_back = fallback[kept_index]

    summarise = Figures(
        _building_figures,
        {
            "classes": classes,
            "source": source,
            "first": first,
            "kind": kind,
            "holes_of_kept": holes_of_kept,
            "fell_back": fell_back,
            "has_parts": has_parts,
            "min_height_dm": min_height_dm,
            "before_of_kept": before_of_kept,
            "vertices_after": vertices_after,
        },
    )

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={
            "height_dm": to_decimetres(height_m),
            "min_height_dm": min_height_dm,
            "height_source": source,
            "has_parts": has_parts,
        },
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        summarise=summarise,
    )


def vertex_figures(values: np.ndarray) -> dict[str, float]:
    """Median, mean and 95th percentile of per-feature vertex counts."""
    return summary(values)


def _building_figures(
    owned: np.ndarray,
    *,
    classes: Any,
    source: Any,
    first: Any,
    kind: Any,
    holes_of_kept: Any,
    fell_back: Any,
    has_parts: Any,
    min_height_dm: Any,
    before_of_kept: Any,
    vertices_after: Any,
) -> dict[str, Any]:
    used = Counter(
        str(c)
        for c, src in zip(classes[owned], source[owned].tolist(), strict=True)
        if src == SOURCE_CLASS
    )
    return {
        "height_source": {
            SOURCE_NAMES[code]: int((source[owned] == code).sum()) for code in sorted(SOURCE_NAMES)
        },
        "data_source": counts(str(d) for d in first[owned]),
        "class_default_used": dict(sorted(used.items())),
        "group": {str(code): int((kind[owned] == code).sum()) for code in range(10)},
        "holes_closed": int(holes_of_kept[owned].sum()),
        "kept_unsimplified": int(fell_back[owned].sum()),
        "with_parts": int(has_parts[owned].sum()),
        "with_lower_height": int((min_height_dm[owned] > 0).sum()),
        "vertices_before_simplification": Values(before_of_kept[owned].astype(np.float64)),
        "vertices_after_simplification": Values(vertices_after[owned].astype(np.float64)),
    }
