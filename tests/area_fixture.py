"""An area projection for layer tests that place their shapes in metres from a box's
south-west corner: the transverse Mercator anchored at that corner, with the extent
[0, width] x [0, height] reaching to the box's east and north edges. The bake itself always
centres its extent on the anchor (`AreaProjection.for_area`)."""

from __future__ import annotations

from collections.abc import Sequence

import numpy as np

from citybake.projection import AreaProjection, TransverseMercator


def corner_projection(box: Sequence[float]) -> AreaProjection:
    west, south, east, north = (float(v) for v in box)
    tm = TransverseMercator(west, south)
    x, _ = tm.forward(np.array([east]), np.array([south]))
    _, y = tm.forward(np.array([west]), np.array([north]))
    return AreaProjection(tm, (0.0, 0.0, float(x[0]), float(y[0])))
