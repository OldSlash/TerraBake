"""The `terrain_points` layer: summits, passes and other named points of the ground, one
vertex each, with the elevation the data states.

Kept: the points of `land` with subtype physical, kind by class (peak, saddle, volcano,
hill, cliff, cave entrance; any other class kind 0, counted by class in the figures), and
every point of `land` with subtype rock, kind rock. Lines and polygons of these subtypes
belong to the wall and land use layers and are neither taken nor counted here; other rows of
`land` are skipped and not counted. The stated `elevation` (metres above sea level) becomes
the one value of the list column `zs` in decimetres, halves away from zero; a point without
one has an empty `zs`. Nothing is read from the terrain file. Each point goes to the tile
that owns its vertex (`citybake.tiles`); in a file with a whole-map block every terrain
point lies in it (`citymap.schema.WHOLE_MAP_LAYERS`).
"""

from __future__ import annotations

from typing import Any

import numpy as np
import shapely

from citybake.figures import counts
from citybake.geometry import FlatGeometry, offsets_from_counts, round_half_away
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer
from citymap import ListValues
from citymap.schema import TERRAIN_POINT_KINDS, TERRAIN_POINTS

NAME = "terrain_points"
CODE = TERRAIN_POINTS
RAW_TYPE = "land"
COLUMNS = ("id", "geometry_wkb", "subtype", "class", "elevation", "sources")
DROP_REASONS: tuple[str, ...] = ()

KIND_CODES = {name: code for code, name in TERRAIN_POINT_KINDS.items()}
KIND_BY_CLASS = {
    "peak": KIND_CODES["peak"],
    "saddle": KIND_CODES["saddle"],
    "volcano": KIND_CODES["volcano"],
    "hill": KIND_CODES["hill"],
    "cliff": KIND_CODES["cliff"],
    "cave_entrance": KIND_CODES["cave_entrance"],
}
OTHER = KIND_CODES["other"]
ROCK = KIND_CODES["rock"]
SUBTYPES = ("physical", "rock")


def kind_of(subtype: object, cls: object) -> int:
    """The kind of a point of `land` with subtype physical or rock."""
    if subtype == "rock":
        return ROCK
    return KIND_BY_CLASS.get(cls, OTHER) if isinstance(cls, str) else OTHER


def elevation_dm(metres: np.ndarray) -> np.ndarray:
    """Elevations in metres as whole decimetres, halves away from zero."""
    return round_half_away(metres, 0.1)


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        subtype = raw.text("subtype")
        cls = raw.text("class")
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        point = shapely.get_type_id(geometries) == 0
        wanted = np.array([s in SUBTYPES for s in subtype], dtype=bool) & point
        rows = np.flatnonzero(wanted)
        reasons[rows] = KEPT
        read_by = np.full(raw.rows, None, dtype=object)
        read_by[rows] = [f"{s}/{c}" for s, c in zip(subtype[rows], cls[rows], strict=True)]
    with timer.step("project"):
        coords = projection.forward_coords(shapely.get_coordinates(geometries[rows]))
    with timer.step("round"):
        x = round_half_away(coords[:, 0], settings.unit_m)
        y = round_half_away(coords[:, 1], settings.unit_m)
    kind = np.array(
        [kind_of(s, c) for s, c in zip(subtype[rows], cls[rows], strict=True)], dtype=np.int64
    )
    metres = (
        raw.number("elevation")[rows] if "elevation" in raw.values else np.full(len(rows), np.nan)
    )
    stated = np.isfinite(metres)
    n = len(rows)
    geometry = FlatGeometry(
        source_index=rows,
        part_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        vertex_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        x=x,
        y=y,
        roles=np.zeros(n, dtype=np.uint8),
    )
    zs = ListValues(
        offsets=offsets_from_counts(stated.astype(np.int64)),
        values=elevation_dm(metres[stated]).astype(np.int64),
    )
    other_class = np.array(
        [str(c) if k == OTHER else None for c, k in zip(cls[rows], kind.tolist(), strict=True)],
        dtype=object,
    )

    summarise = Figures(
        _terrain_point_figures, {"kind": kind, "stated": stated, "other_class": other_class}
    )

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=kind,
        columns={},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        lists={"zs": zs},
        labels={"read_by_subtype_and_class": read_by},
        summarise=summarise,
    )


def _terrain_point_figures(
    owned: np.ndarray, *, kind: Any, stated: Any, other_class: Any
) -> dict[str, Any]:
    k_of, s_of = kind[owned], stated[owned]
    return {
        "written_by_kind": {
            TERRAIN_POINT_KINDS[k]: int((k_of == k).sum()) for k in sorted(TERRAIN_POINT_KINDS)
        },
        "with_elevation_by_kind": {
            TERRAIN_POINT_KINDS[k]: int(((k_of == k) & s_of).sum())
            for k in sorted(TERRAIN_POINT_KINDS)
        },
        "with_elevation": int(s_of.sum()),
        "kind_0_by_class": counts(v for v in other_class[owned].tolist() if v is not None),
    }
