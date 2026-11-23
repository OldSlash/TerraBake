"""The green layer: Overture parks, grass and forest to the city file's `green_areas`.

Sources by kind: parks are `land_use` of subtype park; grass is `land_use` of class grass
and `land` of subtype grass; forest is `land` of subtype forest, `land_cover` of subtype
forest at the level set in the settings, or both. Other features of those types are
skipped and not counted as drops. Each kind is merged on its own (the water path:
repair, clip, merge, split), never with another kind, then all pass the polygon steps.
Trees mapped one by one are the `trees` layer when the settings ask for it, and are
otherwise dropped here and counted.
"""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import shapely

from citybake.geometry import (
    DROP_OUTSIDE,
    DROP_WRONG_TYPE,
    MULTIPOLYGON,
    POLYGON,
    finish_polygons,
    map_box_m,
)
from citybake.layers.base import LayerOutput, RawLayer
from citybake.layers.water import merge_in_box
from citybake.projection import LocalProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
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

DROP_COARSER = "coarser level"
DROP_SINGLE_TREE = "single tree"
DROP_REASONS = (DROP_COARSER, DROP_SINGLE_TREE, DROP_WRONG_TYPE, DROP_OUTSIDE)

KIND_CODES = {name: code for code, name in GREEN_KINDS.items()}
PARK, GRASS, FOREST = KIND_CODES["park"], KIND_CODES["grass"], KIND_CODES["forest"]


def min_zoom(value: object) -> int | None:
    if isinstance(value, dict):
        zoom = value.get("min_zoom")
        return int(zoom) if isinstance(zoom, int | float) else None
    return None


def kinds_of(raw: RawLayer, settings: BakeSettings) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Per row: its green kind (0 when it is not green), whether it is land cover forest of
    a coarser level, and whether it is a single mapped tree."""
    raw_type = raw.text("raw_type")
    subtype = raw.text("subtype")
    cls = raw.text("class")
    source = settings.green.forest_source
    kind = np.zeros(raw.rows, dtype=np.int64)
    coarser = np.zeros(raw.rows, dtype=bool)
    tree = np.zeros(raw.rows, dtype=bool)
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
        elif t == "land" and st == "tree":
            tree[n] = True
    return kind, coarser, tree


def bake(
    raw: RawLayer, projection: LocalProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    dropped: Counter[str] = Counter()
    with timer.step("filter"):
        kind, coarser, tree = kinds_of(raw, settings)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        types = shapely.get_type_id(geometries)
        point_tree = tree & (types == 0)
        single = point_tree if not settings.green.single_trees else np.zeros(raw.rows, bool)
        candidate = (kind > 0) | coarser | single
        read = int(candidate.sum())
        dropped[DROP_COARSER] = int(coarser.sum())
        dropped[DROP_SINGLE_TREE] = int(single.sum())
        polygon = np.isin(types, (POLYGON, MULTIPOLYGON))
        dropped[DROP_WRONG_TYPE] = int(((kind > 0) & ~polygon).sum())
    with timer.step("project"):
        usable = np.flatnonzero((kind > 0) & polygon)
        projected = shapely.transform(geometries[usable], projection.forward_coords)
    merged_polygons: list[np.ndarray] = []
    owners: list[np.ndarray] = []
    kinds: list[np.ndarray] = []
    used_rows: list[np.ndarray] = []
    per_kind: dict[str, dict[str, Any]] = {}
    failed = 0
    repaired = 0
    unions: dict[int, Any] = {}
    for code in (PARK, GRASS, FOREST):
        mask = kind[usable] == code
        rows = usable[mask]
        m = merge_in_box(projected[mask], rows, projection, timer)
        dropped[DROP_OUTSIDE] += m.outside
        failed += int(m.failed)
        repaired += m.repaired
        merged_polygons.append(m.polygons)
        owners.append(m.owner)
        kinds.append(np.full(len(m.polygons), code, dtype=np.int64))
        used_rows.append(m.rows)
        unions[code] = shapely.union_all(m.polygons) if len(m.polygons) else None
        per_kind[GREEN_KINDS[code]] = {
            "read": int((kind == code).sum()),
            "polygons_into_merge": m.pieces,
            "polygons_out_of_merge": len(m.polygons),
            "outside_the_map_box": m.outside,
            "failed_merge": m.failed,
            "area_km2_after_clipping": round(m.area_clipped / 1e6, 4),
            "area_km2_after_merging": round(m.area_merged / 1e6, 4),
        }
    polygons = np.concatenate(merged_polygons) if merged_polygons else np.zeros(0, dtype=object)
    owner = np.concatenate(owners) if owners else np.zeros(0, dtype=np.int64)
    polygon_kind = np.concatenate(kinds) if kinds else np.zeros(0, dtype=np.int64)
    geometry, kept, fallback = finish_polygons(
        polygons,
        np.arange(len(polygons), dtype=np.int64),
        len(polygons),
        settings.unit_m,
        settings.tolerance(TOLERANCE_KEY),
        timer,
    )
    out_kind = polygon_kind[geometry.source_index]
    geometry.source_index = owner[geometry.source_index]
    geometry.fallbacks = int(fallback.sum())
    for code in (PARK, GRASS, FOREST):
        entry = per_kind[GREEN_KINDS[code]]
        entry["written"] = int((out_kind == code).sum())
        entry["dropped_after_merge"] = int(((polygon_kind == code) & ~kept).sum())
    overlap = 0.0
    lawn = [u for u in (unions[PARK], unions[GRASS]) if u is not None]
    if unions[FOREST] is not None and lawn:
        overlap = float(shapely.area(shapely.intersection(unions[FOREST], shapely.union_all(lawn))))
    all_rows = np.concatenate(used_rows) if used_rows else np.zeros(0, dtype=np.int64)
    figures: dict[str, Any] = {
        "read_by_type_subtype_class": _read_by(raw, candidate),
        "skipped_not_green": int((~candidate).sum()),
        "forest_source": settings.green.forest_source,
        "land_cover_level": settings.green.land_cover_level,
        "by_kind": per_kind,
        "failed_merges": failed,
        "repaired_before_merge": repaired,
        "forest_over_park_or_grass_km2": round(overlap / 1e6, 4),
        "box_km2": round(float(map_box_m(projection).area) / 1e6, 4),
        "single_trees": {
            "mapped_points": int(point_tree.sum()),
            "baked_as_layer": settings.green.single_trees,
        },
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


def _read_by(raw: RawLayer, candidate: np.ndarray) -> dict[str, int]:
    keys = Counter(
        f"{t}/{st}/{c}"
        for t, st, c, used in zip(
            raw.text("raw_type"), raw.text("subtype"), raw.text("class"), candidate, strict=True
        )
        if used
    )
    return dict(sorted(keys.items()))
