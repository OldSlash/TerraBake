"""The terrain file: a grid of ground heights for one area, beside its city file, or for one
tile of a set, beside its city tile.

The format is specified in `openspec/specs/terrain-file-format/spec.md`. One Parquet file,
one row and one row group per square block of points; each row holds the block number,
the block's heights as differences along its rows, and the source of every point. The
header is a JSON object under the key `cityterrain`, with the CRC-32 of each row group.
The footer is checked and rebuilt by the same code as the city file's.

A terrain tile file (its header holds a `tile` object) covers the closed square of its
tile, (n / cell + 1)² points with both borders, and holds them in one block, number 0:
`block_m` is the tile edge, `blocks_x` 1 and `block_min` the tile's (i, j).
"""

from __future__ import annotations

import io
import json
import math
import zlib
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citymap.dump import dump_value, header_lines
from citymap.errors import CityFileError, CitymapError
from citymap.footer import rebuild_footer
from citymap.schema import MAX_GROUP_BYTES, MAX_HEADER_BYTES, MAX_ROW_GROUPS, place_error
from citymap.writer import ByteSink, chunk_range

FORMAT = "cityterrain"
FORMAT_VERSION = 0
HEADER_KEY = b"cityterrain"
SUFFIX = ".terrain.parquet"

DEFAULT_CELL_M = 5.0
DEFAULT_HEIGHT_UNIT_M = 0.1
DEFAULT_BLOCK_M = 2000.0
DEFAULT_ZSTD_LEVEL = 19

# Heights stay within ±2^30 units so that every difference fits a 32-bit integer.
MAX_HEIGHT = 1 << 30
MAX_SOURCES = 127
MAX_POINTS_PER_SIDE = 1 << 20
MAX_POINTS_PER_BLOCK = 50_000_000

SOURCE_FIELDS = (
    "key",
    "name",
    "producer",
    "kind",
    "resolution_m",
    "datum",
    "licence",
    "credit",
    "points",
)
SOURCE_KINDS = ("bare-earth", "surface")
REQUIRED_HEADER = (
    "system",
    "extent_m",
    "box",
    "cell_m",
    "height_unit_m",
    "block_m",
    "sources",
    "attribution",
    "provider",
    "tool",
    "settings",
)
_GROUP_FIELDS = ("block", "rows", "start", "length", "crc32")

FIELDS: tuple[pa.Field, ...] = (
    pa.field("block", pa.int32(), nullable=False),
    pa.field("heights", pa.list_(pa.field("element", pa.int32(), nullable=False)), nullable=False),
    pa.field("sources", pa.list_(pa.field("element", pa.int8(), nullable=False)), nullable=False),
)
_LEAVES = {"block": 1, "heights.list.element": 1, "sources.list.element": 1}  # INT32


@dataclass
class TerrainFile:
    """A terrain file read back: the header, and the whole grid of heights (in height
    units) and sources (0 for none, else the position in the header's list plus one),
    row j from the south, point i from the west."""

    header: dict[str, Any]
    heights: np.ndarray
    sources: np.ndarray
    row_groups: list[dict[str, int]]

    @property
    def points_x(self) -> int:
        return int(self.heights.shape[1])

    @property
    def points_y(self) -> int:
        return int(self.heights.shape[0])

    @property
    def first_point(self) -> tuple[int, int]:
        """The indices (i, j) of the grid's south-west point: it lies at i * cell_m,
        j * cell_m metres from the origin of the file's coordinate system."""
        i0, j0 = self.header["first_point"]
        return int(i0), int(j0)


def block_points(block_m: float, cell_m: float) -> int:
    """Points per block side: `block_m` / `cell_m`, which must be a whole number."""
    if not (math.isfinite(cell_m) and cell_m > 0 and math.isfinite(block_m) and block_m > 0):
        raise CitymapError(f"spacing {cell_m} and block edge {block_m} must be above 0")
    k = round(block_m / cell_m)
    if k < 1 or abs(k * cell_m - block_m) > 1e-9 * block_m:
        raise CitymapError(
            f"the block edge {block_m} m is not a whole multiple of the spacing {cell_m} m"
        )
    return k


def grid_over(extent_m: Sequence[float], cell_m: float) -> tuple[int, int, int, int]:
    """The grid over an extent (west, south, east, north in metres from the origin): the
    indices i0, j0 of its first point, at whole multiples of `cell_m` from the origin on or
    before the west and south edges, and the points across and up, the last on or beyond
    the east and north edges."""
    west, south, east, north = (float(v) for v in extent_m)
    i0 = math.floor(west / cell_m + 1e-9)
    j0 = math.floor(south / cell_m + 1e-9)
    i1 = math.ceil(east / cell_m - 1e-9)
    j1 = math.ceil(north / cell_m - 1e-9)
    return i0, j0, i1 - i0 + 1, j1 - j0 + 1


def grid_points(width_m: float, height_m: float, cell_m: float) -> tuple[int, int]:
    """Points across and up for a box of the given size: enough to reach its east and
    north edges."""
    return math.ceil(width_m / cell_m - 1e-9) + 1, math.ceil(height_m / cell_m - 1e-9) + 1


def encode_block(heights: np.ndarray) -> np.ndarray:
    """A block's heights as stored: the first point absolute, the first of each later row
    from the first of the row before, every other point from its west neighbour."""
    a = heights.astype(np.int64)
    d = np.empty_like(a)
    d[:, 1:] = a[:, 1:] - a[:, :-1]
    d[0, 0] = a[0, 0]
    d[1:, 0] = a[1:, 0] - a[:-1, 0]
    return d.ravel()


def decode_block(stored: np.ndarray, nx: int, ny: int) -> np.ndarray:
    """The inverse of `encode_block`."""
    d = stored.astype(np.int64).reshape(ny, nx)
    first = np.cumsum(d[:, 0])
    rows = d.copy()
    rows[:, 0] = first
    return np.cumsum(rows, axis=1)


def block_grid(
    i0: int, j0: int, points_x: int, points_y: int, k: int
) -> tuple[tuple[int, int], int, int]:
    """The blocks of k points a side, counted from the origin, that the grid touches: the
    column and row of the south-west block, and the number of columns and rows."""
    b0, c0 = i0 // k, j0 // k
    return (b0, c0), (i0 + points_x - 1) // k - b0 + 1, (j0 + points_y - 1) // k - c0 + 1


def _blocks(
    i0: int, j0: int, points_x: int, points_y: int, k: int
) -> Iterator[tuple[int, slice, slice]]:
    """Per block, in number order: its number and the rows and columns of the grid it
    holds (array indices, row 0 the grid's south row)."""
    (b0, c0), blocks_x, blocks_y = block_grid(i0, j0, points_x, points_y, k)
    for row in range(blocks_y):
        for column in range(blocks_x):
            c, b = c0 + row, b0 + column
            yield (
                row * blocks_x + column,
                slice(max(c * k, j0) - j0, min((c + 1) * k, j0 + points_y) - j0),
                slice(max(b * k, i0) - i0, min((b + 1) * k, i0 + points_x) - i0),
            )


TILE_MODES = ("point", "grid")


def tile_points(size_m: float, cell_m: float) -> int:
    """Points per tile edge, n / cell: the spacing must divide the tile edge."""
    if not (math.isfinite(cell_m) and cell_m > 0 and math.isfinite(size_m) and size_m > 0):
        raise CitymapError(f"spacing {cell_m} and tile edge {size_m} must be above 0")
    k = round(size_m / cell_m)
    if k < 1 or abs(k * cell_m - size_m) > 1e-9 * size_m:
        raise CitymapError(
            f"the spacing cell_m {cell_m} m does not divide the tile edge {size_m} m"
        )
    return k


def tile_problem(header: Mapping[str, Any]) -> str | None:
    """What is wrong with a terrain tile header's `tile` object and the grid and block
    fields it fixes, or None. Only for a header that holds `tile`."""
    tile = header.get("tile")
    if not isinstance(tile, dict):
        return "header field tile is not an object"
    if tile.get("mode") not in TILE_MODES:
        return f"header field tile.mode is {tile.get('mode')!r}, not point or grid"
    if tile["mode"] == "grid":
        if not _is_int(tile.get("strip")):
            return "a grid tile's header field tile.strip is not a whole number"
    elif "strip" in tile:
        return "a point tile's header holds tile.strip"
    for name in ("i", "j"):
        if not _is_int(tile.get(name)):
            return f"header field tile.{name} is not a whole number"
    size: Any = tile.get("size_m")
    if not _is_number(size) or size <= 0:
        return "header field tile.size_m is not a number above 0"
    cell: Any = header.get("cell_m")
    if not _is_number(cell) or cell <= 0:
        return "header field cell_m is not a number above 0"
    try:
        k = tile_points(float(size), float(cell))
    except CitymapError as error:
        return str(error)
    i, j, n = tile["i"], tile["j"], float(size)
    if header.get("extent_m") != [i * n, j * n, (i + 1) * n, (j + 1) * n]:
        return f"header field extent_m is not the square of tile ({i}, {j})"
    if header.get("first_point") != [i * k, j * k]:
        return f"header field first_point is not [{i * k}, {j * k}], tile ({i}, {j})'s first point"
    if header.get("points_x") != k + 1 or header.get("points_y") != k + 1:
        return f"header fields points_x and points_y are not {k + 1}, n / cell_m + 1"
    if header.get("block_m") != size:
        return "header field block_m is not the tile edge tile.size_m"
    if header.get("blocks_x") != 1 or header.get("block_min") != [i, j]:
        return f"header fields blocks_x and block_min are not 1 and [{i}, {j}]"
    return None


def _layout(
    header: Mapping[str, Any], points_x: int, points_y: int
) -> list[tuple[int, slice, slice]]:
    """The blocks of a grid in number order (number, rows, columns): one block holding every
    point for a terrain tile, else the blocks of `block_m` counted from the origin."""
    if "tile" in header:
        return [(0, slice(0, points_y), slice(0, points_x))]
    k = block_points(float(header["block_m"]), float(header["cell_m"]))
    i0, j0 = (int(v) for v in header["first_point"])
    return list(_blocks(i0, j0, points_x, points_y, k))


def _source_entries(sources: Sequence[Mapping[str, Any]], counts: np.ndarray) -> list[dict]:
    out = []
    for index, source in enumerate(sources):
        entry = {name: source[name] for name in SOURCE_FIELDS if name != "points"}
        entry["points"] = int(counts[index + 1])
        out.append(entry)
    return out


def _check_values(heights: np.ndarray, sources: np.ndarray, listed: int) -> None:
    if np.any(sources < 0) or np.any(sources > listed):
        raise CitymapError("a point's source is outside the header's list")
    if np.any(np.abs(heights) >= MAX_HEIGHT):
        raise CitymapError("a height is beyond ±2^30 units")
    if np.any(heights[sources == 0] != 0):
        raise CitymapError("a point without a source must have height 0")


class TerrainWriter:
    """A terrain file written into a binary stream block by block: give every block of the
    layout (`blocks`, in number order) through `write_block`, then `close`. The header's
    sources need every field but `points`, which is counted from the blocks. The bytes are
    those `terrain_bytes` gives for the whole grid."""

    def __init__(
        self,
        stream: BinaryIO,
        header: Mapping[str, Any],
        points_x: int,
        points_y: int,
        zstd_level: int = DEFAULT_ZSTD_LEVEL,
    ) -> None:
        missing = [k for k in REQUIRED_HEADER if k not in header]
        if missing:
            raise CitymapError(f"header fields missing: {', '.join(missing)}")
        if not 0 < zstd_level <= 19:
            raise CitymapError(f"zstd level {zstd_level} is outside 1 to 19")
        self.listed = list(header["sources"])
        if len(self.listed) > MAX_SOURCES:
            raise CitymapError(f"{len(self.listed)} sources are over the limit of {MAX_SOURCES}")
        for source in self.listed:
            absent = [f for f in SOURCE_FIELDS if f != "points" and f not in source]
            if absent:
                raise CitymapError(f"source {source.get('key')!r} lacks {', '.join(absent)}")
        k = block_points(float(header["block_m"]), float(header["cell_m"]))
        i0, j0, want_x, want_y = grid_over(header["extent_m"], float(header["cell_m"]))
        if (want_x, want_y) != (points_x, points_y):
            raise CitymapError(
                f"a grid of {points_x} x {points_y} points does not cover the extent "
                f"with {want_x} x {want_y}"
            )
        full = dict(header)
        full["first_point"] = [i0, j0]
        full["points_x"] = int(points_x)
        full["points_y"] = int(points_y)
        if "tile" in header:
            tile = header["tile"]
            full["block_min"] = [tile.get("i"), tile.get("j")] if isinstance(tile, dict) else None
            full["blocks_x"] = 1
            problem = tile_problem(full)
            if problem is not None:
                raise CitymapError(problem)
        else:
            first, blocks_x, _ = block_grid(i0, j0, points_x, points_y, k)
            full["block_min"] = [first[0], first[1]]
            full["blocks_x"] = blocks_x
        self.full = full
        self.zstd_level = zstd_level
        self.blocks = _layout(full, points_x, points_y)
        self.counts = np.zeros(len(self.listed) + 1, dtype=np.int64)
        self.groups: list[dict[str, int]] = []
        self.schema = pa.schema(FIELDS)
        self._sink = ByteSink(stream)
        self._writer = pq.ParquetWriter(
            self._sink,
            self.schema,
            compression="zstd",
            compression_level=zstd_level,
            use_dictionary=False,
            column_encoding={
                "block": "PLAIN",
                "heights.list.element": "PLAIN",
                "sources.list.element": "PLAIN",
            },
            write_page_checksum=True,
        )

    def write_block(self, heights: np.ndarray, sources: np.ndarray) -> None:
        """The next block of the layout: its heights and sources, row j from the south."""
        if len(self.groups) >= len(self.blocks):
            raise CitymapError("more blocks than the grid has")
        number, rows, cols = self.blocks[len(self.groups)]
        heights = np.asarray(heights)
        sources = np.asarray(sources)
        shape = (rows.stop - rows.start, cols.stop - cols.start)
        if heights.shape != shape or sources.shape != shape:
            raise CitymapError(f"block {number} needs {shape[1]} x {shape[0]} points")
        _check_values(heights, sources, len(self.listed))
        self.counts += np.bincount(sources.ravel().astype(np.int64), minlength=len(self.listed) + 1)
        stored = encode_block(heights)
        table = pa.Table.from_arrays(
            [
                pa.array([number], type=pa.int32()),
                pa.array([stored.astype(np.int32)], type=FIELDS[1].type),
                pa.array([sources.ravel().astype(np.int8)], type=FIELDS[2].type),
            ],
            schema=self.schema,
        )
        before = self._sink.tell()
        self._sink.mark()
        self._writer.write_table(table, row_group_size=1)
        after = self._sink.tell()
        self.groups.append(
            {
                "block": number,
                "rows": 1,
                "start": before,
                "length": after - before,
                "crc32": self._sink.crc,
            }
        )

    def close(self) -> dict[str, Any]:
        """Finish the file with its header; return the header as written."""
        if len(self.groups) != len(self.blocks):
            raise CitymapError(f"{len(self.groups)} of {len(self.blocks)} blocks written")
        full = dict(self.full)
        full["format"] = FORMAT
        full["format_version"] = FORMAT_VERSION
        full["sources"] = _source_entries(self.listed, self.counts)
        full["row_groups"] = self.groups
        problem = anchor_fields_error(full)
        if problem is not None:
            raise CitymapError(problem)
        settings = dict(full.get("settings", {}))
        settings["zstd_level"] = self.zstd_level
        full["settings"] = settings
        self._writer.add_key_value_metadata({HEADER_KEY: json.dumps(full, sort_keys=True).encode()})
        self._writer.close()
        return full


def check_ranges(metadata: Any, groups: Sequence[Mapping[str, int]]) -> None:
    """The byte ranges recorded while writing must be the ones the file's metadata states."""
    for index, group in enumerate(groups):
        if chunk_range(metadata.row_group(index)) != (group["start"], group["length"]):
            raise CitymapError(f"row group {index}: recorded range differs from the metadata")


def terrain_bytes(
    header: Mapping[str, Any],
    heights: np.ndarray,
    sources: np.ndarray,
    zstd_level: int = DEFAULT_ZSTD_LEVEL,
) -> bytes:
    """The bytes of a terrain file. `heights` and `sources` are the whole grid, row j from
    the south; the header's sources need every field but `points`, which is counted."""
    missing = [k for k in REQUIRED_HEADER if k not in header]
    if missing:
        raise CitymapError(f"header fields missing: {', '.join(missing)}")
    if not 0 < zstd_level <= 19:
        raise CitymapError(f"zstd level {zstd_level} is outside 1 to 19")
    heights = np.asarray(heights)
    sources = np.asarray(sources)
    if heights.ndim != 2 or heights.shape != sources.shape or heights.size == 0:
        raise CitymapError("heights and sources must be two grids of the same shape")
    listed = list(header["sources"])
    if len(listed) > MAX_SOURCES:
        raise CitymapError(f"{len(listed)} sources are over the limit of {MAX_SOURCES}")
    for source in listed:
        absent = [f for f in SOURCE_FIELDS if f != "points" and f not in source]
        if absent:
            raise CitymapError(f"source {source.get('key')!r} lacks {', '.join(absent)}")
    _check_values(heights, sources, len(listed))
    points_y, points_x = heights.shape
    sink = io.BytesIO()
    writer = TerrainWriter(sink, header, points_x, points_y, zstd_level)
    for _, rows, cols in writer.blocks:
        writer.write_block(heights[rows, cols], sources[rows, cols])
    full = writer.close()
    data = sink.getvalue()
    check_ranges(pq.ParquetFile(pa.BufferReader(data)).metadata, full["row_groups"])
    return data


def write_terrain(
    path: Path,
    header: Mapping[str, Any],
    heights: np.ndarray,
    sources: np.ndarray,
    zstd_level: int = DEFAULT_ZSTD_LEVEL,
) -> None:
    """Write a terrain file to `path`."""
    path.write_bytes(terrain_bytes(header, heights, sources, zstd_level))


# ---------------------------------------------------------------------------------- reader


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value: Any) -> bool:
    return (_is_int(value) or isinstance(value, float)) and math.isfinite(value)


def is_terrain(data: bytes) -> bool:
    """Whether a file is a terrain file, by its header key. The footer is checked first;
    any damage raises `CityFileError`."""
    try:
        if len(data) < 12 or data[:4] != b"PAR1" or data[-4:] != b"PAR1":
            raise CityFileError("not a Parquet file")
        if int.from_bytes(data[-8:-4], "little") > len(data) - 12:
            raise CityFileError("footer length exceeds the file")
        rebuilt, _ = rebuild_footer(data)
        entries = pq.ParquetFile(pa.BufferReader(rebuilt)).metadata.metadata or {}
    except CityFileError:
        raise
    except Exception as error:  # noqa: BLE001 - nothing but CityFileError may leave
        raise CityFileError(f"damaged file ({type(error).__name__}: {error})") from error
    return HEADER_KEY in entries


def _header(metadata: Any) -> dict[str, Any]:
    raw = (metadata.metadata or {}).get(HEADER_KEY)
    if raw is None:
        raise CityFileError("no terrain header (key 'cityterrain') in the file's metadata")
    if len(raw) > MAX_HEADER_BYTES:
        raise CityFileError(f"header of {len(raw)} bytes is over the limit of {MAX_HEADER_BYTES}")
    try:
        header = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError) as error:
        raise CityFileError(f"header is not valid JSON: {error}") from error
    if not isinstance(header, dict):
        raise CityFileError("header is not a JSON object")
    if header.get("format") != FORMAT:
        raise CityFileError(f"not a terrain file: format is {header.get('format')!r}")
    if header.get("format_version") != FORMAT_VERSION:
        raise CityFileError(f"format version {header.get('format_version')!r} is not supported")
    for name in ("cell_m", "block_m", "height_unit_m"):
        if not _is_number(header.get(name)) or header[name] <= 0:
            raise CityFileError(f"header field {name} is not a number above 0")
    for name in ("points_x", "points_y", "blocks_x"):
        value = header.get(name)
        if not isinstance(value, int) or isinstance(value, bool):
            raise CityFileError(f"header field {name} is out of range")
        if not 1 <= value <= MAX_POINTS_PER_SIDE:
            raise CityFileError(f"header field {name} is out of range")
    problem = place_error(header)
    if problem is not None:
        raise CityFileError(problem)
    first = header.get("first_point")
    if not (isinstance(first, list) and len(first) == 2 and all(_is_int(v) for v in first)):
        raise CityFileError("header field first_point is not two whole numbers")
    sources = header.get("sources")
    if not isinstance(sources, list) or len(sources) > MAX_SOURCES:
        raise CityFileError("header field sources is not a list of at most 127 sources")
    for index, source in enumerate(sources):
        if not isinstance(source, dict) or any(f not in source for f in SOURCE_FIELDS):
            raise CityFileError(f"source {index + 1} in the header is incomplete")
        if not _is_int(source["points"]) or source["points"] < 0:
            raise CityFileError(f"source {index + 1} has no point count")
    problem = anchor_fields_error(header)
    if problem is not None:
        raise CityFileError(problem)
    return header


ANCHOR_FIELDS = ("anchor_cells", "anchor_heights", "anchor_sources")
MAX_HEIGHT_UNITS = 1 << 30
NOT_BAKED = -1
"""The source of an anchor's four points where no terrain is baked, at height 0: a reader
takes such an anchor as no anchor beyond. Source 0 stays a point the provider has no data
for, of height 0."""


def anchor_fields_error(header: Mapping[str, Any]) -> str | None:
    """What is wrong with a terrain header's anchor points, or None (also when it holds
    none): `anchor_cells`, `anchor_heights` and `anchor_sources` all or none; lists of
    integers, four heights and four sources per anchor and two cells; a source within the
    header's list, or −1 (`NOT_BAKED`) for all four points of an anchor; and a point of
    source 0 or −1 at height 0."""
    given = [name for name in ANCHOR_FIELDS if name in header]
    if not given:
        return None
    missing = [name for name in ANCHOR_FIELDS if name not in header]
    if missing:
        return f"the header holds {', '.join(given)} without {', '.join(missing)}"
    values: dict[str, list[int]] = {}
    for name in ANCHOR_FIELDS:
        found: Any = header[name]
        if (
            not isinstance(found, list) or not found or not all(_is_int(v) for v in found)  # pyright: ignore[reportUnknownVariableType]
        ):
            return f"{name} is not a list of integers"
        values[name] = [int(v) for v in found]  # pyright: ignore[reportUnknownVariableType, reportUnknownArgumentType]
    heights, sources, cells = (
        values["anchor_heights"],
        values["anchor_sources"],
        values["anchor_cells"],
    )
    if len(heights) != len(sources):
        return "anchor_heights and anchor_sources differ in length"
    if len(heights) % 4:
        return "anchor_heights does not hold four points per anchor"
    if len(cells) != len(heights) // 2:
        return "anchor_cells does not hold two integers per anchor"
    listed: Any = header.get("sources")
    count = len(listed) if isinstance(listed, list) else 0  # pyright: ignore[reportUnknownArgumentType]
    for n, (height, source) in enumerate(zip(heights, sources, strict=True)):
        if not NOT_BAKED <= source <= count:
            return f"anchor_sources holds {source}, outside the header's {count} sources"
        if (source == NOT_BAKED) != (sources[n - n % 4] == NOT_BAKED):
            return "anchor_sources holds -1 for some but not all four points of an anchor"
        if source <= 0 and height != 0:
            return f"anchor_heights holds a height for a point of anchor_sources {source}"
        if abs(height) >= MAX_HEIGHT_UNITS:
            return "anchor_heights holds a height beyond ±2^30 units"
    return None


def read_terrain(source: Path | bytes) -> TerrainFile:
    """Read a whole terrain file. Raises `CityFileError` for any damage."""
    try:
        data = source if isinstance(source, bytes) else Path(source).read_bytes()
    except OSError as error:
        raise CityFileError(f"cannot read {source}: {error}") from error
    try:
        return _read(data)
    except CityFileError:
        raise
    except Exception as error:  # noqa: BLE001 - nothing but CityFileError may leave
        raise CityFileError(f"damaged file ({type(error).__name__}: {error})") from error


def _read(data: bytes) -> TerrainFile:
    size = len(data)
    if size < 12 or data[:4] != b"PAR1" or data[-4:] != b"PAR1":
        raise CityFileError("not a Parquet file")
    if int.from_bytes(data[-8:-4], "little") > size - 12:
        raise CityFileError("footer length exceeds the file")
    rebuilt, leaves = rebuild_footer(data)
    parquet = pq.ParquetFile(pa.BufferReader(rebuilt))
    metadata = parquet.metadata
    header = _header(metadata)
    if sorted((leaf.path, leaf.physical) for leaf in leaves) != sorted(_LEAVES.items()):
        raise CityFileError("the columns are not those of a terrain file")
    try:
        k = block_points(float(header["block_m"]), float(header["cell_m"]))
    except CitymapError as error:
        raise CityFileError(str(error)) from error
    points_x, points_y = header["points_x"], header["points_y"]
    i0, j0 = header["first_point"]
    if (i0, j0, points_x, points_y) != grid_over(header["extent_m"], float(header["cell_m"])):
        raise CityFileError("header fields first_point, points_x and points_y miss the extent")
    if "tile" in header:
        problem = tile_problem(header)
        if problem is not None:
            raise CityFileError(problem)
    else:
        first, blocks_x, _ = block_grid(i0, j0, points_x, points_y, k)
        if header["blocks_x"] != blocks_x:
            raise CityFileError("header field blocks_x does not match the grid")
        if header["block_min"] != [first[0], first[1]]:
            raise CityFileError("header field block_min does not match the grid")
    layout = _layout(header, points_x, points_y)
    count = metadata.num_row_groups
    if count > MAX_ROW_GROUPS or count != len(layout):
        raise CityFileError(f"{count} row groups for a grid of {len(layout)} blocks")
    schema = parquet.schema_arrow
    for field in FIELDS:
        index = schema.get_field_index(field.name)
        if index < 0 or not schema.field(index).type.equals(field.type, check_metadata=False):
            raise CityFileError(f"column {field.name} is missing or of another type")
    listed = header.get("row_groups")
    if not isinstance(listed, list) or len(listed) != count:
        raise CityFileError("the header's row group list does not match the file's row groups")
    footer_start = size - 8 - int.from_bytes(data[-8:-4], "little")
    n_sources = len(header["sources"])
    heights = np.zeros((points_y, points_x), dtype=np.int64)
    sources = np.zeros((points_y, points_x), dtype=np.int64)
    groups: list[dict[str, int]] = []
    for (number, rows, cols), (index, entry) in zip(layout, enumerate(listed), strict=True):
        where = f"row group {index} (block {number})"
        if not isinstance(entry, dict) or not all(_is_int(entry.get(f)) for f in _GROUP_FIELDS):
            raise CityFileError("header entry is incomplete", where)
        if entry["block"] != number or entry["rows"] != 1:
            raise CityFileError("blocks out of order or not one row each", where)
        row_group = metadata.row_group(index)
        if row_group.num_rows != 1:
            raise CityFileError("a block is not one row", where)
        if row_group.total_byte_size > MAX_GROUP_BYTES:
            raise CityFileError(f"{row_group.total_byte_size} bytes are over the limit", where)
        nx, ny = cols.stop - cols.start, rows.stop - rows.start
        for column in range(row_group.num_columns):
            if row_group.column(column).num_values > max(nx * ny, 1):
                raise CityFileError("a column holds more values than the block's points", where)
        start, length = chunk_range(row_group)
        if (start, length) != (entry["start"], entry["length"]):
            raise CityFileError("byte range differs from the file's metadata", where)
        if start < 4 or start + length > footer_start:
            raise CityFileError("byte range lies outside the data", where)
        if zlib.crc32(data[start : start + length]) != entry["crc32"]:
            raise CityFileError("checksum mismatch", where)
        table = parquet.read_row_group(index)
        if table.column("block").to_pylist() != [number]:
            raise CityFileError("the row holds another block number", where)
        stored = table.column("heights").combine_chunks().flatten().to_numpy().astype(np.int64)
        points = table.column("sources").combine_chunks().flatten().to_numpy().astype(np.int64)
        if len(stored) != nx * ny or len(points) != nx * ny:
            raise CityFileError(f"{len(stored)} heights for a block of {nx} x {ny} points", where)
        if np.any(points < 0) or np.any(points > n_sources):
            raise CityFileError("a point's source is outside the header's list", where)
        block = decode_block(stored, nx, ny)
        if np.any(np.abs(block) >= MAX_HEIGHT):
            raise CityFileError("a height is beyond ±2^30 units", where)
        grid_sources = points.reshape(ny, nx)
        if np.any(block[grid_sources == 0] != 0):
            raise CityFileError("a point without a source has a height", where)
        heights[rows, cols] = block
        sources[rows, cols] = grid_sources
        groups.append({f: int(entry[f]) for f in _GROUP_FIELDS})
    counts = np.bincount(sources.ravel(), minlength=n_sources + 1)
    for index, source in enumerate(header["sources"]):
        if source["points"] != int(counts[index + 1]):
            raise CityFileError(f"source {index + 1}: the header's point count is not the grid's")
    return TerrainFile(header=header, heights=heights, sources=sources, row_groups=groups)


# ------------------------------------------------------------------------------------ dump


def terrain_dump_lines(terrain: TerrainFile) -> Iterator[str]:
    yield "cityterrain-dump 0"
    yield from header_lines(terrain.header)
    for number, rows, cols in _layout(terrain.header, terrain.points_x, terrain.points_y):
        block = terrain.heights[rows, cols]
        points = terrain.sources[rows, cols]
        crc = zlib.crc32(block.astype("<i4").tobytes())
        counts = np.bincount(points.ravel(), minlength=1)
        per_source = " ".join(f"{s}:{int(c)}" for s, c in enumerate(counts.tolist()) if c)
        yield (
            f"block {number} points {block.shape[1]} {block.shape[0]}"
            f" min {dump_value(int(block.min()))} max {dump_value(int(block.max()))}"
            f" sum {dump_value(int(block.sum()))} crc32 {crc} sources {per_source}"
        )


def terrain_dump(terrain: TerrainFile) -> str:
    """The canonical dump of a terrain file, every line ending with a newline."""
    return "".join(line + "\n" for line in terrain_dump_lines(terrain))
