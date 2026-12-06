"""The registry of layers. A new layer is a new module here and one entry in `LAYERS`.

A module may read several raw types (`RAW_TYPES`, with `COLUMNS_BY_TYPE`). `--layers`
chooses the layers of a bake; with none named, every layer is baked and the infrastructure
layer only when the settings choose types (`default_layers`)."""

from __future__ import annotations

from types import ModuleType

from citybake.layers import (
    buildings,
    green_areas,
    infrastructure,
    land_use,
    road_points,
    segments,
    terrain_points,
    trees,
    walls,
    water_areas,
    water_lines,
)
from citybake.settings import BakeSettings

LAYERS: dict[str, ModuleType] = {
    buildings.NAME: buildings,
    segments.NAME: segments,
    water_areas.NAME: water_areas,
    water_lines.NAME: water_lines,
    green_areas.NAME: green_areas,
    trees.NAME: trees,
    walls.NAME: walls,
    land_use.NAME: land_use,
    road_points.NAME: road_points,
    terrain_points.NAME: terrain_points,
    infrastructure.NAME: infrastructure,
}


def default_layers(settings: BakeSettings) -> list[str]:
    """The layers a bake takes when `--layers` names none: every layer, the infrastructure
    layer only when the settings choose infrastructure types."""
    return [name for name in LAYERS if name != infrastructure.NAME or settings.infrastructure.types]


def raw_types(module: ModuleType) -> tuple[str, ...]:
    """The raw types a layer module reads."""
    return tuple(getattr(module, "RAW_TYPES", (module.RAW_TYPE,)))


def columns_of(module: ModuleType, raw_type: str) -> tuple[str, ...]:
    """The columns a layer module reads from one raw type."""
    by_type = getattr(module, "COLUMNS_BY_TYPE", None)
    return tuple(by_type[raw_type]) if by_type else tuple(module.COLUMNS)
