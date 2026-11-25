"""The constants of the city file format: names, codes, columns and limits.

The format is specified in `openspec/specs/city-file-format/spec.md`; this module holds the
same facts for the writer and the reader.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import pyarrow as pa

FORMAT = "citymap"
FORMAT_VERSION = 0
HEADER_KEY = b"citymap"
SUFFIX = ".city.parquet"

WHOLE_MAP_BLOCK = -1

# Layer codes; 0 is unknown. A reader names a code it does not know "layer<code>".
LAYER_NAMES: dict[int, str] = {
    1: "buildings",
    2: "segments",
    3: "water_areas",
    4: "water_lines",
    5: "green_areas",
    6: "trees",
    7: "walls",
    8: "land_use",
    9: "road_points",
}
LAYER_CODES = {name: code for code, name in LAYER_NAMES.items()}

ROLE_OUTER = 0
ROLE_HOLE = 1

# Limits a reader checks before it decodes anything they bound.
MAX_HEADER_BYTES = 1 << 20
MAX_ROW_GROUPS = 1_000_000
MAX_ROWS_PER_GROUP = 10_000_000
MAX_LIST_VALUES_PER_GROUP = 100_000_000
MAX_GROUP_BYTES = 1 << 30

# Defaults the bake writes with (measured in docs/reports/M1-format.md).
DEFAULT_UNIT_M = 0.1
DEFAULT_BLOCK_M = 2000.0
DEFAULT_ZSTD_LEVEL = 19

LIST_INT32 = pa.list_(pa.field("element", pa.int32(), nullable=False))
LIST_INT8 = pa.list_(pa.field("element", pa.int8(), nullable=False))

COMMON_FIELDS: tuple[pa.Field, ...] = (
    pa.field("layer", pa.int8(), nullable=False),
    pa.field("block", pa.int32(), nullable=False),
    pa.field("kind", pa.int16(), nullable=False),
    pa.field("x0", pa.int32(), nullable=False),
    pa.field("y0", pa.int32(), nullable=False),
    pa.field("part_sizes", LIST_INT32, nullable=False),
    pa.field("part_roles", LIST_INT8, nullable=False),
    pa.field("xs", LIST_INT32, nullable=False),
    pa.field("ys", LIST_INT32, nullable=False),
)
COMMON_NAMES = tuple(f.name for f in COMMON_FIELDS)
LIST_COLUMNS = ("part_sizes", "part_roles", "xs", "ys")


@dataclass(frozen=True)
class LayerColumn:
    """A column a layer adds: its name and its Arrow type (an integer, a boolean, or a list
    of integers)."""

    name: str
    type: pa.DataType

    @property
    def is_list(self) -> bool:
        return pa.types.is_list(self.type)


# The columns each layer adds, as the changes that bake the layers define them.
LAYER_COLUMNS: dict[int, tuple[LayerColumn, ...]] = {
    # buildings: heights in decimetres, the height source code, the parts flag; the group
    # code is the common column `kind`.
    1: (
        LayerColumn("height_dm", pa.uint16()),
        LayerColumn("min_height_dm", pa.uint16()),
        LayerColumn("height_source", pa.uint8()),
        LayerColumn("has_parts", pa.bool_()),
    ),
    # segments: the class code (road or rail table by `kind`), the subclass code, the
    # spans as a flat list of (kind, value, first vertex, last vertex) per span, the height
    # of every vertex in decimetres (empty when every height is 0) and the one-way flag;
    # the kind code (road or rail) is the common column `kind`.
    2: (
        LayerColumn("class", pa.uint8()),
        LayerColumn("subclass", pa.uint8()),
        LayerColumn("spans", LIST_INT32),
        LayerColumn("zs", LIST_INT32),
        LayerColumn("oneway", pa.bool_()),
    ),
    # walls: the height in decimetres and its source code, with the building layer's
    # types; the wall kind is the common column `kind`.
    7: (
        LayerColumn("height_dm", pa.uint16()),
        LayerColumn("height_source", pa.uint8()),
    ),
    # road points: the kind of marking a crossing has (0 for stops and give-ways); the
    # point's kind (crossing, stop, give way) is the common column `kind`.
    9: (LayerColumn("marking", pa.uint8()),),
}

# Code tables of the building layer
HEIGHT_SOURCES = {0: "unknown", 1: "measured", 2: "floors", 3: "class default", 4: "fallback"}
BUILDING_GROUPS = {
    0: "unknown",
    1: "residential",
    2: "commercial",
    3: "industrial",
    4: "civic and education",
    5: "religious",
    6: "transport",
    7: "agricultural",
    8: "outbuilding",
    9: "other",
}

# Code tables of the segment layer
SEGMENT_KINDS = {0: "unknown", 1: "road", 2: "rail"}
ROAD_CLASSES = {
    0: "unknown",
    1: "motorway",
    2: "trunk",
    3: "primary",
    4: "secondary",
    5: "tertiary",
    6: "residential",
    7: "living_street",
    8: "unclassified",
    9: "service",
    10: "pedestrian",
    11: "footway",
    12: "steps",
    13: "path",
    14: "track",
    15: "cycleway",
    16: "bridleway",
}
RAIL_CLASSES = {
    0: "unknown",
    1: "standard_gauge",
    2: "narrow_gauge",
    3: "subway",
    4: "light_rail",
    5: "monorail",
    6: "tram",
    7: "funicular",
}
SUBCLASSES = {
    0: "none",
    1: "link",
    2: "sidewalk",
    3: "crosswalk",
    4: "parking_aisle",
    5: "driveway",
    6: "alley",
    7: "cycle_crossing",
}
SPAN_KINDS = {1: "bridge", 2: "tunnel", 3: "order", 4: "width", 5: "indoor", 6: "covered"}

# Code table of the water line layer (water polygons carry no kind)
WATER_LINE_KINDS = {
    0: "unknown",
    1: "river",
    2: "stream",
    3: "canal",
    4: "drain",
    5: "ditch",
    6: "other",
}
SPAN_FIELDS = 4  # kind, value, first vertex, last vertex

# Code table of the green layer
GREEN_KINDS = {0: "unknown", 1: "park", 2: "grass", 3: "forest"}

# Code table of the wall layer (its heights use the height source codes above)
WALL_KINDS = {0: "unknown", 1: "wall", 2: "retaining_wall", 3: "city_wall"}

# Code table of the land use layer (it adds no column; the kind is the common column)
LAND_USE_KINDS = {
    0: "other",
    1: "residential",
    2: "commercial",
    3: "industrial",
    4: "education",
    5: "medical",
    6: "religious",
    7: "cemetery",
    8: "sport",
    9: "playground",
    10: "plaza",
    11: "parking",
    12: "construction",
    13: "garden",
    14: "transport",
    15: "military",
    16: "entertainment",
    17: "agriculture",
    18: "shrub",
    19: "sand",
    20: "wetland",
}

# Code tables of the road point layer
ROAD_POINT_KINDS = {0: "unknown", 1: "crossing", 2: "stop", 3: "give_way"}
MARKINGS = {
    0: "unknown",
    1: "none",
    2: "marked",
    3: "zebra",
    4: "ladder",
    5: "lines",
    6: "dashes",
    7: "dots",
    8: "surface",
    9: "other",
}

# Header fields the caller of the writer must give; the writer adds the rest.
REQUIRED_HEADER = (
    "unit_m",
    "block_m",
    "system",
    "extent_m",
    "box",
    "block_min",
    "blocks_x",
    "release",
    "license",
    "attribution",
    "tool",
    "settings",
)


# The one coordinate system a file may name, and the fields of its header object.
PROJECTION = "transverse-mercator"
ELLIPSOID = "WGS84"
SYSTEM_NUMBERS = ("longitude_of_origin", "latitude_of_origin", "scale_factor")


def place_error(header: dict[str, Any]) -> str | None:
    """What is wrong with the header's coordinate system, extent or block grid, naming the
    field, or None. A file baked before the anchored system has no `system`."""
    system = header.get("system")
    if not isinstance(system, dict):
        return "header has no system (the file's coordinate system)"
    if system.get("projection") != PROJECTION or system.get("ellipsoid") != ELLIPSOID:  # pyright: ignore[reportUnknownMemberType]
        return f"system is not the {PROJECTION} on {ELLIPSOID}"
    for name in SYSTEM_NUMBERS:
        value = system.get(name)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        if not _finite(value):
            return f"system.{name} is not a number"
    extent = header.get("extent_m")
    if not (isinstance(extent, list) and len(extent) == 4 and all(_finite(v) for v in extent)):  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        return "header has no extent_m of four numbers"
    if not (extent[0] < extent[2] and extent[1] < extent[3]):
        return "extent_m is empty or inverted"
    first = header.get("block_min")
    if not (isinstance(first, list) and len(first) == 2 and all(_whole(v) for v in first)):  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        return "header has no block_min of two whole numbers"
    columns = header.get("blocks_x")
    if not (isinstance(columns, int) and not isinstance(columns, bool) and columns >= 1):
        return "header has no blocks_x of at least 1"
    return None


def _finite(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _whole(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def layer_name(code: int) -> str:
    return LAYER_NAMES.get(code, f"layer{code}")
