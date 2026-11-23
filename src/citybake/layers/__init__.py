"""The registry of layers. A new layer is a new module here and one entry in `LAYERS`."""

from __future__ import annotations

from types import ModuleType

from citybake.layers import buildings

LAYERS: dict[str, ModuleType] = {
    buildings.NAME: buildings,
}
