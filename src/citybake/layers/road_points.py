"""The `road_points` layer: crossings, stops and give-ways as points, with the kind of
marking a crossing has.

Kept: `infrastructure` features of subtype transportation with class crossing, stop or
give_way; every other feature of the type is skipped and not counted. Features that are
not single points are dropped as "not a point", points outside the map box as "outside
the map box". The marking comes from OpenStreetMap's tags in `source_tags`: first
`crossing:markings`, then `crossing`, then `crossing_ref`, the first of them present, by
the tables below, using the first part of a value with several parts separated by `;`.
Stops and give-ways have marking 0.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from typing import Any

import numpy as np
import shapely

from citybake.geometry import DROP_OUTSIDE, FlatGeometry, offsets_from_counts, round_half_away
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap.schema import MARKINGS, ROAD_POINT_KINDS

NAME = "road_points"
CODE = 9
RAW_TYPE = "infrastructure"
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "source_tags", "sources")

DROP_NOT_POINT = "not a point"
DROP_REASONS = (DROP_NOT_POINT, DROP_OUTSIDE)

KIND_CODES = {name: code for code, name in ROAD_POINT_KINDS.items()}
KIND_BY_CLASS = {
    "crossing": KIND_CODES["crossing"],
    "stop": KIND_CODES["stop"],
    "give_way": KIND_CODES["give_way"],
}
MARKING = {name: code for code, name in MARKINGS.items()}
# `crossing:markings`: values not listed are "other"; values starting `zebra:`, `ladder:`
# or `lines:` take their family's code.
MARKINGS_TAG = {
    "yes": MARKING["marked"],
    "no": MARKING["none"],
    "zebra": MARKING["zebra"],
    "ladder": MARKING["ladder"],
    "lines": MARKING["lines"],
    "dashes": MARKING["dashes"],
    "dots": MARKING["dots"],
    "surface": MARKING["surface"],
}
FAMILIES = ("zebra", "ladder", "lines")
# `crossing`: values not listed are "unknown"
CROSSING_TAG = {
    "unmarked": MARKING["none"],
    "no": MARKING["none"],
    "zebra": MARKING["zebra"],
    "marked": MARKING["marked"],
    "uncontrolled": MARKING["marked"],
    "traffic_signals": MARKING["marked"],
}
# `crossing_ref`: values not listed are "unknown"
CROSSING_REF_TAG = {"zebra": MARKING["zebra"]}


def _first_part(value: str) -> str:
    return value.split(";", 1)[0].strip()


def marking_of(tags: dict[str, str]) -> int:
    """The marking code of a crossing from its OpenStreetMap tags."""
    value = tags.get("crossing:markings")
    if value:
        part = _first_part(value)
        family = part.split(":", 1)[0]
        if part in MARKINGS_TAG:
            return MARKINGS_TAG[part]
        if family in FAMILIES:
            return MARKINGS_TAG[family]
        return MARKING["other"]
    value = tags.get("crossing")
    if value:
        return CROSSING_TAG.get(_first_part(value), MARKING["unknown"])
    value = tags.get("crossing_ref")
    if value:
        return CROSSING_REF_TAG.get(_first_part(value), MARKING["unknown"])
    return MARKING["unknown"]


def _tags(value: Any) -> dict[str, str]:
    """A map column's value: pairs from Arrow, a dict, or nothing."""
    if value is None:
        return {}
    if isinstance(value, dict):
        return {str(k): str(v) for k, v in value.items() if v is not None}
    pairs: Iterable[Any] = value
    return {str(k): str(v) for k, v in pairs if v is not None}


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    dropped: Counter[str] = Counter()
    with timer.step("filter"):
        subtype = raw.text("subtype")
        cls = raw.text("class")
        kept = np.array(
            [
                s == "transportation" and c in KIND_BY_CLASS
                for s, c in zip(subtype, cls, strict=True)
            ],
            dtype=bool,
        )
        rows = np.flatnonzero(kept)
        read = len(rows)
        read_by_class = Counter(str(c) for c in cls[rows])
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb")[rows])
        point = shapely.get_type_id(geometries) == 0
        dropped[DROP_NOT_POINT] = int((~point).sum())
        rows, geometries = rows[point], geometries[point]
    with timer.step("project"):
        coords = projection.forward_coords(shapely.get_coordinates(geometries))
    with timer.step("clip"):
        inside = (
            (coords[:, 0] >= projection.extent[0])
            & (coords[:, 0] <= projection.extent[2])
            & (coords[:, 1] >= projection.extent[1])
            & (coords[:, 1] <= projection.extent[3])
        )
        dropped[DROP_OUTSIDE] = int((~inside).sum())
        rows, coords = rows[inside], coords[inside]
    with timer.step("round"):
        x = round_half_away(coords[:, 0], settings.unit_m)
        y = round_half_away(coords[:, 1], settings.unit_m)
    kind = np.array([KIND_BY_CLASS[c] for c in cls[rows]], dtype=np.int64)
    tags = raw.column("source_tags")[rows]
    marking = np.array(
        [
            marking_of(_tags(t)) if k == KIND_CODES["crossing"] else MARKING["unknown"]
            for t, k in zip(tags, kind.tolist(), strict=True)
        ],
        dtype=np.uint8,
    )
    n = len(rows)
    geometry = FlatGeometry(
        source_index=rows,
        part_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        vertex_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        x=x,
        y=y,
        roles=np.zeros(n, dtype=np.uint8),
    )
    crossing = kind == KIND_CODES["crossing"]
    other_values = Counter(
        _tags(t).get("crossing:markings", "")
        for t, m, c in zip(tags, marking.tolist(), crossing.tolist(), strict=True)
        if c and m == MARKING["other"]
    )
    figures: dict[str, Any] = {
        "read_by_class": dict(sorted(read_by_class.items())),
        "written_by_kind": {
            ROAD_POINT_KINDS[k]: int((kind == k).sum()) for k in KIND_BY_CLASS.values()
        },
        "crossings_by_marking": {
            MARKINGS[m]: int((marking[crossing] == m).sum()) for m in sorted(MARKINGS)
        },
        "crossing_markings_values_as_other": dict(sorted(other_values.items())),
    }
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={"marking": marking},
        read=read,
        dropped=dict(dropped),
        figures=figures,
    )
