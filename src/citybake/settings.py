"""Bake settings from `bake.toml`: the simplification tolerance of each layer.

The library takes the parsed values; reading the file is the command line's job, but the
check of the values lives here so that every caller gets it.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from citybake.errors import CitybakeError

LAYERS = ("buildings", "roads_rail", "water", "green")


@dataclass(frozen=True)
class BakeSettings:
    tolerances_m: Mapping[str, float]

    def tolerance(self, layer: str) -> float:
        try:
            return self.tolerances_m[layer]
        except KeyError:
            raise CitybakeError(f"bake settings: no tolerance for layer {layer!r}") from None

    @classmethod
    def from_mapping(cls, data: Mapping[str, Any]) -> BakeSettings:
        """Build from the parsed `bake.toml`: a table `[tolerance_m]` with one number per
        layer, in metres, zero or more."""
        raw = data.get("tolerance_m")
        if not isinstance(raw, Mapping):
            raise CitybakeError("bake settings: a table [tolerance_m] is required")
        tolerances: dict[str, float] = {}
        for layer in LAYERS:
            value = raw.get(layer)
            if isinstance(value, bool) or not isinstance(value, int | float):
                raise CitybakeError(f"bake settings: tolerance_m.{layer} must be a number")
            if not math.isfinite(value) or value < 0:
                raise CitybakeError(
                    f"bake settings: tolerance_m.{layer} must be zero or more, not {value}"
                )
            tolerances[layer] = float(value)
        unknown = sorted(set(raw) - set(LAYERS))
        if unknown:
            raise CitybakeError(
                f"bake settings: unknown layer in tolerance_m: {', '.join(unknown)}"
            )
        return cls(tolerances_m=tolerances)
