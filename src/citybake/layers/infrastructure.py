"""The `infrastructure` layer: the structures of Overture's `infrastructure` type that no other
layer takes, of the types the settings choose (`[infrastructure] types`), points, lines and
areas together.

Kept: every `infrastructure` feature whose subtype is a chosen type, less what other layers
take: barriers of class wall, retaining_wall and city_wall (the wall layer), transportation
features of class crossing, stop and give_way (the road point layer), transit areas of class
parking (the land use layer) and bridge features given as lines other than class
bridge_support (copies of the roads and rail on decks, which the segment layer holds). Those
are counted as left to other layers, per rule, and not as drops. Other rows of other types are
skipped and not counted.

A feature keeps its geometry: a point is one part of one vertex of role point, a line parts of
role line, an area rings of role outer and hole; a multi-geometry is one feature with several
parts. Lines and areas are simplified with `[infrastructure] tolerance_m`, rounded, cleaned and
validated like other lines and polygons. A MultiPoint is dropped (a point row holds one
vertex). The kind is the class code of the format's class table, or the "other" code of the
feature's type for a class the table lacks, counted by class in the figures; the height is the
data's, in decimetres, 0 when it states none. Each feature goes whole to the tile that owns the
centre of its box (`citybake.tiles`).
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake.figures import counts
from citybake.geometry import (
    DROP_INVALID,
    DROP_WRONG_TYPE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    FlatGeometry,
    densify,
    finish_polygons,
    offsets_from_counts,
    round_half_away,
    simple_parts,
    take_features,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.layers.whole import whole_lines
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap.schema import (
    INFRASTRUCTURE,
    INFRASTRUCTURE_CODES,
    INFRASTRUCTURE_OTHER,
    ROLE_LINE,
    ROLE_POINT,
)

NAME = "infrastructure"
CODE = INFRASTRUCTURE
RAW_TYPE = "infrastructure"
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "height", "sources")

DROP_SEVERAL_POINTS = "several points"
DROP_REASONS = (DROP_SEVERAL_POINTS, DROP_WRONG_TYPE, DROP_INVALID)

MAX_DM = int(np.iinfo(np.uint16).max)
POINT, LINE, AREA, OTHER = "point", "line", "area", "other"
GEOMETRY_NAMES = {0: POINT, 1: LINE, 5: LINE, 3: AREA, 6: AREA}
GEOMETRIES = (POINT, LINE, AREA)

# What other layers take, by rule: (name, subtype, classes or None for every class, geometries)
WALL_CLASSES = ("wall", "retaining_wall", "city_wall")
LEFT_TO_WALLS = "walls"
LEFT_TO_ROAD_POINTS = "road_points"
LEFT_TO_LAND_USE = "land_use (parking areas)"
LEFT_TO_SEGMENTS = "segments (bridge lines)"


def left_to(subtype: object, cls: object, geometry_type: int) -> str | None:
    """The layer that takes a feature of a chosen type instead, or None when this layer does."""
    if subtype == "barrier" and cls in WALL_CLASSES:
        return LEFT_TO_WALLS
    if subtype == "transportation" and cls in ("crossing", "stop", "give_way"):
        return LEFT_TO_ROAD_POINTS
    if subtype == "transit" and cls == "parking" and geometry_type in (POLYGON, MULTIPOLYGON):
        return LEFT_TO_LAND_USE
    if (
        subtype == "bridge"
        and cls != "bridge_support"
        and geometry_type in (LINESTRING, MULTILINESTRING)
    ):
        return LEFT_TO_SEGMENTS
    return None


def kind_of(subtype: object, cls: object) -> int:
    """The class code of a feature: its class's code, else its type's "other" code."""
    key = (str(subtype), str(cls))
    code = INFRASTRUCTURE_CODES.get(key)
    return code if code is not None else INFRASTRUCTURE_CODES[(str(subtype), INFRASTRUCTURE_OTHER)]


def height_dm(metres: np.ndarray) -> np.ndarray:
    """Heights in metres as whole decimetres, halves away from zero; 0 where the data states
    none (missing or not above 0)."""
    stated = np.isfinite(metres) & (metres > 0)
    value = round_half_away(np.where(stated, metres, 0.0), 0.1)
    return np.clip(value, 0, MAX_DM).astype(np.uint16)


def _joined(parts: list[FlatGeometry]) -> FlatGeometry:
    """Features of several geometries as one, in the order given."""
    return FlatGeometry(
        source_index=np.concatenate([g.source_index for g in parts]),
        part_offsets=offsets_from_counts(np.concatenate([np.diff(g.part_offsets) for g in parts])),
        vertex_offsets=offsets_from_counts(
            np.concatenate([np.diff(g.vertex_offsets) for g in parts])
        ),
        x=np.concatenate([g.x for g in parts]),
        y=np.concatenate([g.y for g in parts]),
        roles=np.concatenate([g.roles for g in parts]),
    )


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


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    chosen = set(settings.infrastructure.types)
    tolerance = settings.infrastructure.tolerance_m
    unit = settings.unit_m
    reasons = np.full(raw.rows, None, dtype=object)
    read_by = np.full(raw.rows, None, dtype=object)
    left = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        subtype = raw.text("subtype")
        cls = raw.text("class")
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        types = shapely.get_type_id(geometries)
        of_type = np.array([s in chosen for s in subtype], dtype=bool)
        rows = np.flatnonzero(of_type)
        for row in rows.tolist():
            left[row] = left_to(subtype[row], cls[row], int(types[row]))
        other_layers = np.array([v is not None for v in left], dtype=bool)
        rows = np.flatnonzero(of_type & ~other_layers)
        reasons[rows] = KEPT
        kind_of_row = {int(r): kind_of(subtype[r], cls[r]) for r in rows.tolist()}
        for row in rows.tolist():
            read_by[row] = f"{subtype[row]}/{GEOMETRY_NAMES.get(int(types[row]), OTHER)}"
        point_rows = rows[types[rows] == 0]
        line_rows = rows[np.isin(types[rows], (LINESTRING, MULTILINESTRING))]
        area_rows = rows[np.isin(types[rows], (POLYGON, MULTIPOLYGON))]
        reasons[rows[types[rows] == 4]] = DROP_SEVERAL_POINTS
        wrong = ~np.isin(types[rows], (0, 4, LINESTRING, MULTILINESTRING, POLYGON, MULTIPOLYGON))
        reasons[rows[wrong]] = DROP_WRONG_TYPE
    made: list[FlatGeometry] = []
    with timer.step("project"):
        points = (
            projection.forward_coords(shapely.get_coordinates(geometries[point_rows]))
            if len(point_rows)
            else np.zeros((0, 2))
        )
        if len(point_rows):
            count = len(point_rows)
            made.append(
                FlatGeometry(
                    source_index=point_rows,
                    part_offsets=offsets_from_counts(np.ones(count, dtype=np.int64)),
                    vertex_offsets=offsets_from_counts(np.ones(count, dtype=np.int64)),
                    x=round_half_away(points[:, 0], unit).astype(np.int64),
                    y=round_half_away(points[:, 1], unit).astype(np.int64),
                    roles=np.full(count, ROLE_POINT, dtype=np.uint8),
                )
            )
    if len(line_rows):
        with timer.step("project"):
            line_projected = shapely.transform(
                densify(geometries[line_rows]), projection.forward_coords
            )
        lines = whole_lines(line_projected, unit, tolerance, timer)
        reasons[line_rows[~lines.kept]] = DROP_INVALID
        line_geometry = lines.geometry
        line_geometry.source_index = line_rows[line_geometry.source_index]
        line_geometry.roles = np.full(line_geometry.part_count, ROLE_LINE, dtype=np.uint8)
        made.append(line_geometry)
    if len(area_rows):
        with timer.step("project"):
            area_projected = shapely.transform(
                densify(geometries[area_rows]), projection.forward_coords
            )
        valid = np.asarray(shapely.is_valid(area_projected), dtype=bool)
        if not valid.all():
            area_projected = area_projected.copy()
            area_projected[~valid] = shapely.make_valid(area_projected[~valid])
        parts, part_feature = simple_parts(area_projected, POLYGON)
        area_geometry, kept, _ = finish_polygons(
            parts, part_feature, len(area_rows), unit, tolerance, timer
        )
        reasons[area_rows[~kept]] = DROP_INVALID
        area_geometry.source_index = area_rows[area_geometry.source_index]
        made.append(area_geometry)
    if made:
        whole = _joined(made)
        geometry = take_features(whole, np.argsort(whole.source_index, kind="stable"))
    else:
        geometry = _empty()
    index = geometry.source_index
    kind = np.array([kind_of_row[int(r)] for r in index.tolist()], dtype=np.int64)
    metres = raw.number("height")[index] if "height" in raw.values else np.full(len(index), np.nan)
    heights = height_dm(metres)
    kind_geometry = np.array(
        [
            GEOMETRY_NAMES[int(types[r])] if int(types[r]) in GEOMETRY_NAMES else OTHER
            for r in index.tolist()
        ],
        dtype=object,
    )
    type_of = np.array([str(subtype[r]) for r in index.tolist()], dtype=object)
    other_class = np.array(
        [
            f"{subtype[r]}/{cls[r]}"
            if INFRASTRUCTURE_CODES.get((str(subtype[r]), str(cls[r]))) is None
            else None
            for r in index.tolist()
        ],
        dtype=object,
    )
    parts = np.diff(geometry.part_offsets)

    summarise = Figures(
        _infrastructure_figures,
        {
            "type_of": type_of,
            "geometry": kind_geometry,
            "heights": heights,
            "other_class": other_class,
            "parts": parts,
        },
    )
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={"height_dm": heights},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        labels={"read_by_type_and_geometry": read_by, "left_to_other_layers": left},
        summarise=summarise,
    )


def _infrastructure_figures(
    owned: np.ndarray, *, type_of: Any, geometry: Any, heights: Any, other_class: Any, parts: Any
) -> dict[str, Any]:
    chosen_types = sorted({str(t) for t in type_of.tolist()})
    return {
        "written_by_type_and_geometry": {
            t: {g: int(((type_of[owned] == t) & (geometry[owned] == g)).sum()) for g in GEOMETRIES}
            for t in chosen_types
        },
        "with_height": int((heights[owned] > 0).sum()),
        "with_several_parts": int((parts[owned] > 1).sum()),
        "other_code_by_class": dict(
            sorted(Counter(v for v in other_class[owned].tolist() if v is not None).items())
        ),
        "written_by_geometry": counts(g for g in geometry[owned].tolist()),
    }
