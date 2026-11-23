"""The constants of the city file format: names, codes, columns and limits.

The format is specified in `openspec/specs/city-file-format/spec.md`; this module holds the
same facts for the writer and the reader.
"""

from __future__ import annotations

from dataclasses import dataclass

import pyarrow as pa

FORMAT = "citymap"
FORMAT_VERSION = 0
HEADER_KEY = b"citymap"
SUFFIX = ".city.parquet"

WHOLE_MAP_BLOCK = -1

# Layer codes; 0 is unknown. A reader names a code it does not know "layer<code>".
LAYER_NAMES: dict[int, str] = {
    1: "buildings",
    2: "roads_rail",
    3: "water_polygons",
    4: "water_lines",
    5: "green",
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
    """A column a layer adds: its name and its Arrow type (an integer or a boolean)."""

    name: str
    type: pa.DataType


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

# Header fields the caller of the writer must give; the writer adds the rest.
REQUIRED_HEADER = (
    "unit_m",
    "block_m",
    "origin",
    "m_per_degree",
    "box",
    "blocks_x",
    "release",
    "license",
    "attribution",
    "tool",
    "settings",
)


def layer_name(code: int) -> str:
    return LAYER_NAMES.get(code, f"layer{code}")
