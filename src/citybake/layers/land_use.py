"""The `land_use` layer: what the ground between buildings is used for, one kind per use.

Sources: every `land_use` feature the green layer does not take (it keeps the subtype park
and the class grass), the `land` subtypes shrub, sand, wetland, rock (kind scree for the
classes scree and shingle, rock for any other) and glacier, and the parking polygons of
`infrastructure` (subtype transit, class parking). Other rows of those types are skipped and
not counted. Points and lines of `land` subtypes physical and rock are left to the terrain
point and wall layers and not counted; other points and lines of a kept kind are dropped
and counted. Each
polygon is repaired, rounded at full detail and given whole with its kind; each tile merges
the pieces of each kind on its own, never with another kind, and simplifies them with the
land use tolerance (`citybake.tiles.clip`). A merged polygon is credited to every input
inside it.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import shapely

from citybake.figures import Area
from citybake.geometry import (
    DROP_INVALID,
    DROP_WRONG_TYPE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    densify,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.layers.whole import twice_areas, whole_polygons
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap.schema import LAND_USE_KINDS

NAME = "land_use"
CODE = 8
RAW_TYPES = ("land_use", "land", "infrastructure")
RAW_TYPE = RAW_TYPES[0]
COLUMNS_BY_TYPE = {
    "land_use": ("id", "geometry_wkb", "subtype", "class", "sources"),
    "land": ("id", "geometry_wkb", "subtype", "class", "sources"),
    "infrastructure": ("id", "geometry_wkb", "subtype", "class", "sources"),
}
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "sources")
TOLERANCE_KEY = "land_use"
KINDS = LAND_USE_KINDS  # the kinds a tile's figures are given by

DROP_POINT = "point"
DROP_LINE = "line"
DROP_REASONS = (DROP_POINT, DROP_LINE, DROP_WRONG_TYPE, DROP_INVALID)

K = {name: code for code, name in LAND_USE_KINDS.items()}
GREEN = -1  # left to the green layer
SKIP = -2  # not a land use kind
TERRAIN = -3  # a point or line of `land` physical or rock: the terrain point and wall layers'

# land use subtypes that give one kind whatever the class
BY_SUBTYPE: dict[str, int] = {
    "residential": K["residential"],
    "resource_extraction": K["industrial"],
    "education": K["education"],
    "medical": K["medical"],
    "religious": K["religious"],
    "cemetery": K["cemetery"],
    "golf": K["sport"],
    "winter_sports": K["sport"],
    "pedestrian": K["plaza"],
    "construction": K["construction"],
    "landfill": K["construction"],
    "horticulture": K["garden"],
    "transportation": K["transport"],
    "military": K["military"],
    "entertainment": K["entertainment"],
    "campground": K["entertainment"],
    "agriculture": K["agriculture"],
    "aquaculture": K["agriculture"],
}
# classes of the subtype developed
DEVELOPED: dict[str, int] = {
    "commercial": K["commercial"],
    "retail": K["commercial"],
    "institutional": K["commercial"],
    "industrial": K["industrial"],
    "brownfield": K["construction"],
}
LAND: dict[str, int] = {
    "shrub": K["shrub"],
    "sand": K["sand"],
    "rock": K["rock"],
    "wetland": K["wetland"],
    "glacier": K["glacier"],
}
SCREE_CLASSES = ("scree", "shingle")  # classes of `land` subtype rock of kind scree
TERRAIN_SUBTYPES = ("physical", "rock")  # whose points and lines other layers take


def land_kind(subtype: object, cls: object) -> int:
    """The kind of a `land` feature, SKIP for a subtype of no land use kind."""
    if subtype == "rock" and cls in SCREE_CLASSES:
        return K["scree"]
    return LAND.get(subtype, SKIP) if isinstance(subtype, str) else SKIP


def land_use_kind(subtype: object, cls: object) -> int:
    """The kind of a land use feature, GREEN when the green layer takes it."""
    if subtype == "park" or cls == "grass":
        return GREEN
    if subtype == "developed":
        return DEVELOPED.get(cls, K["other"]) if isinstance(cls, str) else K["other"]
    if subtype == "recreation":
        return K["playground"] if cls == "playground" else K["sport"]
    return BY_SUBTYPE.get(subtype, K["other"]) if isinstance(subtype, str) else K["other"]


def kinds_of(raw: RawLayer) -> np.ndarray:
    """Per row: its kind, GREEN for rows the green layer takes, SKIP for rows of no kind."""
    raw_type = raw.text("raw_type") if "raw_type" in raw.values else None
    subtype = raw.text("subtype")
    cls = raw.text("class")
    kind = np.full(raw.rows, SKIP, dtype=np.int64)
    for n in range(raw.rows):
        t = RAW_TYPE if raw_type is None else raw_type[n]
        st, c = subtype[n], cls[n]
        if t == "land_use":
            kind[n] = land_use_kind(st, c)
        elif t == "land":
            kind[n] = land_kind(st, c)
        elif t == "infrastructure" and st == "transit" and c == "parking":
            kind[n] = K["parking"]
    return kind


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        types = shapely.get_type_id(geometries)
    with timer.step("filter"):
        kind = kinds_of(raw)
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = np.isin(types, (0, 4))
        land_type = raw.text("raw_type") if "raw_type" in raw.values else None
        terrain = (
            np.array(
                [
                    t == "land" and st in TERRAIN_SUBTYPES
                    for t, st in zip(land_type, raw.text("subtype"), strict=True)
                ],
                dtype=bool,
            )
            if land_type is not None
            else np.zeros(raw.rows, dtype=bool)
        )
        kind[terrain & (line | point)] = TERRAIN
        candidate = kind >= 0
        reasons[candidate] = KEPT
        reasons[candidate & ~polygon & ~line & ~point] = DROP_WRONG_TYPE
        reasons[candidate & line] = DROP_LINE
        reasons[candidate & point] = DROP_POINT
        usable = np.flatnonzero(candidate & polygon)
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
    raw_type = raw.text("raw_type") if "raw_type" in raw.values else np.full(raw.rows, RAW_TYPE)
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
        [LAND_USE_KINDS[int(k)] if k >= 0 else None for k in kind.tolist()], dtype=object
    )
    skipped = np.array(
        [
            "as green"
            if k == GREEN
            else "not land use"
            if k == SKIP
            else "as terrain points and walls"
            if k == TERRAIN
            else None
            for k in kind.tolist()
        ],
        dtype=object,
    )
    other = np.array(
        [
            f"{st}/{c}" if k == K["other"] else None
            for st, c, k in zip(subtype, cls, kind, strict=True)
        ],
        dtype=object,
    )

    summarise = Figures(
        _land_use_figures,
        {"out_kind": out_kind, "repaired": repaired, "areas": areas, "unit": unit},
    )

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=out_kind,
        columns={},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        labels={
            "read_by_type_subtype_class": read_by,
            "read_by_kind": read_kind,
            "skipped": skipped,
            "kind_0_by_subtype_and_class": other,
        },
        summarise=summarise,
        tolerance_m=settings.tolerance(TOLERANCE_KEY),
    )


def _land_use_figures(
    owned: np.ndarray, *, out_kind: Any, repaired: Any, areas: Any, unit: Any
) -> dict[str, Any]:
    return {
        "written_by_kind": {
            LAND_USE_KINDS[code]: int((out_kind[owned] == code).sum())
            for code in sorted(set(out_kind[owned].tolist()))
        },
        "repaired_before_merge": int(repaired[owned].sum()),
        "area_km2_inputs": Area(int(areas[owned].sum()), unit),
    }
