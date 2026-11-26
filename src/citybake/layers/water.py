"""The water layers: Overture water to the city file's `water_areas` and `water_lines`.

Dropped: features of subtype `physical` (they exist for labels and overlap the real
water) and points. Polygons are projected, repaired when invalid, rounded at full detail and
given whole, one feature per input; each tile clips them, merges them all together into one
set, so that pieces meeting at seams become one polygon and islands stay holes, and
simplifies them with its border kept (`citybake.tiles.clip`). Lines are simplified, rounded
and cleaned whole and stored with the kind of their class; the tiles cut them.
"""

from __future__ import annotations

from typing import Any

import numpy as np
import shapely

from citybake.figures import Area
from citybake.geometry import (
    DROP_INVALID,
    LINESTRING,
    MULTILINESTRING,
    MULTIPOLYGON,
    POLYGON,
    densify,
)
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.layers.whole import twice_areas, whole_lines, whole_polygons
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
TYPE_NAMES = {0: "point", 1: "line", 3: "polygon", 4: "point", 5: "line", 6: "polygon"}


def line_kind(name: object) -> int:
    return LINE_KIND_BY_CLASS.get(name, 0) if isinstance(name, str) else 0


def _types(raw: RawLayer) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Decoded geometries, the label-only mask and the geometry type of each row."""
    geometries = shapely.from_wkb(raw.column("geometry_wkb"))
    label = raw.text("subtype") == "physical"
    return geometries, label, shapely.get_type_id(geometries)


def _project(geometries: np.ndarray, projection: AreaProjection, timer: StepTimer) -> np.ndarray:
    with timer.step("densify"):
        dense = densify(geometries)
    with timer.step("project"):
        return shapely.transform(dense, projection.forward_coords)


def _read_by(raw: RawLayer, types: np.ndarray) -> np.ndarray:
    """Per row the label of the read figure: its subtype and geometry type."""
    return np.array(
        [
            f"{subtype}/{TYPE_NAMES.get(type_id, 'other')}"
            for subtype, type_id in zip(raw.text("subtype"), types.tolist(), strict=True)
        ],
        dtype=object,
    )


def bake_areas(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, KEPT, dtype=object)
    with timer.step("decode"):
        decoded, label, types = _types(raw)
    with timer.step("filter"):
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = ~polygon & ~line & np.isin(types, (0, 4))
        reasons[~label & ~polygon & ~line & ~point] = DROP_WRONG_TYPE
        reasons[~label & line] = DROP_LINE
        reasons[~label & point] = DROP_POINT
        reasons[label] = DROP_LABEL
        rows = np.flatnonzero(~label & polygon)
    projected = _project(decoded[rows], projection, timer)
    whole = whole_polygons(projected, settings.unit_m, timer)
    reasons[rows[~whole.kept]] = DROP_INVALID
    geometry = whole.geometry
    repaired = whole.repaired[geometry.source_index]
    geometry.source_index = rows[geometry.source_index]
    areas = twice_areas(geometry)
    unit = settings.unit_m

    summarise = Figures(_water_area_figures, {"repaired": repaired, "areas": areas, "unit": unit})

    return LayerOutput(
        name="water_areas",
        code=3,
        geometry=geometry,
        kind=np.zeros(geometry.feature_count, dtype=np.int64),
        columns={},
        reasons=reasons,
        drop_reasons=(DROP_LABEL, DROP_POINT, DROP_LINE, DROP_WRONG_TYPE, DROP_INVALID),
        labels={"read_by_subtype_and_type": _read_by(raw, types)},
        summarise=summarise,
        tolerance_m=settings.tolerance(TOLERANCE_KEY),
    )


def bake_water_lines(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, KEPT, dtype=object)
    with timer.step("decode"):
        decoded, label, types = _types(raw)
    with timer.step("filter"):
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        line = np.isin(types, (LINESTRING, MULTILINESTRING))
        point = ~polygon & ~line & np.isin(types, (0, 4))
        reasons[~label & ~polygon & ~line & ~point] = DROP_WRONG_TYPE
        reasons[~label & polygon] = DROP_POLYGON
        reasons[~label & point] = DROP_POINT
        reasons[label] = DROP_LABEL
        rows = np.flatnonzero(~label & line)
    projected = _project(decoded[rows], projection, timer)
    lines = whole_lines(projected, settings.unit_m, settings.tolerance(TOLERANCE_KEY), timer)
    reasons[rows[lines.right_type & ~lines.kept]] = DROP_INVALID
    reasons[rows[~lines.right_type]] = DROP_WRONG_TYPE
    geometry = lines.geometry
    fallback = lines.fallback[geometry.source_index]
    geometry.source_index = rows[geometry.source_index]
    classes = raw.text("class")[geometry.source_index]
    kind = np.array([line_kind(c) for c in classes], dtype=np.int64)
    outside_table = np.array(
        [isinstance(c, str) and c not in LINE_KIND_BY_CLASS for c in classes], dtype=bool
    )
    parts = np.diff(geometry.part_offsets)

    summarise = Figures(
        _water_line_figures,
        {"kind": kind, "outside_table": outside_table, "parts": parts, "fallback": fallback},
    )

    return LayerOutput(
        name="water_lines",
        code=4,
        geometry=geometry,
        kind=kind,
        columns={},
        reasons=reasons,
        drop_reasons=(DROP_LABEL, DROP_POINT, DROP_POLYGON, DROP_WRONG_TYPE, DROP_INVALID),
        summarise=summarise,
    )


def _water_area_figures(
    owned: np.ndarray, *, repaired: Any, areas: Any, unit: Any
) -> dict[str, Any]:
    return {
        "repaired_before_merge": int(repaired[owned].sum()),
        "area_km2_inputs": Area(int(areas[owned].sum()), unit),
    }


def _water_line_figures(
    owned: np.ndarray, *, kind: Any, outside_table: Any, parts: Any, fallback: Any
) -> dict[str, Any]:
    return {
        "by_kind": {
            WATER_LINE_KINDS[code]: int((kind[owned] == code).sum()) for code in WATER_LINE_KINDS
        },
        "classes_outside_table": int(outside_table[owned].sum()),
        "with_several_parts": int((parts[owned] > 1).sum()),
        "kept_unsimplified": int(fallback[owned].sum()),
    }
