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
    10: "terrain_points",
    11: "infrastructure",
}
LAYER_CODES = {name: code for code, name in LAYER_NAMES.items()}
TERRAIN_POINTS = 10
INFRASTRUCTURE = 11
# Layers whose every feature lies in the whole-map block of a file that has one, whatever
# block holds its vertex: they are few, and one row group costs less than one per block.
WHOLE_MAP_LAYERS = (TERRAIN_POINTS,)

ROLE_OUTER = 0
ROLE_HOLE = 1
# The infrastructure layer alone also holds lines and points; every other layer holds only
# rings (outer and hole) or, for line layers, parts of role outer.
ROLE_LINE = 2
ROLE_POINT = 3
ROLE_NAMES = {ROLE_OUTER: "outer", ROLE_HOLE: "hole", ROLE_LINE: "line", ROLE_POINT: "point"}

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


# The line piece columns the segment, water line and wall layers may add, all four or none;
# a tile file holds them in every line layer it has, and a line layer without them holds
# lines that were not cut. `line_key` (the line's key) and `piece_start_dm` (the distance of
# the piece's first vertex from the line's start, decimetres) are null on a line that was
# not cut and set on every piece of a cut line; `cut_start` and `cut_end` code what ends at
# the piece's first and last vertex (CUT_CODES).
PIECE_COLUMNS: tuple[LayerColumn, ...] = (
    LayerColumn("line_key", pa.uint64()),
    LayerColumn("piece_start_dm", pa.uint32()),
    LayerColumn("cut_start", pa.uint8()),
    LayerColumn("cut_end", pa.uint8()),
)
PIECE_NAMES = tuple(c.name for c in PIECE_COLUMNS)
# The only layer columns that may be null in their own layer's rows; they are null together.
NULLABLE_COLUMNS = ("line_key", "piece_start_dm")
# The column the dump writes in decimal at any size (a 64-bit key; `f64:` would not be exact).
DECIMAL_COLUMNS = ("line_key",)
CUT_CODES = {0: "line end", 1: "cut at an added point", 2: "cut at a vertex of the line"}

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
    # the kind code (road or rail) is the common column `kind`; the line piece columns; and,
    # with the road graph (both or neither, GRAPH_COLUMNS), the vertex of each node on the
    # row and the node's number in the file.
    2: (
        LayerColumn("class", pa.uint8()),
        LayerColumn("subclass", pa.uint8()),
        LayerColumn("spans", LIST_INT32),
        LayerColumn("zs", LIST_INT32),
        LayerColumn("oneway", pa.bool_()),
        *PIECE_COLUMNS,
        LayerColumn("node_vertex", LIST_INT32),
        LayerColumn("node", LIST_INT32),
    ),
    # water lines: only the line piece columns; the kind is the common column `kind`.
    4: PIECE_COLUMNS,
    # walls: the height in decimetres and its source code, with the building layer's
    # types; the wall kind is the common column `kind`; and the line piece columns.
    7: (
        LayerColumn("height_dm", pa.uint16()),
        LayerColumn("height_source", pa.uint8()),
        *PIECE_COLUMNS,
    ),
    # road points: the kind of marking a crossing has (0 for stops and give-ways); the
    # point's kind (crossing, stop, give way) is the common column `kind`.
    9: (LayerColumn("marking", pa.uint8()),),
    # terrain points: the elevation the data states, in decimetres above sea level, as the
    # one value of `zs` (the segment layer's list type), or none; the point's kind is the
    # common column `kind`.
    10: (LayerColumn("zs", LIST_INT32),),
    # infrastructure: the height the data states, in decimetres, as the building layer's
    # (0 when not stated); the class code (INFRASTRUCTURE_CLASSES) is the common column `kind`
    # and the geometry is given by the roles of the parts.
    11: (LayerColumn("height_dm", pa.uint16()),),
}

# The road graph's columns of the segment layer, both or neither: per row the vertex of
# each of its nodes (strictly increasing) and the node's number, from 0 in the order the
# nodes first appear in the file.
GRAPH_COLUMNS = ("node_vertex", "node")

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
WALL_KINDS = {0: "unknown", 1: "wall", 2: "retaining_wall", 3: "city_wall", 4: "cliff"}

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
    21: "rock",
    22: "scree",
    23: "glacier",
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

# Code table of the terrain point layer (its elevation is `zs`)
TERRAIN_POINT_KINDS = {
    0: "other",
    1: "peak",
    2: "saddle",
    3: "volcano",
    4: "hill",
    5: "cliff",
    6: "cave_entrance",
    7: "rock",
}

# Class table of the infrastructure layer: per type (Overture's subtype, in the order of the
# codes) its classes. Codes run from 1 in this order, a type's first code being its "other"
# code, then its classes as listed; 0 is unknown.
INFRASTRUCTURE_OTHER = "other"
INFRASTRUCTURE_TABLE: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "aerialway",
        ("aerialway_station", "cable_car", "chair_lift", "pylon", "zip_line"),
    ),
    (
        "airport",
        (
            "airport",
            "airport_gate",
            "apron",
            "helipad",
            "heliport",
            "international_airport",
            "runway",
            "seaplane_airport",
            "stopway",
            "taxilane",
            "taxiway",
        ),
    ),
    (
        "barrier",
        (
            "barrier",
            "block",
            "bollard",
            "bump_gate",
            "cable_barrier",
            "chain",
            "cycle_barrier",
            "ditch",
            "entrance",
            "fence",
            "full-height_turnstile",
            "gate",
            "guard_rail",
            "hampshire_gate",
            "handrail",
            "hedge",
            "height_restrictor",
            "jersey_barrier",
            "kerb",
            "lift_gate",
            "planter",
            "sally_port",
            "stile",
            "swing_gate",
            "toll_booth",
        ),
    ),
    (
        "bridge",
        (
            "aqueduct",
            "boardwalk",
            "bridge",
            "bridge_support",
            "cantilever",
            "covered",
            "movable",
            "trestle",
            "viaduct",
        ),
    ),
    ("communication", ("communication_line", "communication_tower", "mobile_phone_tower")),
    ("emergency", ("fire_hydrant",)),
    ("manhole", ("drain", "manhole", "sewer")),
    (
        "pedestrian",
        (
            "artwork",
            "atm",
            "bench",
            "information",
            "pedestrian_crossing",
            "post_box",
            "toilets",
            "vending_machine",
            "viewpoint",
        ),
    ),
    ("pier", ("pier",)),
    (
        "power",
        (
            "cable",
            "catenary_mast",
            "connection",
            "generator",
            "insulator",
            "minor_line",
            "plant",
            "portal",
            "power_line",
            "power_pole",
            "power_tower",
            "substation",
            "switch",
            "terminal",
            "transformer",
        ),
    ),
    ("quay", ("quay",)),
    ("recreation", ("camp_site", "roller_coaster")),
    (
        "tower",
        ("bell_tower", "defensive", "lighting", "minaret", "observation", "siren", "watchtower"),
    ),
    (
        "transit",
        (
            "bicycle_parking",
            "bicycle_rental",
            "bus_station",
            "bus_stop",
            "ferry_terminal",
            "motorcycle_parking",
            "parking",
            "parking_entrance",
            "parking_space",
            "platform",
            "railway_halt",
            "railway_station",
            "stop_position",
            "subway_station",
        ),
    ),
    (
        "transportation",
        (
            "charging_station",
            "milestone",
            "motorway_junction",
            "street_cabinet",
            "street_lamp",
            "traffic_signals",
        ),
    ),
    (
        "utility",
        (
            "gasometer",
            "pipeline",
            "reservoir_covered",
            "silo",
            "storage_tank",
            "utility_pole",
            "water_tower",
        ),
    ),
    ("waste_management", ("recycling", "waste_basket", "waste_disposal")),
    ("water", ("breakwater", "dam", "drinking_water", "fountain", "weir")),
)
INFRASTRUCTURE_TYPES: tuple[str, ...] = tuple(name for name, _ in INFRASTRUCTURE_TABLE)


def _infrastructure_classes() -> dict[int, tuple[str, str]]:
    codes: dict[int, tuple[str, str]] = {}
    for type_name, classes in INFRASTRUCTURE_TABLE:
        for class_name in (INFRASTRUCTURE_OTHER, *classes):
            codes[len(codes) + 1] = (type_name, class_name)
    return codes


# code -> (type, class); every code belongs to one type
INFRASTRUCTURE_CLASSES: dict[int, tuple[str, str]] = _infrastructure_classes()
# (type, class) -> code; a pair the table lacks has its type's "other" code
INFRASTRUCTURE_CODES: dict[tuple[str, str], int] = {
    pair: code for code, pair in INFRASTRUCTURE_CLASSES.items()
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


TILE_MODES = ("point", "grid")


def tile_error(header: dict[str, Any]) -> str | None:
    """What is wrong with a tile file's `tile` object or its `extent_m`, or None; None too
    for a file without one, which is not a tile file. The edge in units is `size_m` times
    1 / `unit_m`, as the bake scales metres, and must be a whole number; the corner must be i
    and j times it; `extent_m` must be the tile's square in metres, [i·n, j·n, (i+1)·n,
    (j+1)·n] for the edge n in metres, computed as the bake computes it."""
    if "tile" not in header:
        return None
    tile: Any = header["tile"]
    if not isinstance(tile, dict):
        return "tile is not an object"
    fields: dict[str, Any] = tile  # pyright: ignore[reportUnknownVariableType]
    problem = _grid_fields_error(header, fields, "tile")
    if problem is not None:
        return problem
    edge = float(fields["size_m"]) * (1.0 / float(header["unit_m"]))
    i: Any = fields.get("i")
    j: Any = fields.get("j")
    if not (_integral(i) and _integral(j)):
        return "tile.i and tile.j are not whole numbers"
    corner: Any = fields.get("corner")
    n = int(edge)
    if not (
        isinstance(corner, list)
        and len(corner) == 2  # pyright: ignore[reportUnknownArgumentType]
        and all(_integral(v) for v in corner)  # pyright: ignore[reportUnknownVariableType]
        and corner[0] == int(i) * n
        and corner[1] == int(j) * n
    ):
        return "tile.corner is not i and j times the edge in units"
    size = float(fields["size_m"])
    west, south = float(i), float(j)
    square = [west * size, south * size, (west + 1.0) * size, (south + 1.0) * size]
    extent = _extent(header)
    if extent is None or extent != square:
        return "extent_m is not the tile's square"
    return None


CUT_ANCHORS = "cut_anchors"
ANCHORLESS_ROWS = "anchorless_rows"
NO_ANCHOR = (-1, 0, 0)  # a cut end whose line holds no ground anchor at or beyond it


def cut_anchors_error(header: dict[str, Any]) -> str | None:
    """What is wrong with the shape of a header's `cut_anchors`, or None (also when it is
    absent): a list of integers, three per cut end off the ground (the distance in
    centimetres to the ground anchor at or beyond the cut, then its x and y less the cut
    point's), a distance of −1 or more, and −1 only with the point 0, 0."""
    if CUT_ANCHORS not in header:
        return None
    values: Any = header[CUT_ANCHORS]
    if not isinstance(values, list) or not values:
        return "cut_anchors is not a list of integers"
    items: list[Any] = values  # pyright: ignore[reportUnknownVariableType]
    if not all(_integral(v) for v in items):
        return "cut_anchors is not a list of integers"
    if len(items) % 3:
        return "cut_anchors does not hold three integers per cut end"
    for k in range(0, len(items), 3):
        distance, dx, dy = (int(v) for v in items[k : k + 3])
        if distance < -1:
            return f"cut_anchors holds the distance {distance}, below -1"
        if distance == -1 and (dx, dy) != (0, 0):
            return "cut_anchors holds -1 (no anchor beyond) with a point other than 0, 0"
    return None


def off_ground_cut_ends(
    cut_start: Any, cut_end: Any, zs_offsets: Any, zs_values: Any
) -> list[tuple[int, int]]:
    """The cut ends (code 1 or 2) of a segment layer whose vertex has a height other than 0,
    as (row, 0 for its start or 1 for its end), in file order, the start before the end: per
    row its cut codes and its heights (none stored: every height 0). The order of
    `cut_anchors`."""
    found: list[tuple[int, int]] = []
    starts = [int(v) for v in cut_start]
    ends = [int(v) for v in cut_end]
    offsets = [int(v) for v in zs_offsets] if zs_offsets is not None else None
    for row, (start, end) in enumerate(zip(starts, ends, strict=True)):
        if not start and not end:
            continue
        if offsets is None or offsets[row + 1] == offsets[row]:
            continue
        a, b = offsets[row], offsets[row + 1]
        if start and int(zs_values[a]) != 0:
            found.append((row, 0))
        if end and int(zs_values[b - 1]) != 0:
            found.append((row, 1))
    return found


def cut_ends_off_ground(cut_start: Any, cut_end: Any, zs_offsets: Any, zs_values: Any) -> int:
    """How many cut ends off the ground a segment layer holds (`off_ground_cut_ends`)."""
    return len(off_ground_cut_ends(cut_start, cut_end, zs_offsets, zs_values))


def cut_anchors_count_error(header: dict[str, Any], off_ground: int) -> str | None:
    """`cut_anchors` against the segment layer's cut ends off the ground: three integers
    each, and no field without one. A file without the field reads as one baked before the
    field existed: its cut ends have no anchor beyond."""
    values: Any = header.get(CUT_ANCHORS)
    if values is None:
        return None
    held = len(values) // 3  # pyright: ignore[reportUnknownArgumentType]
    if off_ground == 0:
        return "cut_anchors is given in a file without a cut end off the ground"
    if held != off_ground:
        return f"cut_anchors holds {held} cut ends, the segment layer {off_ground} off the ground"
    return None


def anchorless_rows_error(header: dict[str, Any]) -> str | None:
    """What is wrong with the shape of a header's `anchorless_rows`, or None (also when it is
    absent): a list of row numbers (integers from 0), ascending without repeats."""
    if ANCHORLESS_ROWS not in header:
        return None
    values: Any = header[ANCHORLESS_ROWS]
    if not isinstance(values, list) or not values:
        return "anchorless_rows is not a list of integers"
    items: list[Any] = values  # pyright: ignore[reportUnknownVariableType]
    if not all(_integral(v) for v in items):
        return "anchorless_rows is not a list of integers"
    rows = [int(v) for v in items]
    if rows[0] < 0:
        return f"anchorless_rows holds the row {rows[0]}, below 0"
    if any(b <= a for a, b in zip(rows, rows[1:], strict=False)):
        return "anchorless_rows is not in ascending order without repeats"
    return None


def anchorless_rows_count_error(header: dict[str, Any], cut_start: Any, cut_end: Any) -> str | None:
    """`anchorless_rows` against the segment layer (its rows' cut codes, none without the
    layer): every listed row held by the layer, with a cut end and an end of its own."""
    values: Any = header.get(ANCHORLESS_ROWS)
    if values is None:
        return None
    starts = [] if cut_start is None else [int(v) for v in cut_start]
    ends = [] if cut_end is None else [int(v) for v in cut_end]
    for value in values:  # pyright: ignore[reportUnknownVariableType]
        row = int(value)  # pyright: ignore[reportUnknownArgumentType]
        if row >= len(starts):
            return f"anchorless_rows names row {row}, and the segment layer holds {len(starts)}"
        if not starts[row] and not ends[row]:
            return f"anchorless_rows names row {row}, which has no cut end"
        if starts[row] and ends[row]:
            return f"anchorless_rows names row {row}, which is cut at both ends"
    return None


def tile_grid_error(header: dict[str, Any]) -> str | None:
    """What is wrong with a joined file's `tile_grid` object, or None; None too for a file
    without one, which is not a joined file. A joined file holds no `tile`; its tile edge is
    a whole number of units as a tile's is; every value of `extent_m` lies on a tile border
    (a whole multiple of the edge in metres) and `block_m` is a whole number of edges."""
    if "tile_grid" not in header:
        return None
    if "tile" in header:
        return "the header holds both tile and tile_grid"
    grid: Any = header["tile_grid"]
    if not isinstance(grid, dict):
        return "tile_grid is not an object"
    fields: dict[str, Any] = grid  # pyright: ignore[reportUnknownVariableType]
    problem = _grid_fields_error(header, fields, "tile_grid")
    if problem is not None:
        return problem
    size = float(fields["size_m"])
    extent = _extent(header)
    if extent is None or not all(_multiple(value, size) for value in extent):
        return "extent_m does not lie on tile borders"
    block: Any = header.get("block_m")
    if not (_finite(block) and block > 0 and _multiple(float(block), size)):
        return "block_m is not a whole number of tile edges"
    return None


def _grid_fields_error(header: dict[str, Any], fields: dict[str, Any], name: str) -> str | None:
    """The checks a `tile` and a `tile_grid` object share: the mode, the strip of grid mode,
    and an edge `size_m` that is a whole number of units of `unit_m`."""
    mode: Any = fields.get("mode")
    if mode not in TILE_MODES:
        return f"{name}.mode is neither point nor grid"
    if mode == "grid" and not _integral(fields.get("strip")):
        return f"a grid {name} has no integer strip"
    unit: Any = header.get("unit_m")
    size: Any = fields.get("size_m")
    if not (_finite(unit) and unit > 0):
        return "unit_m is not a number above 0"
    if not (_finite(size) and size > 0):
        return f"{name}.size_m is not a number above 0"
    edge = float(size) * (1.0 / float(unit))
    if not (edge >= 1 and edge.is_integer()):
        return "the tile edge is not a whole number of units"
    return None


def _extent(header: dict[str, Any]) -> list[float] | None:
    """The header's `extent_m` as four floats, or None when it is not four numbers."""
    extent: Any = header.get("extent_m")
    if not (isinstance(extent, list) and len(extent) == 4 and all(_finite(v) for v in extent)):  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        return None
    return [float(v) for v in extent]  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]


def _multiple(value: float, step: float) -> bool:
    """Whether `value` is k times `step` for a whole k, computed as the bake computes the
    product: k is the nearest whole number to value / step, and k · step must give value
    exactly. The same operations in the viewer's reader give the same answer."""
    quotient = value / step
    if not math.isfinite(quotient):
        return False
    return math.floor(quotient + 0.5) * step == value


def _finite(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool) and math.isfinite(value)


def _whole(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _integral(value: Any) -> bool:
    """An integer, or a float with an integral value, as JSON numbers read in JavaScript."""
    return _whole(value) or (isinstance(value, float) and value.is_integer())


def layer_name(code: int) -> str:
    return LAYER_NAMES.get(code, f"layer{code}")
