"""The `trees` layer: trees mapped one by one (`land` of subtype tree, given as points),
written whenever the bake includes the layer. Other rows of `land` are skipped and not
counted. Each tree goes to the tile that owns its point (`citybake.tiles`)."""

from __future__ import annotations

from typing import Any

import numpy as np
import shapely

from citybake.geometry import FlatGeometry, offsets_from_counts, round_half_away
from citybake.layers.base import KEPT, Figures, LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer

NAME = "trees"
CODE = 6
RAW_TYPE = "land"
COLUMNS = ("id", "geometry_wkb", "subtype", "sources")
DROP_REASONS: tuple[str, ...] = ()


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    reasons = np.full(raw.rows, None, dtype=object)
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        tree = (raw.text("subtype") == "tree") & (shapely.get_type_id(geometries) == 0)
        rows = np.flatnonzero(tree)
        reasons[rows] = KEPT
    with timer.step("project"):
        coords = projection.forward_coords(shapely.get_coordinates(geometries[rows]))
    with timer.step("round"):
        x = round_half_away(coords[:, 0], settings.unit_m)
        y = round_half_away(coords[:, 1], settings.unit_m)
    n = len(rows)
    geometry = FlatGeometry(
        source_index=rows,
        part_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        vertex_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        x=x,
        y=y,
        roles=np.zeros(n, dtype=np.uint8),
    )

    summarise = Figures(_tree_figures, {})

    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=np.zeros(n, dtype=np.int64),
        columns={},
        reasons=reasons,
        drop_reasons=DROP_REASONS,
        tallies={"mapped_points": tree},
        summarise=summarise,
    )


def _tree_figures(owned: np.ndarray) -> dict[str, Any]:
    return {"written": int(owned.sum())}
