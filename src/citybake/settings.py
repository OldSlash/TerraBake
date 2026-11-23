"""Bake settings from `bake.toml`, checked.

The library takes the parsed values; reading the file is the command line's job, but the
checks live here so that every caller gets them.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from citybake.errors import CitybakeError
from citymap.schema import RAIL_CLASSES, ROAD_CLASSES

LAYERS = ("buildings", "segments", "water", "green")
# tolerances a settings file may leave out, with their defaults
OPTIONAL_TOLERANCES = {"land_use": 2.0}


def _number(table: Mapping[str, Any], key: str, where: str, minimum: float = 0.0) -> float:
    value = table.get(key)
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise CitybakeError(f"bake settings: {where}.{key} must be a number")
    if not math.isfinite(value) or value < minimum:
        raise CitybakeError(f"bake settings: {where}.{key} must be {minimum} or more, not {value}")
    return float(value)


def _table(data: Mapping[str, Any], key: str) -> Mapping[str, Any]:
    value = data.get(key)
    if not isinstance(value, Mapping):
        raise CitybakeError(f"bake settings: a table [{key}] is required")
    return value


@dataclass(frozen=True)
class BuildingSettings:
    min_area_m2: float = 10.0
    min_hole_area_m2: float = 20.0
    floor_height_m: float = 3.0
    fallback_height_m: float = 6.0
    class_height_m: Mapping[str, float] = field(default_factory=dict)


@dataclass(frozen=True)
class SegmentSettings:
    """The road and rail classes to bake; None means every class."""

    road_classes: tuple[str, ...] | None = None
    rail_classes: tuple[str, ...] | None = None


def _classes(
    table: Mapping[str, Any], key: str, allowed: Mapping[int, str]
) -> tuple[str, ...] | None:
    if key not in table:
        return None
    value = table[key]
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise CitybakeError(f"bake settings: segments.{key} must be a list of class names")
    names = set(allowed.values())
    unknown = sorted(set(value) - names)
    if unknown:
        raise CitybakeError(
            f"bake settings: segments.{key} names unknown classes: {', '.join(unknown)}"
        )
    return tuple(value)


FOREST_SOURCES = ("land_cover", "land", "both")


@dataclass(frozen=True)
class GreenSettings:
    """Where forest comes from, which land cover level is used (the `min_zoom` of the
    level; 8 is the finer of the two levels in the release files), whether single mapped
    trees become a layer, and the spacing of the template tree grid."""

    forest_source: str = "land_cover"
    land_cover_level: int = 8
    single_trees: bool = False
    tree_spacing_m: float = 20.0


@dataclass(frozen=True)
class HeightSettings:
    """The rules that give road and rail vertices their heights (`citybake.heights`):
    heights and depths per level, deck thickness, clearances, and the highest grade of each
    group of classes. Starting values, judged from pictures."""

    height_per_level_m: float = 6.5
    low_bridge_m: float = 3.0
    tunnel_depth_per_level_m: float = 8.0
    open_depth_per_level_m: float = 6.5
    portal_depth_m: float = 6.5
    deck_thickness_m: float = 1.5
    light_deck_thickness_m: float = 0.6
    clearance_road_m: float = 5.0
    clearance_rail_m: float = 6.0
    clearance_light_m: float = 2.5
    grade_motorway: float = 0.05
    grade_motorway_link: float = 0.07
    grade_trunk_primary: float = 0.06
    grade_road: float = 0.08
    grade_rail: float = 0.035
    grade_light: float = 0.08
    grade_steps: float = 0.5

    def as_dict(self) -> dict[str, float]:
        return {name: getattr(self, name) for name in HEIGHT_KEYS}


HEIGHT_KEYS = tuple(HeightSettings.__dataclass_fields__)


def _heights(data: Mapping[str, Any]) -> HeightSettings:
    table = data.get("heights", {})
    if not isinstance(table, Mapping):
        raise CitybakeError("bake settings: [heights] must be a table")
    unknown = sorted(set(table) - set(HEIGHT_KEYS))
    if unknown:
        raise CitybakeError(f"bake settings: unknown keys in heights: {', '.join(unknown)}")
    defaults = HeightSettings()
    values = {
        key: _number(table, key, "heights") if key in table else getattr(defaults, key)
        for key in HEIGHT_KEYS
    }
    for key, value in values.items():
        if key.startswith("grade_") and value <= 0:
            raise CitybakeError(f"bake settings: heights.{key} must be above 0")
    return HeightSettings(**values)


@dataclass(frozen=True)
class WallSettings:
    """Walls (`citybake.layers.walls`): the simplification tolerance and the height of each
    kind where the data gives none. Wall and retaining wall are the medians of the measured
    walls in Tokyo and Osaka; the city wall height is an estimate."""

    tolerance_m: float = 0.5
    wall_m: float = 2.0
    retaining_wall_m: float = 1.0
    city_wall_m: float = 6.0

    def as_dict(self) -> dict[str, float]:
        return {name: getattr(self, name) for name in WALL_KEYS}


WALL_KEYS = tuple(WallSettings.__dataclass_fields__)


def _walls(data: Mapping[str, Any]) -> WallSettings:
    table = data.get("walls", {})
    if not isinstance(table, Mapping):
        raise CitybakeError("bake settings: [walls] must be a table")
    unknown = sorted(set(table) - set(WALL_KEYS))
    if unknown:
        raise CitybakeError(f"bake settings: unknown keys in walls: {', '.join(unknown)}")
    defaults = WallSettings()
    values = {
        key: _number(table, key, "walls") if key in table else getattr(defaults, key)
        for key in WALL_KEYS
    }
    for key, value in values.items():
        if key != "tolerance_m" and value <= 0:
            raise CitybakeError(f"bake settings: walls.{key} must be above 0")
    return WallSettings(**values)


@dataclass(frozen=True)
class BakeSettings:
    tolerances_m: Mapping[str, float]
    unit_m: float = 0.1
    block_m: float = 2000.0
    zstd_level: int = 19
    buildings: BuildingSettings = field(default_factory=BuildingSettings)
    segments: SegmentSettings = field(default_factory=SegmentSettings)
    green: GreenSettings = field(default_factory=GreenSettings)
    heights: HeightSettings = field(default_factory=HeightSettings)
    walls: WallSettings = field(default_factory=WallSettings)
    tool_source: str = ""

    def tolerance(self, layer: str) -> float:
        if layer in self.tolerances_m:
            return self.tolerances_m[layer]
        if layer in OPTIONAL_TOLERANCES:
            return OPTIONAL_TOLERANCES[layer]
        raise CitybakeError(f"bake settings: no tolerance for layer {layer!r}")

    def as_dict(self) -> dict[str, Any]:
        """The settings as written into a city file's header and the report."""
        return {
            "unit_m": self.unit_m,
            "block_m": self.block_m,
            "zstd_level": self.zstd_level,
            "tolerance_m": {**OPTIONAL_TOLERANCES, **self.tolerances_m},
            "buildings": {
                "min_area_m2": self.buildings.min_area_m2,
                "min_hole_area_m2": self.buildings.min_hole_area_m2,
                "floor_height_m": self.buildings.floor_height_m,
                "fallback_height_m": self.buildings.fallback_height_m,
                "class_height_m": dict(sorted(self.buildings.class_height_m.items())),
            },
            "green": {
                "forest_source": self.green.forest_source,
                "land_cover_level": self.green.land_cover_level,
                "single_trees": self.green.single_trees,
                "tree_spacing_m": self.green.tree_spacing_m,
            },
            "heights": self.heights.as_dict(),
            "walls": self.walls.as_dict(),
            "segments": {
                "road_classes": "all"
                if self.segments.road_classes is None
                else list(self.segments.road_classes),
                "rail_classes": "all"
                if self.segments.rail_classes is None
                else list(self.segments.rail_classes),
            },
        }

    @classmethod
    def from_mapping(cls, data: Mapping[str, Any]) -> BakeSettings:
        """Build from the parsed `bake.toml`. `[tolerance_m]` is required; `[format]`,
        `[buildings]` and `[tool]` fall back to their defaults when absent."""
        raw = _table(data, "tolerance_m")
        tolerances = {layer: _number(raw, layer, "tolerance_m") for layer in LAYERS}
        tolerances |= {
            layer: _number(raw, layer, "tolerance_m")
            for layer in OPTIONAL_TOLERANCES
            if layer in raw
        }
        unknown = sorted(set(raw) - set(LAYERS) - set(OPTIONAL_TOLERANCES))
        if unknown:
            raise CitybakeError(
                f"bake settings: unknown layer in tolerance_m: {', '.join(unknown)}"
            )
        fmt = data.get("format", {})
        unit = _number(fmt, "unit_m", "format") if "unit_m" in fmt else 0.1
        block = _number(fmt, "block_m", "format") if "block_m" in fmt else 2000.0
        level = fmt.get("zstd_level", 19)
        if unit <= 0 or block <= 0:
            raise CitybakeError("bake settings: format.unit_m and format.block_m must be above 0")
        if isinstance(level, bool) or not isinstance(level, int) or not 1 <= level <= 19:
            raise CitybakeError("bake settings: format.zstd_level must be a whole number 1 to 19")
        b = data.get("buildings", {})
        classes_raw = b.get("class_height_m", {})
        if not isinstance(classes_raw, Mapping):
            raise CitybakeError("bake settings: buildings.class_height_m must be a table")
        classes = {
            str(name): _number(classes_raw, name, "buildings.class_height_m")
            for name in classes_raw
        }
        defaults = BuildingSettings()
        buildings = BuildingSettings(
            min_area_m2=_number(b, "min_area_m2", "buildings")
            if "min_area_m2" in b
            else defaults.min_area_m2,
            min_hole_area_m2=_number(b, "min_hole_area_m2", "buildings")
            if "min_hole_area_m2" in b
            else defaults.min_hole_area_m2,
            floor_height_m=_number(b, "floor_height_m", "buildings")
            if "floor_height_m" in b
            else defaults.floor_height_m,
            fallback_height_m=_number(b, "fallback_height_m", "buildings")
            if "fallback_height_m" in b
            else defaults.fallback_height_m,
            class_height_m=classes,
        )
        seg = data.get("segments", {})
        if not isinstance(seg, Mapping):
            raise CitybakeError("bake settings: [segments] must be a table")
        segments = SegmentSettings(
            road_classes=_classes(seg, "road_classes", ROAD_CLASSES),
            rail_classes=_classes(seg, "rail_classes", RAIL_CLASSES),
        )
        g = data.get("green", {})
        if not isinstance(g, Mapping):
            raise CitybakeError("bake settings: [green] must be a table")
        source = g.get("forest_source", "land_cover")
        if source not in FOREST_SOURCES:
            raise CitybakeError(
                f"bake settings: green.forest_source must be one of {', '.join(FOREST_SOURCES)}, "
                f"not {source!r}"
            )
        cover_level = g.get("land_cover_level", 8)
        if isinstance(cover_level, bool) or not isinstance(cover_level, int) or cover_level < 0:
            raise CitybakeError("bake settings: green.land_cover_level must be a whole number")
        single = g.get("single_trees", False)
        if not isinstance(single, bool):
            raise CitybakeError("bake settings: green.single_trees must be true or false")
        spacing = _number(g, "tree_spacing_m", "green", 1.0) if "tree_spacing_m" in g else 20.0
        green = GreenSettings(str(source), cover_level, single, spacing)
        tool = data.get("tool", {})
        tool_source = tool.get("source", "") if isinstance(tool, Mapping) else ""
        return cls(
            tolerances_m=tolerances,
            unit_m=unit,
            block_m=block,
            zstd_level=level,
            buildings=buildings,
            segments=segments,
            green=green,
            heights=_heights(data),
            walls=_walls(data),
            tool_source=str(tool_source),
        )
