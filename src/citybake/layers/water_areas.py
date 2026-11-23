"""The `water_areas` layer: water polygons merged into one seamless set (see `water`)."""

from __future__ import annotations

from citybake.geometry import DROP_OUTSIDE
from citybake.layers.water import (
    COLUMNS,
    DROP_LABEL,
    DROP_LINE,
    DROP_POINT,
    DROP_WRONG_TYPE,
    RAW_TYPE,
    bake_areas,
)

NAME = "water_areas"
CODE = 3
DROP_REASONS = (DROP_LABEL, DROP_POINT, DROP_LINE, DROP_WRONG_TYPE, DROP_OUTSIDE)
bake = bake_areas

__all__ = ["CODE", "COLUMNS", "DROP_REASONS", "NAME", "RAW_TYPE", "bake"]
