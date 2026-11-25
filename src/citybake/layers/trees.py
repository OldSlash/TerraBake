"""The `trees` layer: trees mapped one by one (`land` of subtype tree, given as points),
written whenever the bake includes the layer. Other rows of `land` are skipped and not
counted; a tree point outside the box is dropped and counted."""

from __future__ import annotations

from collections import Counter

import numpy as np
import shapely

from citybake.geometry import DROP_OUTSIDE, FlatGeometry, offsets_from_counts, round_half_away
from citybake.layers.base import LayerOutput, RawLayer
from citybake.projection import AreaProjection
from citybake.settings import BakeSettings
from citybake.timing import StepTimer

NAME = "trees"
CODE = 6
RAW_TYPE = "land"
COLUMNS = ("id", "geometry_wkb", "subtype", "sources")
DROP_REASONS = (DROP_OUTSIDE,)


def bake(
    raw: RawLayer, projection: AreaProjection, settings: BakeSettings, timer: StepTimer
) -> LayerOutput:
    dropped: Counter[str] = Counter()
    with timer.step("decode"):
        geometries = shapely.from_wkb(raw.column("geometry_wkb"))
        tree = (raw.text("subtype") == "tree") & (shapely.get_type_id(geometries) == 0)
        rows = np.flatnonzero(tree)
    with timer.step("project"):
        coords = projection.forward_coords(shapely.get_coordinates(geometries[rows]))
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
    n = len(rows)
    geometry = FlatGeometry(
        source_index=rows,
        part_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        vertex_offsets=offsets_from_counts(np.ones(n, dtype=np.int64)),
        x=x,
        y=y,
        roles=np.zeros(n, dtype=np.uint8),
    )
    return LayerOutput(
        name=NAME,
        code=CODE,
        geometry=geometry,
        kind=np.zeros(n, dtype=np.int64),
        columns={},
        read=len(tree.nonzero()[0]),
        dropped=dict(dropped),
        figures={"mapped_points": int(tree.sum()), "written": n},
    )
