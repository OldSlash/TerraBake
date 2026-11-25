"""The `walls` layer: Overture's walls, retaining walls and city walls as lines with a height.

Kept: `infrastructure` features of subtype barrier with class wall, retaining_wall or
city_wall; every other feature of the type is skipped and not counted. Points are dropped
and counted. A wall given as a polygon becomes the outlines of its rings, each ring one
part. Lines are cut at the box, simplified, rounded and cleaned like other lines.

Heights come from the data and the wall's kind alone: the data's height where it is above
0 (source "measured"), otherwise the kind's height from the settings (source "class
default"). Where a wall stands does not change its height.
"""

from __future__ import annotations

import math
from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake import ieeemath
from citybake.geometry import (
    DROP_INVALID,
    DROP_OUTSIDE,
    DROP_WRONG_TYPE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    FlatGeometry,
    bake_lines,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings, WallSettings
from citybake.timing import StepTimer
from citymap.schema import HEIGHT_SOURCES, WALL_KINDS

NAME = "walls"
CODE = 7
RAW_TYPE = "infrastructure"
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "height", "sources")

DROP_POINT = "point"
DROP_REASONS = (DROP_POINT, DROP_WRONG_TYPE, DROP_OUTSIDE, DROP_INVALID)

KIND_CODES = {name: code for code, name in WALL_KINDS.items()}
KIND_BY_CLASS = {
    "wall": KIND_CODES["wall"],
    "retaining_wall": KIND_CODES["retaining_wall"],
    "city_wall": KIND_CODES["city_wall"],
}
SOURCE_CODES = {name: code for code, name in HEIGHT_SOURCES.items()}
MEASURED = SOURCE_CODES["measured"]
CLASS_DEFAULT = SOURCE_CODES["class default"]
MAX_DM = np.iinfo(np.uint16).max


def default_height_m(kind: int, walls: WallSettings) -> float:
    return {
        KIND_CODES["wall"]: walls.wall_m,
        KIND_CODES["retaining_wall"]: walls.retaining_wall_m,
        KIND_CODES["city_wall"]: walls.city_wall_m,
    }[kind]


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
    dropped: Counter[str] = Counter()
    with timer.step("filter"):
        subtype = raw.text("subtype")
        cls = raw.text("class")
        kept_class = np.array(
            [s == "barrier" and c in KIND_BY_CLASS for s, c in zip(subtype, cls, strict=True)],
            dtype=bool,
        )
        rows = np.flatnonzero(kept_class)
        read = len(rows)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb")[rows])
        types = shapely.get_type_id(geometries)
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        point = np.isin(types, (0, 4))
        dropped[DROP_POINT] = int(point.sum())
        dropped[DROP_WRONG_TYPE] = int((~line & ~polygon & ~point).sum())
        usable = line | polygon
        outlines = geometries.copy()
        outlines[polygon] = shapely.boundary(geometries[polygon])
        read_types = types
        rows = rows[usable]
        outlines = outlines[usable]
        polygon = polygon[usable]
        kind = np.array([KIND_BY_CLASS[c] for c in cls[rows]], dtype=np.int64)
    with timer.step("heights"):
        height_m = (
            raw.number("height")[rows] if "height" in raw.values else np.full(len(rows), np.nan)
        )
        measured = np.isfinite(height_m) & (height_m > 0)
        source = np.where(measured, MEASURED, CLASS_DEFAULT)
        defaults = np.array([default_height_m(k, walls_settings) for k in kind.tolist()])
        metres = np.where(measured, height_m, defaults)
        height_dm = np.clip(np.floor(np.nan_to_num(metres) * 10 + 0.5), 0, MAX_DM)
    with timer.step("clip"):
        geometry = bake_lines(
            shapely.to_wkb(outlines), projection, settings.unit_m, walls_settings.tolerance_m
        )
    dropped[DROP_OUTSIDE] = geometry.dropped.get(DROP_OUTSIDE, 0)
    dropped[DROP_INVALID] = geometry.dropped.get(DROP_INVALID, 0)
    dropped[DROP_WRONG_TYPE] += geometry.dropped.get(DROP_WRONG_TYPE, 0)
    index = geometry.source_index
    out_kind = kind[index]
    out_source = source[index].astype(np.uint8)
    geometry.source_index = rows[index]
    lengths = lengths_m(geometry, settings.unit_m)
    names = {code: WALL_KINDS[code] for code in KIND_BY_CLASS.values()}
    figures: dict[str, Any] = {
        "read_by_class_and_type": _read_by(raw, np.flatnonzero(kept_class), read_types),
        "written_by_kind": {names[k]: int((out_kind == k).sum()) for k in names},
        "length_km_by_kind": {
            names[k]: round(math.fsum(lengths[out_kind == k].tolist()) / 1000, 3) for k in names
        },
        "by_kind_and_height_source": {
            names[k]: {
                HEIGHT_SOURCES[s]: int(((out_kind == k) & (out_source == s)).sum())
                for s in (MEASURED, CLASS_DEFAULT)
            }
            for k in names
        },
        "height_source": {
            HEIGHT_SOURCES[s]: int((out_source == s).sum()) for s in (MEASURED, CLASS_DEFAULT)
        },
        "polygons_as_outlines": int(polygon[index].sum()),
        "with_several_parts": int((np.diff(geometry.part_offsets) > 1).sum()),
        "kept_unsimplified": geometry.fallbacks,
    }
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=out_kind,
        columns={
            "height_dm": height_dm[index].astype(np.uint16),
            "height_source": out_source,
        },
        read=read,
        dropped=dict(dropped),
        figures=figures,
    )


def _read_by(raw: RawLayer, rows: np.ndarray, types: np.ndarray) -> dict[str, dict[str, int]]:
    names = {0: "point", 1: "line", 3: "polygon", 4: "point", 5: "line", 6: "polygon"}
    out: dict[str, dict[str, int]] = {}
    for c, type_id in zip(raw.text("class")[rows], types.tolist(), strict=True):
        entry = out.setdefault(str(c), {})
        name = names.get(type_id, "other")
        entry[name] = entry.get(name, 0) + 1
    return {k: dict(sorted(v.items())) for k, v in sorted(out.items())}
