"""The `walls` layer: Overture's walls, retaining walls and city walls as lines with a height,
and cliffs as lines along the top of a rock wall.

Kept: `infrastructure` features of subtype barrier with class wall, retaining_wall or
city_wall, and `land` features of subtype physical with class cliff; every other feature of
these types is skipped and not counted. A wall given as a point is dropped and counted; a
cliff given as a point is the terrain point layer's and is not counted here. A wall or cliff
given as a polygon becomes the outlines of its rings, each ring one part. Lines are
simplified, rounded and cleaned whole like other lines; the tiles cut them.

Heights come from the data and the wall's kind alone: the data's height where it is above
0 (source "measured"), otherwise the kind's height from the settings (source "class
default"). Where a wall stands does not change its height. A cliff has height 0 and source
"unknown" whatever its data states: its height is the terrain's.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.geometry import (
    DROP_INVALID,
    DROP_WRONG_TYPE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    FlatGeometry,
    densify,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.layers.whole import whole_lines
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings, WallSettings
from citybake.timing import StepTimer
from citymap.schema import HEIGHT_SOURCES, WALL_KINDS

NAME = "walls"
CODE = 7
RAW_TYPES = ("infrastructure", "land")
RAW_TYPE = RAW_TYPES[0]
COLUMNS_BY_TYPE = {
    "infrastructure": ("id", "geometry_wkb", "subtype", "class", "height", "sources"),
    "land": ("id", "geometry_wkb", "subtype", "class", "sources"),
}
COLUMNS = COLUMNS_BY_TYPE["infrastructure"]

DROP_POINT = "point"
DROP_REASONS = (DROP_POINT, DROP_WRONG_TYPE, DROP_INVALID)

KIND_CODES = {name: code for code, name in WALL_KINDS.items()}
KIND_BY_CLASS = {
    "wall": KIND_CODES["wall"],
    "retaining_wall": KIND_CODES["retaining_wall"],
    "city_wall": KIND_CODES["city_wall"],
}
CLIFF = KIND_CODES["cliff"]  # `land` of subtype physical and class cliff
SOURCE_CODES = {name: code for code, name in HEIGHT_SOURCES.items()}
UNKNOWN = SOURCE_CODES["unknown"]
MEASURED = SOURCE_CODES["measured"]
CLASS_DEFAULT = SOURCE_CODES["class default"]
MAX_DM = np.iinfo(np.uint16).max
TYPE_NAMES = {0: "point", 1: "line", 3: "polygon", 4: "point", 5: "line", 6: "polygon"}


def default_height_m(kind: int, walls: WallSettings) -> float:
    return {
        KIND_CODES["wall"]: walls.wall_m,
        KIND_CODES["retaining_wall"]: walls.retaining_wall_m,
        KIND_CODES["city_wall"]: walls.city_wall_m,
        CLIFF: 0.0,
    }[kind]


def kind_of(raw_type: object, subtype: object, cls: object) -> int:
    """The wall kind of a raw row, or -1 for a row the layer does not take."""
    if raw_type == "land":
        return CLIFF if subtype == "physical" and cls == "cliff" else -1
    if subtype == "barrier" and isinstance(cls, str) and cls in KIND_BY_CLASS:
        return KIND_BY_CLASS[cls]
    return -1


def lengths_m(geometry: FlatGeometry, unit: float) -> np.ndarray:
    """The length of each feature on the local plane, in metres."""
    features, parts = geometry.feature_count, geometry.part_count
    if geometry.vertex_count < 2:
        return np.zeros(features)
    x = geometry.x.astype(np.float64)
    y = geometry.y.astype(np.float64)
    step = ieeemath.norm(np.diff(x), np.diff(y)) * unit
    # a step from the last vertex of one part to the first of the next does not count
    step[geometry.vertex_offsets[1:-1] - 1] = 0.0
    vertex_part = np.repeat(np.arange(parts), np.diff(geometry.vertex_offsets))
    part_length = np.bincount(vertex_part[:-1], weights=step, minlength=parts)
    part_feature = np.repeat(np.arange(features), np.diff(geometry.part_offsets))
    return np.bincount(part_feature, weights=part_length, minlength=features)


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    walls_settings = settings.walls
    reasons = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        subtype = raw.text("subtype")
        cls = raw.text("class")
        raw_type = raw.text("raw_type") if "raw_type" in raw.values else np.full(raw.rows, RAW_TYPE)
        row_kind = np.array(
            [kind_of(t, s, c) for t, s, c in zip(raw_type, subtype, cls, strict=True)],
            dtype=np.int64,
        )
        rows = np.flatnonzero(row_kind >= 0)
        geometries = shapely.from_wkb(raw.column("geometry_wkb")[rows])
        types = shapely.get_type_id(geometries)
        point = np.isin(types, (0, 4))
        # a cliff given as a point is the terrain point layer's: not taken, not counted
        taken = ~(point & (row_kind[rows] == CLIFF))
        rows, geometries, types, point = rows[taken], geometries[taken], types[taken], point[taken]
        reasons[rows] = KEPT
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        reasons[rows[point]] = DROP_POINT
        reasons[rows[~line & ~polygon & ~point]] = DROP_WRONG_TYPE
        read_by = np.full(raw.rows, None, dtype=object)
        read_by[rows] = [
            f"{c}/{TYPE_NAMES.get(t, 'other')}"
            for c, t in zip(cls[rows], types.tolist(), strict=True)
        ]
        usable = line | polygon
        outlines = geometries.copy()
        outlines[polygon] = shapely.boundary(geometries[polygon])
        rows = rows[usable]
        outlines = outlines[usable]
        polygon = polygon[usable]
        kind = row_kind[rows]
    with timer.step("heights"):
        height_m = (
            raw.number("height")[rows] if "height" in raw.values else np.full(len(rows), np.nan)
        )
        cliff = kind == CLIFF
        measured = np.isfinite(height_m) & (height_m > 0) & ~cliff
        source = np.where(measured, MEASURED, np.where(cliff, UNKNOWN, CLASS_DEFAULT))
        defaults = np.array([default_height_m(k, walls_settings) for k in kind.tolist()])
        metres = np.where(measured, height_m, defaults)
        height_dm = np.clip(np.floor(np.nan_to_num(metres) * 10 + 0.5), 0, MAX_DM)
    with timer.step("densify"):
        dense = densify(outlines)
    with timer.step("project"):
        projected = shapely.transform(dense, projection.forward_coords)
    lines = whole_lines(projected, settings.unit_m, walls_settings.tolerance_m, timer)
    reasons[rows[~lines.right_type]] = DROP_WRONG_TYPE
    reasons[rows[lines.right_type & ~lines.kept]] = DROP_INVALID
    geometry = lines.geometry
    index = geometry.source_index
    out_kind = kind[index]
    out_source = source[index].astype(np.uint8)
    fallback = lines.fallback[index]
    as_outline = polygon[index]
    geometry.source_index = rows[index]
    lengths = lengths_m(geometry, settings.unit_m)
    parts = np.diff(geometry.part_offsets)
    names = {code: WALL_KINDS[code] for code in (*KIND_BY_CLASS.values(), CLIFF)}

    summarise = Figures(
        _wall_figures,
        {
            "out_kind": out_kind,
            "out_source": out_source,
            "names": names,
            "lengths": lengths,
            "as_outline": as_outline,
            "parts": parts,
            "fallback": fallback,
        },
    )

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=out_kind,
        columns={
            "height_dm": height_dm[index].astype(np.uint16),
            "height_source": out_source,
        },
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        labels={"read_by_class_and_type": read_by},
        summarise=summarise,
    )


def _wall_figures(
    owned: np.ndarray,
    *,
    out_kind: Any,
    out_source: Any,
    names: Any,
    lengths: Any,
    as_outline: Any,
    parts: Any,
    fallback: Any,
) -> dict[str, Any]:
    k_of, s_of = out_kind[owned], out_source[owned]
    return {
        "written_by_kind": {names[k]: int((k_of == k).sum()) for k in names},
        "length_km_by_kind": {
            names[k]: math.fsum(lengths[owned][k_of == k].tolist()) / 1000 for k in names
        },
        "by_kind_and_height_source": {
            names[k]: {
                HEIGHT_SOURCES[s]: int(((k_of == k) & (s_of == s)).sum())
                for s in (UNKNOWN, MEASURED, CLASS_DEFAULT)
            }
            for k in names
        },
        "height_source": {
            HEIGHT_SOURCES[s]: int((s_of == s).sum()) for s in (UNKNOWN, MEASURED, CLASS_DEFAULT)
        },
        "polygons_as_outlines": int(as_outline[owned].sum()),
        "with_several_parts": int((parts[owned] > 1).sum()),
        "kept_unsimplified": int(fallback[owned].sum()),
    }
