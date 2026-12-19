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
from citybake.tiles.grid import MODES, edge_units
from citymap.schema import INFRASTRUCTURE_TYPES, RAIL_CLASSES, ROAD_CLASSES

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
    """The road and rail classes to bake (None means every class), and whether the road graph
    is baked: the connectors as nodes on the segments' vertices."""

    road_classes: tuple[str, ...] | None = None
    rail_classes: tuple[str, ...] | None = None
    graph: bool = False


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
    """Where forest comes from and which land cover level is used (the `min_zoom` of the
    level; 8 is the finer of the two levels in the release files). Trees mapped one by one
    are the `trees` layer, with no setting; template trees are the viewer's."""

    forest_source: str = "land_cover"
    land_cover_level: int = 8


GREEN_KEYS = tuple(GreenSettings.__dataclass_fields__)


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
    reach_m: float = 1400.0

    def as_dict(self) -> dict[str, float]:
        return {name: getattr(self, name) for name in HEIGHT_KEYS}

    @property
    def lowest_grade(self) -> float:
        return min(getattr(self, name) for name in HEIGHT_KEYS if name.startswith("grade_"))

    @property
    def allowance_m(self) -> float:
        """The largest allowance (grade times length, in metres of height) a bound may
        use: the reach times the lowest grade, so that a bound travels at most the reach."""
        return self.reach_m * self.lowest_grade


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
        if (key.startswith("grade_") or key == "reach_m") and value <= 0:
            raise CitybakeError(f"bake settings: heights.{key} must be above 0")
    return HeightSettings(**values)


def check_reach(heights: HeightSettings, tiles: TileSettings) -> None:
    """A vertex's height depends on the network within twice the reach of the height rules
    (`citybake.heights`), so the margin a chunk reads around its tiles must hold that."""
    if tiles.margin_m < 2.0 * heights.reach_m:
        raise CitybakeError(
            f"bake settings: tiles.margin_m ({tiles.margin_m:g} m) must be at least twice "
            f"heights.reach_m ({heights.reach_m:g} m): heights depend on the network within "
            "twice the reach"
        )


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
class InfrastructureSettings:
    """The infrastructure to bake (`citybake.layers.infrastructure`): the types of Overture's
    `infrastructure` (`citymap.schema.INFRASTRUCTURE_TYPES`), none by default, and the
    simplification tolerance of its lines and areas. With no type the layer is not baked and
    the header does not name the setting."""

    types: tuple[str, ...] = ()
    tolerance_m: float = 0.5

    def as_dict(self) -> dict[str, Any]:
        return {"types": list(self.types), "tolerance_m": self.tolerance_m}


INFRASTRUCTURE_KEYS = tuple(InfrastructureSettings.__dataclass_fields__)


def _infrastructure(data: Mapping[str, Any]) -> InfrastructureSettings:
    table = data.get("infrastructure", {})
    if not isinstance(table, Mapping):
        raise CitybakeError("bake settings: [infrastructure] must be a table")
    unknown = sorted(set(table) - set(INFRASTRUCTURE_KEYS))
    if unknown:
        raise CitybakeError(
            "bake settings: unknown keys in infrastructure: "
            + ", ".join(f"infrastructure.{key}" for key in unknown)
        )
    chosen = table.get("types", [])
    if not isinstance(chosen, list) or any(not isinstance(name, str) for name in chosen):  # pyright: ignore[reportUnknownVariableType]
        raise CitybakeError("bake settings: infrastructure.types must be a list of type names")
    names: list[str] = list(chosen)  # pyright: ignore[reportUnknownArgumentType]
    unlisted = [name for name in names if name not in INFRASTRUCTURE_TYPES]
    if unlisted:
        raise CitybakeError(
            f"bake settings: infrastructure.types names {', '.join(repr(n) for n in unlisted)}; "
            f"the types are {', '.join(INFRASTRUCTURE_TYPES)}"
        )
    defaults = InfrastructureSettings()
    tolerance = (
        _number(table, "tolerance_m", "infrastructure")
        if "tolerance_m" in table
        else defaults.tolerance_m
    )
    return InfrastructureSettings(
        types=tuple(name for name in INFRASTRUCTURE_TYPES if name in names), tolerance_m=tolerance
    )


@dataclass(frozen=True)
class TileSettings:
    """How an area is cut into tiles and baked (`[tiles]`): the mode (`point`: tiles counted
    from the area's anchor; `grid`: tiles of the world's strips of 1°), the tile edge in
    metres, the margin in metres around a chunk's tiles for the segment network (and around
    the area's tiles for the fetch), and the chunk side in tiles."""

    mode: str = "point"
    size_m: float = 1000.0
    margin_m: float = 3000.0
    chunk: int = 8

    def as_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "size_m": self.size_m,
            "margin_m": self.margin_m,
            "chunk": self.chunk,
        }


TILE_KEYS = tuple(TileSettings.__dataclass_fields__)


def _tiles(data: Mapping[str, Any], unit_m: float) -> TileSettings:
    table = data.get("tiles", {})
    if not isinstance(table, Mapping):
        raise CitybakeError("bake settings: [tiles] must be a table")
    unknown = sorted(set(table) - set(TILE_KEYS))
    if unknown:
        raise CitybakeError(
            "bake settings: unknown keys in tiles: " + ", ".join(f"tiles.{key}" for key in unknown)
        )
    defaults = TileSettings()
    mode = table.get("mode", defaults.mode)
    if mode not in MODES:
        raise CitybakeError(
            f"bake settings: tiles.mode must be one of {', '.join(MODES)}, not {mode!r}"
        )
    size = _number(table, "size_m", "tiles") if "size_m" in table else defaults.size_m
    if size <= 0:
        raise CitybakeError("bake settings: tiles.size_m must be above 0")
    try:
        edge_units(size, unit_m)
    except CitybakeError as error:
        raise CitybakeError(f"bake settings: tiles.size_m: {error}") from error
    margin = _number(table, "margin_m", "tiles") if "margin_m" in table else defaults.margin_m
    chunk = table.get("chunk", defaults.chunk)
    if isinstance(chunk, bool) or not isinstance(chunk, int) or chunk <= 0:
        raise CitybakeError(
            f"bake settings: tiles.chunk must be a whole number of tiles above 0, not {chunk!r}"
        )
    return TileSettings(mode=str(mode), size_m=size, margin_m=margin, chunk=chunk)


@dataclass(frozen=True)
class OutputSettings:
    """What the bake writes (`[output]`): the tile set always; with `join` also the joined
    file of the area, keeping the tiles only with `keep_tiles`."""

    join: bool = False
    keep_tiles: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {"join": self.join, "keep_tiles": self.keep_tiles}


OUTPUT_KEYS = tuple(OutputSettings.__dataclass_fields__)


def _output(data: Mapping[str, Any]) -> OutputSettings:
    table = data.get("output", {})
    if not isinstance(table, Mapping):
        raise CitybakeError("bake settings: [output] must be a table")
    unknown = sorted(set(table) - set(OUTPUT_KEYS))
    if unknown:
        raise CitybakeError(
            "bake settings: unknown keys in output: "
            + ", ".join(f"output.{key}" for key in unknown)
        )
    values: dict[str, bool] = {}
    for key in OUTPUT_KEYS:
        value = table.get(key, getattr(OutputSettings(), key))
        if not isinstance(value, bool):
            raise CitybakeError(f"bake settings: output.{key} must be true or false")
        values[key] = value
    return OutputSettings(**values)


def _check_join(unit_m: float, block_m: float, tiles: TileSettings, output: OutputSettings) -> None:
    """A joined file's blocks must be a whole number of tiles, so that they line up with
    the tiles it was joined from; tile files hold one block and do not need it."""
    if not output.join:
        return
    edge = edge_units(tiles.size_m, unit_m)
    try:
        block = edge_units(block_m, unit_m)
    except CitybakeError:
        block = 0
    if block == 0 or block % edge != 0:
        raise CitybakeError(
            f"bake settings: with output.join, format.block_m ({block_m:g} m) must be a whole "
            f"number of tile edges, tiles.size_m ({tiles.size_m:g} m)"
        )


EXTRAS = {
    "street_names": "Primary road names linked to segment rows",
    "places": "Place points with categories, names and source credits",
    "roof_shape": "Observed roof shape for each building",
    "facade_material": "Observed facade material for each building",
    "num_floors": "Observed floor count for each building",
    "building_names": "Primary building names",
    "speed_limits": "Segment speed limits with units and conditions",
    "prohibited_transitions": "Prohibited turn sequences with source IDs and conditions",
    "operating_status": "Place operating status by ID, including sources",
}
# the `[extras]` keys only the native baker bakes: read like the others, and a bake by this
# baker with one of them on stops (`check_reference_extras`)
NATIVE_EXTRAS = ("building_names", "speed_limits", "prohibited_transitions", "operating_status")


def _extras(data: Mapping[str, Any]) -> tuple[str, ...]:
    values = data.get("extras", {})
    if not isinstance(values, Mapping):
        raise CitybakeError("bake settings: [extras] must be a table")
    for key, value in values.items():
        if key not in EXTRAS or not isinstance(value, bool):
            raise CitybakeError(f"bake settings: invalid extras.{key}")
    return tuple(k for k in EXTRAS if values.get(k))


def check_reference_extras(settings: BakeSettings) -> None:
    """Stop a bake by this baker, before it reads any data, when a field only the native
    baker bakes is on (`NATIVE_EXTRAS`)."""
    on = [f"extras.{key}" for key in settings.extras if key in NATIVE_EXTRAS]
    if not on:
        return
    one = len(on) == 1
    raise CitybakeError(
        f"bake settings: {' and '.join(on)} {'is' if one else 'are'} on, and only the native "
        f"baker (citybake-rs) bakes {'it' if one else 'them'}; set {'it' if one else 'them'} "
        "to false to bake with citybake"
    )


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
    infrastructure: InfrastructureSettings = field(default_factory=InfrastructureSettings)
    tiles: TileSettings = field(default_factory=TileSettings)
    output: OutputSettings = field(default_factory=OutputSettings)
    tool_source: str = ""
    extras: tuple[str, ...] = ()

    def tolerance(self, layer: str) -> float:
        if layer in self.tolerances_m:
            return self.tolerances_m[layer]
        if layer in OPTIONAL_TOLERANCES:
            return OPTIONAL_TOLERANCES[layer]
        raise CitybakeError(f"bake settings: no tolerance for layer {layer!r}")

    def as_dict(self) -> dict[str, Any]:
        """Every setting, `[tiles]` and `[output]` included: the form of a set's index and
        report. A tile's or joined file's header takes `header_dict`."""
        return {
            **self.header_dict(),
            "tiles": self.tiles.as_dict(),
            "output": self.output.as_dict(),
            # a field only the native baker bakes is named only when on, as the native
            # baker's notice names it
            "extras": {
                k: k in self.extras for k in EXTRAS if k not in NATIVE_EXTRAS or k in self.extras
            },
        }

    def header_dict(self) -> dict[str, Any]:
        """The settings as written into a city file's header: everything but `[tiles]` and
        `[output]`. The tile mode and edge are in a tile's own `tile` object; the margin, the
        chunk size and the output choice must not change a byte of a tile."""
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
                # named only when on, so that a bake without the graph keeps its bytes
                **({"graph": True} if self.segments.graph else {}),
            },
            # named only when types are chosen, so that a bake without them keeps its bytes
            **(
                {"infrastructure": self.infrastructure.as_dict()}
                if self.infrastructure.types
                else {}
            ),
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
        graph = seg.get("graph", False)
        if not isinstance(graph, bool):
            raise CitybakeError("bake settings: segments.graph must be true or false")
        segments = SegmentSettings(
            road_classes=_classes(seg, "road_classes", ROAD_CLASSES),
            rail_classes=_classes(seg, "rail_classes", RAIL_CLASSES),
            graph=graph,
        )
        g = data.get("green", {})
        if not isinstance(g, Mapping):
            raise CitybakeError("bake settings: [green] must be a table")
        unknown = sorted(set(g) - set(GREEN_KEYS))
        if unknown:
            raise CitybakeError(
                "bake settings: unknown keys in green: "
                + ", ".join(f"green.{key}" for key in unknown)
            )
        source = g.get("forest_source", "land_cover")
        if source not in FOREST_SOURCES:
            raise CitybakeError(
                f"bake settings: green.forest_source must be one of {', '.join(FOREST_SOURCES)}, "
                f"not {source!r}"
            )
        cover_level = g.get("land_cover_level", 8)
        if isinstance(cover_level, bool) or not isinstance(cover_level, int) or cover_level < 0:
            raise CitybakeError("bake settings: green.land_cover_level must be a whole number")
        green = GreenSettings(str(source), cover_level)
        tiles = _tiles(data, unit)
        output = _output(data)
        _check_join(unit, block, tiles, output)
        heights = _heights(data)
        check_reach(heights, tiles)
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
            heights=heights,
            walls=_walls(data),
            infrastructure=_infrastructure(data),
            tiles=tiles,
            output=output,
            extras=_extras(data),
            tool_source=str(tool_source),
        )


# ---------------------------------------------------------------------- the description

LEFT_OUT_REQUIRED = None  # the value of `when_left_out` for a key the checks require


@dataclass(frozen=True)
class SettingInfo:
    """One key of a settings file, described for a program.

    `path` is the key's place in its file (`tiles.margin_m`). `kind` is one of `number`,
    `whole`, `bool`, `choice` (one of `choices`), `names` (a list of `choices`),
    `number_table` (a table of numbers by name), `text`, `numbers` (a list of numbers) and
    `providers` (the terrain providers as a whole). `minimum` is the lowest value the checks
    accept, or with `minimum_open` the value they accept everything above; `maximum` the
    highest. `when_left_out` is the value the checks use for a key the file leaves out;
    `may_be_left_out` False marks a key the checks require. `in_header` marks a key written
    into the header of every city or terrain file."""

    path: str
    kind: str
    help: str
    unit: str = ""
    minimum: float | None = None
    minimum_open: bool = False
    maximum: float | None = None
    choices: tuple[str, ...] = ()
    when_left_out: Any = None
    may_be_left_out: bool = True
    in_header: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "path": self.path,
            "kind": self.kind,
            "help": self.help,
            "unit": self.unit,
            "minimum": self.minimum,
            "minimum_open": self.minimum_open,
            "maximum": self.maximum,
            "choices": list(self.choices),
            "when_left_out": self.when_left_out,
            "may_be_left_out": self.may_be_left_out,
            "in_header": self.in_header,
        }


@dataclass(frozen=True)
class SettingRule:
    """A rule that ties settings together, in words, with the paths it ties."""

    paths: tuple[str, ...]
    text: str

    def as_dict(self) -> dict[str, Any]:
        return {"paths": list(self.paths), "text": self.text}


def _height(name: str, help_text: str, unit: str = "m", open_minimum: bool = False) -> SettingInfo:
    return SettingInfo(
        f"heights.{name}",
        "number",
        help_text,
        unit,
        minimum=0.0,
        minimum_open=open_minimum,
        when_left_out=getattr(HeightSettings(), name),
        in_header=True,
    )


_DEFAULT_TILES = TileSettings()
_DEFAULT_BUILDINGS = BuildingSettings()
_DEFAULT_WALLS = WallSettings()
_DEFAULT_INFRASTRUCTURE = InfrastructureSettings()

BAKE_SETTINGS: tuple[SettingInfo, ...] = (
    SettingInfo(
        "format.unit_m",
        "number",
        "coordinate unit",
        "m",
        0.0,
        True,
        when_left_out=0.1,
        in_header=True,
    ),
    SettingInfo(
        "format.block_m",
        "number",
        "block edge of a joined file",
        "m",
        0.0,
        True,
        when_left_out=2000.0,
        in_header=True,
    ),
    SettingInfo(
        "format.zstd_level",
        "whole",
        "zstd level; at most 19 for the browser's reader",
        "",
        1,
        False,
        19,
        when_left_out=19,
        in_header=True,
    ),
    SettingInfo(
        "tiles.mode",
        "choice",
        "point: tiles counted from the area's anchor; grid: the world's strips of 1°",
        choices=MODES,
        when_left_out=_DEFAULT_TILES.mode,
    ),
    SettingInfo(
        "tiles.size_m",
        "number",
        "tile edge, a whole number of coordinate units",
        "m",
        0.0,
        True,
        when_left_out=_DEFAULT_TILES.size_m,
    ),
    SettingInfo(
        "tiles.margin_m",
        "number",
        "around a chunk's tiles for the road network, and around the area for the fetch",
        "m",
        0.0,
        when_left_out=_DEFAULT_TILES.margin_m,
    ),
    SettingInfo(
        "tiles.chunk",
        "whole",
        "tiles per chunk side",
        "tiles",
        1,
        when_left_out=_DEFAULT_TILES.chunk,
    ),
    *(SettingInfo("extras." + k, "bool", v, when_left_out=False) for k, v in EXTRAS.items()),
    SettingInfo(
        "output.join", "bool", "also write one joined file of the area", when_left_out=False
    ),
    SettingInfo(
        "output.keep_tiles",
        "bool",
        "with join, keep the tile set beside the joined file",
        when_left_out=False,
    ),
    *(
        SettingInfo(
            f"tolerance_m.{layer}",
            "number",
            f"simplification tolerance of {layer}",
            "m",
            0.0,
            when_left_out=LEFT_OUT_REQUIRED,
            may_be_left_out=False,
            in_header=True,
        )
        for layer in LAYERS
    ),
    SettingInfo(
        "tolerance_m.land_use",
        "number",
        "simplification tolerance of land use",
        "m",
        0.0,
        when_left_out=OPTIONAL_TOLERANCES["land_use"],
        in_header=True,
    ),
    SettingInfo(
        "buildings.min_area_m2",
        "number",
        "smaller footprints are dropped",
        "m²",
        0.0,
        when_left_out=_DEFAULT_BUILDINGS.min_area_m2,
        in_header=True,
    ),
    SettingInfo(
        "buildings.min_hole_area_m2",
        "number",
        "smaller holes are closed",
        "m²",
        0.0,
        when_left_out=_DEFAULT_BUILDINGS.min_hole_area_m2,
        in_header=True,
    ),
    SettingInfo(
        "buildings.floor_height_m",
        "number",
        "height from a floor count",
        "m",
        0.0,
        when_left_out=_DEFAULT_BUILDINGS.floor_height_m,
        in_header=True,
    ),
    SettingInfo(
        "buildings.fallback_height_m",
        "number",
        "height when nothing else is known",
        "m",
        0.0,
        when_left_out=_DEFAULT_BUILDINGS.fallback_height_m,
        in_header=True,
    ),
    SettingInfo(
        "buildings.class_height_m",
        "number_table",
        "height by building class when the data has neither a height nor floors",
        "m",
        0.0,
        when_left_out={},
        in_header=True,
    ),
    SettingInfo(
        "segments.graph",
        "bool",
        "also bake the road graph: every connector a node on the segments' vertices",
        when_left_out=False,
        in_header=True,
    ),
    SettingInfo(
        "segments.road_classes",
        "names",
        "road classes to bake; left out: every class",
        choices=tuple(ROAD_CLASSES.values()),
        when_left_out=None,
        in_header=True,
    ),
    SettingInfo(
        "segments.rail_classes",
        "names",
        "rail classes to bake; left out: every class",
        choices=tuple(RAIL_CLASSES.values()),
        when_left_out=None,
        in_header=True,
    ),
    SettingInfo(
        "green.forest_source",
        "choice",
        "forest from land_cover (ESA WorldCover), land (OpenStreetMap) or both",
        choices=FOREST_SOURCES,
        when_left_out=GreenSettings().forest_source,
        in_header=True,
    ),
    SettingInfo(
        "green.land_cover_level",
        "whole",
        "the min_zoom of the land cover level used; 8 is the finer one",
        "",
        0,
        when_left_out=GreenSettings().land_cover_level,
        in_header=True,
    ),
    _height("height_per_level_m", "a deck per level above 0: road clearance plus deck"),
    _height("low_bridge_m", "a bridge without a level that crosses nothing lower"),
    _height("tunnel_depth_per_level_m", "a tunnel below the ground per level below 0"),
    _height("open_depth_per_level_m", "an open approach (level below 0, no tunnel) per level"),
    _height("portal_depth_m", "the road where a tunnel starts: its roof meets the ground"),
    _height("deck_thickness_m", "deck of roads and rail"),
    _height("light_deck_thickness_m", "deck of footways, paths, cycleways and steps"),
    _height("clearance_road_m", "under a deck, over a road"),
    _height("clearance_rail_m", "over rail (overhead line)"),
    _height("clearance_light_m", "over footways, paths, cycleways and steps"),
    _height("grade_motorway", "highest grade of motorways", "", True),
    _height("grade_motorway_link", "highest grade of motorway links", "", True),
    _height("grade_trunk_primary", "highest grade of trunk and primary roads", "", True),
    _height("grade_road", "highest grade of other roads", "", True),
    _height("grade_rail", "highest grade of rail", "", True),
    _height("grade_light", "highest grade of footways, paths and cycleways", "", True),
    _height("grade_steps", "highest grade of steps", "", True),
    _height("reach_m", "how far along the network a height bound travels", "m", True),
    SettingInfo(
        "walls.tolerance_m",
        "number",
        "simplification of wall lines",
        "m",
        0.0,
        when_left_out=_DEFAULT_WALLS.tolerance_m,
        in_header=True,
    ),
    SettingInfo(
        "walls.wall_m",
        "number",
        "height of a wall the data gives none for",
        "m",
        0.0,
        True,
        when_left_out=_DEFAULT_WALLS.wall_m,
        in_header=True,
    ),
    SettingInfo(
        "walls.retaining_wall_m",
        "number",
        "height of a retaining wall",
        "m",
        0.0,
        True,
        when_left_out=_DEFAULT_WALLS.retaining_wall_m,
        in_header=True,
    ),
    SettingInfo(
        "walls.city_wall_m",
        "number",
        "height of a city wall",
        "m",
        0.0,
        True,
        when_left_out=_DEFAULT_WALLS.city_wall_m,
        in_header=True,
    ),
    SettingInfo(
        "infrastructure.types",
        "names",
        "infrastructure types to bake into the infrastructure layer; left out: none",
        choices=INFRASTRUCTURE_TYPES,
        when_left_out=[],
        in_header=True,
    ),
    SettingInfo(
        "infrastructure.tolerance_m",
        "number",
        "simplification of infrastructure lines and areas, with types chosen",
        "m",
        0.0,
        when_left_out=_DEFAULT_INFRASTRUCTURE.tolerance_m,
        in_header=True,
    ),
    SettingInfo(
        "tool.source",
        "text",
        "where the tool's source can be found, for the notices",
        when_left_out="",
    ),
)

BAKE_RULES: tuple[SettingRule, ...] = (
    SettingRule(
        ("tiles.margin_m", "heights.reach_m"),
        "the margin must be at least twice the reach of the height rules",
    ),
    SettingRule(
        ("tiles.size_m", "format.unit_m"),
        "the tile edge must be a whole number of coordinate units",
    ),
    SettingRule(
        ("format.block_m", "tiles.size_m", "output.join"),
        "with join, the block edge must be a whole number of tile edges",
    ),
)
