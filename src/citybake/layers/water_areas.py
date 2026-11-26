"""The `water_areas` layer: water polygons given whole, merged into one seamless set in each
tile (see `water`)."""

from __future__ import annotations

from citybake.geometry import DROP_INVALID
from citybake.layers.water import (
    COLUMNS,
    DROP_LABEL,
    DROP_LINE,
    DROP_POINT,
    DROP_WRONG_TYPE,
    RAW_TYPE,
    TOLERANCE_KEY,
    bake_areas,
)

NAME = "water_areas"
CODE = 3
DROP_REASONS = (DROP_LABEL, DROP_POINT, DROP_LINE, DROP_WRONG_TYPE, DROP_INVALID)
bake = bake_areas

__all__ = ["CODE", "COLUMNS", "DROP_REASONS", "NAME", "RAW_TYPE", "TOLERANCE_KEY", "bake"]
