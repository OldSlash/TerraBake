"""The green layer: Overture parks, grass and forest to the city file's `green_areas`.

Sources by kind: parks are `land_use` of subtype park; grass is `land_use` of class grass
and `land` of subtype grass; forest is `land` of subtype forest, `land_cover` of subtype
forest at the level set in the settings, or both. Other features of those types are
skipped and not counted as drops. Each polygon is repaired, rounded at full detail and given
whole with its kind; each tile merges the pieces of each kind on their own, never with
another kind, and simplifies them (`citybake.tiles.clip`). Trees mapped one by one are the
`trees` layer; this layer skips them like any other row it does not take.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import shapely
from shapely.errors import GEOSException

from citybake.figures import Area
from citybake.geometry import (
    DROP_INVALID,
    DROP_WRONG_TYPE,
    MULTIPOLYGON,
    POLYGON,
    densify,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.layers.whole import twice_areas, whole_polygons
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap import LayerArrays
from citymap.schema import GREEN_KINDS

NAME = "green_areas"
CODE = 5
RAW_TYPES = ("land_use", "land", "land_cover")
RAW_TYPE = RAW_TYPES[0]
COLUMNS_BY_TYPE = {
    "land_use": ("id", "geometry_wkb", "subtype", "class", "sources"),
    "land": ("id", "geometry_wkb", "subtype", "class", "sources"),
    "land_cover": ("id", "geometry_wkb", "subtype", "cartography", "sources"),
}
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "cartography", "sources")
TOLERANCE_KEY = "green"
KINDS = GREEN_KINDS  # the kinds a tile's figures are given by

DROP_COARSER = "coarser level"
DROP_REASONS = (DROP_COARSER, DROP_WRONG_TYPE, DROP_INVALID)

KIND_CODES = {name: code for code, name in GREEN_KINDS.items()}
PARK, GRASS, FOREST = KIND_CODES["park"], KIND_CODES["grass"], KIND_CODES["forest"]


def min_zoom(value: object) -> int | None:
    if isinstance(value, dict):
        zoom = value.get("min_zoom")
        return int(zoom) if isinstance(zoom, int | float) else None
    return None


def kinds_of(raw: RawLayer, settings: BakeSettings) -> tuple[np.ndarray, np.ndarray]:
    """Per row: its green kind (0 when it is not green) and whether it is land cover forest
    of a coarser level."""
    raw_type = raw.text("raw_type")
    subtype = raw.text("subtype")
    cls = raw.text("class")
    source = settings.green.forest_source
    kind = np.zeros(raw.rows, dtype=np.int64)
    coarser = np.zeros(raw.rows, dtype=bool)
    zooms = raw.column("cartography") if "cartography" in raw.values else [None] * raw.rows
    for n in range(raw.rows):
        t, st, c = raw_type[n], subtype[n], cls[n]
        if t == "land_use" and st == "park":
            kind[n] = PARK
        elif (t == "land_use" and c == "grass") or (t == "land" and st == "grass"):
            kind[n] = GRASS
        elif t == "land" and st == "forest" and source in ("land", "both"):
            kind[n] = FOREST
        elif t == "land_cover" and st == "forest" and source in ("land_cover", "both"):
            if min_zoom(zooms[n]) == settings.green.land_cover_level:
                kind[n] = FOREST
            else:
                coarser[n] = True
    return kind, coarser


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        types = shapely.get_type_id(geometries)
    with timer.step("filter"):
        kind, coarser = kinds_of(raw, settings)
        candidate = (kind > 0) | coarser
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        reasons[candidate] = KEPT
        reasons[coarser] = DROP_COARSER
        reasons[(kind > 0) & ~polygon] = DROP_WRONG_TYPE
        usable = np.flatnonzero((kind > 0) & polygon)
    with timer.step("densify"):
        dense = densify(geometries[usable])
    with timer.step("project"):
        projected = shapely.transform(dense, projection.forward_coords)
    whole = whole_polygons(projected, settings.unit_m, timer)
    reasons[usable[~whole.kept]] = DROP_INVALID
    geometry = whole.geometry
    repaired = whole.repaired[geometry.source_index]
    geometry.source_index = usable[geometry.source_index]
    out_kind = kind[geometry.source_index]
    areas = twice_areas(geometry)
    unit = settings.unit_m
    raw_type = raw.text("raw_type")
    subtype = raw.text("subtype")
    cls = raw.text("class")
    read_by = np.array(
        [
            f"{t}/{st}/{c}" if used else None
            for t, st, c, used in zip(raw_type, subtype, cls, candidate, strict=True)
        ],
        dtype=object,
    )
    read_kind = np.array(
        [GREEN_KINDS[int(k)] if k > 0 else None for k in kind.tolist()], dtype=object
    )

    summarise = Figures(
        _green_figures,
        {
            "forest_source": settings.green.forest_source,
            "out_kind": out_kind,
            "repaired": repaired,
            "areas": areas,
            "unit": unit,
        },
    )

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=out_kind,
        columns={},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        labels={"read_by_type_subtype_class": read_by, "read_by_kind": read_kind},
        tallies={"skipped_not_green": ~candidate},
        summarise=summarise,
        tolerance_m=settings.tolerance(TOLERANCE_KEY),
    )


def tile_figures(layer: LayerArrays, unit: float) -> dict[str, Any]:
    """The area of forest over park or grass in one tile, from the polygons it holds."""
    kind = np.asarray(layer.kind, dtype=np.int64)
    if not ((kind == FOREST).any() and np.isin(kind, (PARK, GRASS)).any()):
        return {"forest_over_park_or_grass_km2": 0.0}
    polygons = []
    for f in range(layer.feature_count):
        # a feature may hold several outer rings, each followed by its holes (`roles`)
        parts: list[tuple[np.ndarray, list[np.ndarray]]] = []
        for p in range(int(layer.part_offsets[f]), int(layer.part_offsets[f + 1])):
            a, b = int(layer.vertex_offsets[p]), int(layer.vertex_offsets[p + 1])
            ring = np.column_stack([layer.x[a:b], layer.y[a:b]]).astype(np.float64)
            if int(layer.roles[p]) == 0 or not parts:
                parts.append((ring, []))
            else:
                parts[-1][1].append(ring)
        shells = [shapely.Polygon(shell, holes) for shell, holes in parts]
        polygons.append(shapely.make_valid(shapely.MultiPolygon(shells)))
    shapes = np.array(polygons, dtype=object)
    try:
        forest = shapely.union_all(shapes[kind == FOREST])
        lawn = shapely.union_all(shapes[np.isin(kind, (PARK, GRASS))])
        overlap = float(shapely.area(shapely.intersection(forest, lawn)))
    except GEOSException:
        # the figure only; a union GEOS cannot do is taken on the unit grid
        forest = shapely.union_all(shapes[kind == FOREST], grid_size=1.0)
        lawn = shapely.union_all(shapes[np.isin(kind, (PARK, GRASS))], grid_size=1.0)
        overlap = float(shapely.area(shapely.intersection(forest, lawn, grid_size=1.0)))
    return {"forest_over_park_or_grass_km2": overlap * unit * unit / 1e6}


def _green_figures(
    owned: np.ndarray, *, forest_source: Any, out_kind: Any, repaired: Any, areas: Any, unit: Any
) -> dict[str, Any]:
    return {
        "forest_source": forest_source,
        "written_by_kind": {
            GREEN_KINDS[code]: int((out_kind[owned] == code).sum())
            for code in (PARK, GRASS, FOREST)
        },
        "repaired_before_merge": int(repaired[owned].sum()),
        "area_km2_inputs": Area(int(areas[owned].sum()), unit),
    }
