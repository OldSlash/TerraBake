"""The registry of layers. A new layer is a new module here and one entry in `LAYERS`."""

from __future__ import annotations

from types import ModuleType

from citybake.layers import buildings, segments, water_areas, water_lines

LAYERS: dict[str, ModuleType] = {
    buildings.NAME: buildings,
    segments.NAME: segments,
    water_areas.NAME: water_areas,
    water_lines.NAME: water_lines,
}
