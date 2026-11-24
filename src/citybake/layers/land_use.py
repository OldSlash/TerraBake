"""The `land_use` layer: what the ground between buildings is used for, one kind per use.

Sources: every `land_use` feature the green layer does not take (it keeps the subtype park
and the class grass), the `land` subtypes shrub, sand, rock and wetland, and the parking
polygons of `infrastructure` (subtype transit, class parking). Other rows of those types
are skipped and not counted. Points and lines of a kept kind are dropped and counted. Each
kind goes through the water path on its own (repair, clip, merge, split), never merged
with another kind, then the polygon steps with the land use tolerance. A merged polygon is
credited to every input inside it.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake.geometry import (
    DROP_OUTSIDE,
    DROP_WRONG_TYPE,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    finish_polygons,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.water import merge_in_box
from citybake.projection import LocalProjection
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

DROP_POINT = "point"
DROP_LINE = "line"
DROP_REASONS = (DROP_POINT, DROP_LINE, DROP_WRONG_TYPE, DROP_OUTSIDE)

K = {name: code for code, name in LAND_USE_KINDS.items()}
GREEN = -1  # left to the green layer
SKIP = -2  # not a land use kind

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
    "rock": K["sand"],
    "wetland": K["wetland"],
}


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
            kind[n] = LAND.get(st, SKIP) if isinstance(st, str) else SKIP
        elif t == "infrastructure" and st == "transit" and c == "parking":
            kind[n] = K["parking"]
    return kind


def bake(
    raw: RawLayer, projection: LocalProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    dropped: Counter[str] = Counter()
    with timer.step("filter"):
        kind = kinds_of(raw)
        candidate = kind >= 0
        read = int(candidate.sum())
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        types = shapely.get_type_id(geometries)
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = np.isin(types, (0, 4))
        dropped[DROP_POINT] = int((candidate & point).sum())
        dropped[DROP_LINE] = int((candidate & line).sum())
        dropped[DROP_WRONG_TYPE] = int((candidate & ~polygon & ~line & ~point).sum())
    with timer.step("project"):
        usable = np.flatnonzero(candidate & polygon)
        projected = shapely.transform(geometries[usable], projection.forward_coords)
    polygons: list[np.ndarray] = []
    owners: list[np.ndarray] = []
    kinds: list[np.ndarray] = []
    used_rows: list[np.ndarray] = []
    per_kind: dict[str, dict[str, Any]] = {}
    failed = 0
    repaired = 0
    for code in sorted(LAND_USE_KINDS):
        mask = kind[usable] == code
        if not mask.any():
            continue
        m = merge_in_box(projected[mask], usable[mask], projection, timer)
        dropped[DROP_OUTSIDE] += m.outside
        failed += int(m.failed)
        repaired += m.repaired
        polygons.append(m.polygons)
        owners.append(m.owner)
        kinds.append(np.full(len(m.polygons), code, dtype=np.int64))
        used_rows.append(m.rows)
        per_kind[LAND_USE_KINDS[code]] = {
            "read": int((kind == code).sum()),
            "polygons_into_merge": m.pieces,
            "polygons_out_of_merge": len(m.polygons),
            "outside_the_map_box": m.outside,
            "failed_merge": m.failed,
            "area_km2_after_clipping": round(m.area_clipped / 1e6, 4),
            "area_km2_after_merging": round(m.area_merged / 1e6, 4),
        }
    merged = np.concatenate(polygons) if polygons else np.zeros(0, dtype=object)
    owner = np.concatenate(owners) if owners else np.zeros(0, dtype=np.int64)
    merged_kind = np.concatenate(kinds) if kinds else np.zeros(0, dtype=np.int64)
    geometry, kept, fallback = finish_polygons(
        merged,
        np.arange(len(merged), dtype=np.int64),
        len(merged),
        settings.unit_m,
        settings.tolerance(TOLERANCE_KEY),
        timer,
    )
    out_kind = merged_kind[geometry.source_index]
    geometry.source_index = owner[geometry.source_index]
    geometry.fallbacks = int(fallback.sum())
    for code in sorted(LAND_USE_KINDS):
        entry = per_kind.get(LAND_USE_KINDS[code])
        if entry is None:
            continue
        entry["written"] = int((out_kind == code).sum())
        entry["dropped_after_merge"] = int(((merged_kind == code) & ~kept).sum())
    all_rows = np.concatenate(used_rows) if used_rows else np.zeros(0, dtype=np.int64)
    raw_type = raw.text("raw_type") if "raw_type" in raw.values else np.full(raw.rows, RAW_TYPE)
    other = Counter(
        f"{st}/{c}"
        for st, c, k in zip(raw.text("subtype"), raw.text("class"), kind, strict=True)
        if k == K["other"]
    )
    figures: dict[str, Any] = {
        "read_by_type_subtype_class": _read_by(raw, raw_type, candidate),
        "skipped_as_green": int((kind == GREEN).sum()),
        "skipped_not_land_use": int((kind == SKIP).sum()),
        "by_kind": per_kind,
        "failed_merges": failed,
        "repaired_before_merge": repaired,
        "kind_0_by_subtype_and_class": dict(sorted(other.items())),
        "kept_unsimplified": geometry.fallbacks,
        "holes": int((geometry.roles == 1).sum()),
    }
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=out_kind,
        columns={},
        read=read,
        dropped=dict(dropped),
        figures=figures,
        accounted=len(all_rows),
        source_rows=all_rows,
    )


def _read_by(raw: RawLayer, raw_type: np.ndarray, candidate: np.ndarray) -> dict[str, int]:
    keys = Counter(
        f"{t}/{st}/{c}"
        for t, st, c, used in zip(
            raw_type, raw.text("subtype"), raw.text("class"), candidate, strict=True
        )
        if used
    )
    return dict(sorted(keys.items()))
