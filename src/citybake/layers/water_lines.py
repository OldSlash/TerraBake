"""The `water_lines` layer: rivers, streams, canals and ditches given as lines (see
`water`)."""

from __future__ import annotations

from citybake.geometry import DROP_INVALID, DROP_OUTSIDE
from citybake.layers.water import (
    COLUMNS,
    DROP_LABEL,
    DROP_POINT,
    DROP_POLYGON,
    DROP_WRONG_TYPE,
    RAW_TYPE,
    bake_water_lines,
)

NAME = "water_lines"
CODE = 4
DROP_REASONS = (DROP_LABEL, DROP_POINT, DROP_POLYGON, DROP_WRONG_TYPE, DROP_OUTSIDE, DROP_INVALID)
bake = bake_water_lines

__all__ = ["CODE", "COLUMNS", "DROP_REASONS", "NAME", "RAW_TYPE", "bake"]
