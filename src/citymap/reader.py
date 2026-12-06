"""Reading a city file into flat arrays.

Every check the format asks for runs before the data it guards is decoded: the header's
size, the row group count, rows, list values and uncompressed size against the limits,
the byte range and CRC-32 of each row group, the column types, the consistency of the
lists, the line piece columns (all four or none, key and distance null together), a tile
file's `tile` object and `extent_m`, a joined file's `tile_grid` object, its extent and
its block edge, `cut_anchors` against the segment layer's cut ends off the ground (when
the segment layer is read whole), and at most one elevation per terrain point. Any damage
raises `CityFileError`, naming the row group where it can; no other exception leaves `read_city`.

The line piece columns `line_key` and `piece_start_dm` may be null: `LayerArrays.nulls`
gives their null masks, and `line_key` is read as np.uint64 without passing through floating
point.
"""

from __future__ import annotations

import json
import zlib
from collections.abc import Collection
from pathlib import Path
from typing import Any

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citymap.errors import CityFileError
from citymap.footer import rebuild_footer
from citymap.schema import (
    COMMON_FIELDS,
    COMMON_NAMES,
    FORMAT,
    FORMAT_VERSION,
    GRAPH_COLUMNS,
    HEADER_KEY,
    INFRASTRUCTURE,
    LAYER_COLUMNS,
    MAX_GROUP_BYTES,
    MAX_HEADER_BYTES,
    MAX_LIST_VALUES_PER_GROUP,
    MAX_ROW_GROUPS,
    MAX_ROWS_PER_GROUP,
    NULLABLE_COLUMNS,
    PIECE_NAMES,
    ROLE_LINE,
    ROLE_POINT,
    SPAN_FIELDS,
    TERRAIN_POINTS,
    LayerColumn,
    anchorless_rows_count_error,
    anchorless_rows_error,
    cut_anchors_count_error,
    cut_anchors_error,
    cut_ends_off_ground,
    layer_name,
    place_error,
    tile_error,
    tile_grid_error,
)
from citymap.types import CityFile, LayerArrays, ListValues, RowGroupInfo
from citymap.writer import chunk_range

_GROUP_FIELDS = ("layer", "block", "rows", "start", "length", "crc32")


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _header(metadata: Any) -> dict[str, Any]:
    entries = metadata.metadata or {}
    raw = entries.get(HEADER_KEY)
    if raw is None:
        raise CityFileError("no city file header (key 'citymap') in the file's metadata")
    if len(raw) > MAX_HEADER_BYTES:
        raise CityFileError(f"header of {len(raw)} bytes is over the limit of {MAX_HEADER_BYTES}")
    try:
        header = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError, RecursionError) as error:
        raise CityFileError(f"header is not valid JSON: {error}") from error
    if not isinstance(header, dict):
        raise CityFileError("header is not a JSON object")
    if header.get("format") != FORMAT:
        raise CityFileError(f"not a city file: format is {header.get('format')!r}")
    if header.get("format_version") != FORMAT_VERSION:
        raise CityFileError(f"format version {header.get('format_version')!r} is not supported")
    problem = (
        place_error(header)
        or tile_grid_error(header)
        or tile_error(header)
        or cut_anchors_error(header)
        or anchorless_rows_error(header)
    )
    if problem is not None:
        raise CityFileError(problem)
    return header


def _groups(header: dict[str, Any], metadata: Any, size: int, data: bytes) -> list[RowGroupInfo]:
    listed = header.get("row_groups")
    count = metadata.num_row_groups
    if count > MAX_ROW_GROUPS:
        raise CityFileError(f"{count} row groups are over the limit of {MAX_ROW_GROUPS}")
    if not isinstance(listed, list) or len(listed) != count:
        raise CityFileError("the header's row group list does not match the file's row groups")
    footer_start = size - 8 - int.from_bytes(data[-8:-4], "little")
    groups: list[RowGroupInfo] = []
    first_feature: dict[int, int] = {}
    for index, entry in enumerate(listed):
        if not isinstance(entry, dict) or not all(_is_int(entry.get(k)) for k in _GROUP_FIELDS):
            raise CityFileError(f"row group {index}: header entry is incomplete")
        layer, block = entry["layer"], entry["block"]
        where = f"row group {index} (layer {layer_name(layer)}, block {block})"
        row_group = metadata.row_group(index)
        if entry["rows"] != row_group.num_rows:
            raise CityFileError("row count differs from the header", where)
        if row_group.num_rows > MAX_ROWS_PER_GROUP:
            raise CityFileError(f"{row_group.num_rows} rows are over the limit", where)
        if row_group.total_byte_size > MAX_GROUP_BYTES:
            raise CityFileError(f"{row_group.total_byte_size} bytes are over the limit", where)
        for column in range(row_group.num_columns):
            if row_group.column(column).num_values > MAX_LIST_VALUES_PER_GROUP:
                raise CityFileError("a column holds more values than the limit", where)
        start, length = chunk_range(row_group)
        if (start, length) != (entry["start"], entry["length"]):
            raise CityFileError("byte range differs from the file's metadata", where)
        if start < 4 or start + length > footer_start:
            raise CityFileError("byte range lies outside the data", where)
        if zlib.crc32(data[start : start + length]) != entry["crc32"]:
            raise CityFileError("checksum mismatch", where)
        if groups and (layer, block) == (groups[-1].layer, groups[-1].block):
            raise CityFileError("the same layer and block twice in a row", where)
        if groups and layer < groups[-1].layer:
            raise CityFileError("layers out of order", where)
        groups.append(
            RowGroupInfo(
                layer,
                block,
                row_group.num_rows,
                start,
                length,
                entry["crc32"],
                first_feature.get(layer, 0),
            )
        )
        first_feature[layer] = first_feature.get(layer, 0) + row_group.num_rows
    return groups


def _check_schema(schema: pa.Schema) -> None:
    for field in COMMON_FIELDS:
        index = schema.get_field_index(field.name)
        if index < 0:
            raise CityFileError(f"column {field.name} is missing")
        if not schema.field(index).type.equals(field.type, check_metadata=False):
            raise CityFileError(f"column {field.name} has type {schema.field(index).type}")


def _list_parts(column: pa.ChunkedArray, where: str, name: str) -> tuple[np.ndarray, np.ndarray]:
    array = column.combine_chunks()
    if not isinstance(array, pa.ListArray) or array.null_count:
        raise CityFileError(f"column {name} is not a list without nulls", where)
    offsets = array.offsets.to_numpy().astype(np.int64)
    values = array.values.to_numpy(zero_copy_only=False).astype(np.int64)
    return offsets - offsets[0], values[offsets[0] : offsets[-1]] if len(offsets) else values


def layer_columns(schema: pa.Schema, code: int) -> list[LayerColumn]:
    """The columns of a layer that a file's schema holds: those of the layer's code that
    are in the schema."""
    return [c for c in LAYER_COLUMNS.get(code, ()) if schema.get_field_index(c.name) >= 0]


def _read_group(
    parquet: pq.ParquetFile,
    index: int,
    info: RowGroupInfo,
    schema: pa.Schema,
    wanted: Collection[str] | None = None,
) -> dict[str, Any]:
    where = f"row group {index} (layer {layer_name(info.layer)}, block {info.block})"
    present = layer_columns(schema, info.layer)
    for column in present:
        found = schema.field(schema.get_field_index(column.name)).type
        if column.is_list != pa.types.is_list(found):
            raise CityFileError(f"column {column.name} has type {found}", where)
    known = [c.name for c in present]
    pieces = [name for name in known if name in PIECE_NAMES]
    if pieces and len(pieces) != len(PIECE_NAMES):
        raise CityFileError("the line piece columns are not all four", where)
    graph = [name for name in known if name in GRAPH_COLUMNS]
    if graph and len(graph) != len(GRAPH_COLUMNS):
        raise CityFileError("the road graph's columns are not both there", where)
    if wanted is not None:
        present = [c for c in present if c.name in wanted]
        known = [c.name for c in present]
        pieces = [name for name in known if name in PIECE_NAMES]
    table = parquet.read_row_group(index, columns=[*COMMON_NAMES, *known])
    rows = table.num_rows
    layer = table.column("layer").to_numpy().astype(np.int64)
    block = table.column("block").to_numpy().astype(np.int64)
    if rows and (np.any(layer != info.layer) or np.any(block != info.block)):
        raise CityFileError("rows of another layer or block", where)
    size_offsets, sizes = _list_parts(table.column("part_sizes"), where, "part_sizes")
    role_offsets, roles = _list_parts(table.column("part_roles"), where, "part_roles")
    x_offsets, xs = _list_parts(table.column("xs"), where, "xs")
    y_offsets, ys = _list_parts(table.column("ys"), where, "ys")
    if not np.array_equal(size_offsets, role_offsets):
        raise CityFileError("part sizes and roles differ in length", where)
    if not np.array_equal(x_offsets, y_offsets):
        raise CityFileError("xs and ys differ in length", where)
    if np.any(np.diff(size_offsets) < 1) or np.any(sizes < 1):
        raise CityFileError("a feature without parts or a part without vertices", where)
    if info.layer == INFRASTRUCTURE:
        if np.any(np.isin(roles, [0, 1, ROLE_LINE, ROLE_POINT], invert=True)):
            raise CityFileError("a part role other than 0, 1, 2 or 3", where)
        _check_infrastructure(roles, size_offsets, sizes, where)
    elif np.any(np.isin(roles, [0, 1], invert=True)):
        raise CityFileError("a part role other than 0 or 1", where)
    part_sum = np.add.reduceat(sizes, size_offsets[:-1]) if rows else np.zeros(0, np.int64)
    if not np.array_equal(part_sum, np.diff(x_offsets)):
        raise CityFileError("part sizes do not add up to the vertices", where)
    if rows and (np.any(xs[x_offsets[:-1]] != 0) or np.any(ys[y_offsets[:-1]] != 0)):
        raise CityFileError("a feature's first vertex is not at (x0, y0)", where)
    counts = np.diff(x_offsets)
    x = xs + np.repeat(table.column("x0").to_numpy().astype(np.int64), counts)
    y = ys + np.repeat(table.column("y0").to_numpy().astype(np.int64), counts)
    columns: dict[str, np.ndarray] = {}
    lists: dict[str, tuple[np.ndarray, np.ndarray]] = {}
    nulls: dict[str, np.ndarray] = {}
    for column_info in present:
        name = column_info.name
        column = table.column(name)
        if name in NULLABLE_COLUMNS:
            columns[name], nulls[name] = _nullable(column, name, where)
            continue
        if column.null_count:
            raise CityFileError(f"column {name} is null in its own layer", where)
        if column_info.is_list:
            list_offsets, values = _list_parts(column, where, name)
            lists[name] = (np.diff(list_offsets), values)
        else:
            columns[name] = column.to_numpy()
    if (
        "line_key" in nulls
        and "piece_start_dm" in nulls
        and not np.array_equal(nulls["line_key"], nulls["piece_start_dm"])
    ):
        raise CityFileError(
            "a line piece has a key without a distance or a distance without a key", where
        )
    if "spans" in lists:
        _check_spans(*lists["spans"], counts, where)
    if "zs" in lists and info.layer == TERRAIN_POINTS and np.any(lists["zs"][0] > 1):
        raise CityFileError("a terrain point holds more than one elevation", where)
    if "zs" in lists:
        _check_heights(lists["zs"][0], counts, where)
    if GRAPH_COLUMNS[0] in lists and GRAPH_COLUMNS[1] in lists:
        _check_nodes(lists[GRAPH_COLUMNS[0]], lists[GRAPH_COLUMNS[1]], counts, where)
    return {
        "block": block,
        "kind": table.column("kind").to_numpy().astype(np.int64),
        "part_counts": np.diff(size_offsets),
        "sizes": sizes,
        "roles": roles,
        "x": x,
        "y": y,
        "columns": columns,
        "lists": lists,
        "nulls": nulls,
    }


_NULLABLE_TYPES = {"line_key": np.dtype(np.uint64), "piece_start_dm": np.dtype(np.uint32)}


def _nullable(column: pa.ChunkedArray, name: str, where: str) -> tuple[np.ndarray, np.ndarray]:
    """The values of a column that may be null, 0 under a null, and its null mask. Taken
    apart because pyarrow's `to_numpy` of a nullable integer column gives float64, which
    would lose a 64-bit key; a signed column of the right width is read as unsigned."""
    array = column.combine_chunks()
    mask = np.asarray(array.is_null().to_numpy(zero_copy_only=False), dtype=bool)
    values = np.asarray(array.fill_null(0).to_numpy(zero_copy_only=False))
    expected = _NULLABLE_TYPES[name]
    if values.dtype.kind == "i" and values.dtype.itemsize == expected.itemsize:
        values = values.view(expected)
    if values.dtype != expected:
        raise CityFileError(f"column {name} has type {array.type}", where)
    return values, mask


def _check_infrastructure(
    roles: np.ndarray, part_offsets: np.ndarray, sizes: np.ndarray, where: str
) -> None:
    """One geometry per infrastructure row: a point (one part of role point with one vertex),
    lines (every part of role line with two or more vertices) or rings (parts of role outer
    and hole)."""
    features = len(part_offsets) - 1
    feature = np.repeat(np.arange(features), np.diff(part_offsets))
    points = roles == ROLE_POINT
    lines = roles == ROLE_LINE
    rings = roles < ROLE_LINE
    kinds = [
        np.bincount(feature, weights=part, minlength=features) > 0
        for part in (points, lines, rings)
    ]
    if np.any(np.sum(kinds, axis=0) > 1):
        raise CityFileError("an infrastructure row mixes point, line and ring parts", where)
    if np.any(np.bincount(feature, weights=points, minlength=features) > 1) or np.any(
        sizes[points] != 1
    ):
        raise CityFileError("an infrastructure point is not one part of one vertex", where)
    if np.any(sizes[lines] < 2):
        raise CityFileError("an infrastructure line part has fewer than two vertices", where)


def _check_spans(counts: np.ndarray, values: np.ndarray, vertices: np.ndarray, where: str) -> None:
    """Spans come in fields of four (kind, value, first, last), with first and last vertex
    inside the feature and first not after last."""
    if np.any(counts % SPAN_FIELDS):
        raise CityFileError("a feature's spans are not whole (four values per span)", where)
    spans = values.reshape(-1, SPAN_FIELDS)
    feature = np.repeat(np.arange(len(counts)), counts // SPAN_FIELDS)
    first, last = spans[:, 2], spans[:, 3]
    if np.any(first < 0) or np.any(first > last) or np.any(last >= vertices[feature]):
        raise CityFileError("a span lies outside its feature's vertices", where)


def _check_heights(counts: np.ndarray, vertices: np.ndarray, where: str) -> None:
    """A feature's heights are none (every vertex on the ground) or one per vertex."""
    if np.any((counts != 0) & (counts != vertices)):
        raise CityFileError("a feature's heights are neither empty nor one per vertex", where)


def _check_nodes(
    at: tuple[np.ndarray, np.ndarray],
    numbers: tuple[np.ndarray, np.ndarray],
    vertices: np.ndarray,
    where: str,
) -> None:
    """Per feature as many node numbers as node vertices; the vertices strictly increasing
    and each a vertex of the feature; no negative number."""
    at_counts, at_values = at
    number_counts, number_values = numbers
    if not np.array_equal(at_counts, number_counts):
        raise CityFileError("a feature's node vertices and node numbers differ in length", where)
    if len(at_values) == 0:
        return
    feature = np.repeat(np.arange(len(at_counts)), at_counts)
    if np.any(at_values < 0) or np.any(at_values >= vertices[feature]):
        raise CityFileError("a node lies outside its feature's vertices", where)
    same = feature[1:] == feature[:-1]
    if np.any(same & (at_values[1:] <= at_values[:-1])):
        raise CityFileError("a feature's node vertices are not in increasing order", where)
    if np.any(number_values < 0):
        raise CityFileError("a node number is negative", where)


def _check_numbering(layer: LayerArrays) -> None:
    """The node numbers of the file, row by row in file order, first appear as 0, 1, 2 and
    so on."""
    numbers = layer.lists.get(GRAPH_COLUMNS[1])
    if numbers is None or len(numbers.values) == 0:
        return
    values = np.asarray(numbers.values, dtype=np.int64)
    _, first = np.unique(values, return_index=True)
    order = values[np.sort(first)]
    if not np.array_equal(order, np.arange(len(order), dtype=np.int64)):
        raise CityFileError(
            "the road graph's node numbers do not first appear as 0, 1, 2 and so on"
        )


def _assemble(code: int, pieces: list[dict[str, Any]]) -> LayerArrays:
    def cat(key: str) -> np.ndarray:
        arrays = [p[key] for p in pieces]
        return np.concatenate(arrays) if arrays else np.zeros(0, np.int64)

    names = pieces[0]["columns"].keys() if pieces else []
    list_names = pieces[0]["lists"].keys() if pieces else []
    null_names = pieces[0]["nulls"].keys() if pieces else []
    lists = {}
    for n in list_names:
        counts = np.concatenate([p["lists"][n][0] for p in pieces])
        lists[n] = ListValues(
            offsets=np.concatenate([[0], np.cumsum(counts)]).astype(np.int64),
            values=np.concatenate([p["lists"][n][1] for p in pieces]).astype(np.int64),
        )
    return LayerArrays(
        code=code,
        block=cat("block"),
        kind=cat("kind"),
        part_offsets=np.concatenate([[0], np.cumsum(cat("part_counts"))]).astype(np.int64),
        vertex_offsets=np.concatenate([[0], np.cumsum(cat("sizes"))]).astype(np.int64),
        x=cat("x"),
        y=cat("y"),
        roles=cat("roles").astype(np.uint8),
        columns={n: np.concatenate([p["columns"][n] for p in pieces]) for n in names},
        lists=lists,
        nulls={n: np.concatenate([p["nulls"][n] for p in pieces]) for n in null_names},
    )


def _physical(type_: pa.DataType) -> tuple[int, ...]:
    if pa.types.is_boolean(type_):
        return (0,)
    if pa.types.is_int64(type_) or pa.types.is_uint64(type_):
        return (2,)
    return (1,)


def _allowed_leaves() -> dict[str, tuple[int, ...]]:
    """The leaf columns a city file may hold that this reader reads, with their Parquet
    physical types."""
    allowed: dict[str, tuple[int, ...]] = {}
    for field in COMMON_FIELDS:
        path = f"{field.name}.list.element" if pa.types.is_list(field.type) else field.name
        element = field.type.value_type if pa.types.is_list(field.type) else field.type
        allowed[path] = _physical(element)
    for columns in LAYER_COLUMNS.values():
        for column in columns:
            if column.is_list:
                allowed[f"{column.name}.list.element"] = _physical(column.type.value_type)
            else:
                allowed[column.name] = _physical(column.type)
    return allowed


def read_city(
    source: Path | bytes,
    layers: Collection[str] | None = None,
    columns: Collection[str] | None = None,
) -> CityFile:
    """Read a city file, whole by default. Raises `CityFileError` for any damage. With
    `layers` (names) only those layers are decoded, and with `columns` only those of a
    layer's own columns (its geometry always); the header, every row group's checks against
    it and the CRC-32 of every row group are checked as for a whole read, and `row_groups`
    lists every row group."""
    try:
        data = source if isinstance(source, bytes) else Path(source).read_bytes()
    except OSError as error:
        raise CityFileError(f"cannot read {source}: {error}") from error
    try:
        return _read(data, layers, columns)
    except CityFileError:
        raise
    except Exception as error:  # noqa: BLE001 - nothing but CityFileError may leave
        raise CityFileError(f"damaged file ({type(error).__name__}: {error})") from error


def _read(
    data: bytes, layers: Collection[str] | None = None, columns: Collection[str] | None = None
) -> CityFile:
    size = len(data)
    if size < 12 or data[:4] != b"PAR1" or data[-4:] != b"PAR1":
        raise CityFileError("not a Parquet file")
    footer = int.from_bytes(data[-8:-4], "little")
    if footer > size - 12:
        raise CityFileError("footer length exceeds the file")
    rebuilt, leaves = rebuild_footer(data)
    allowed = _allowed_leaves()
    for leaf in leaves:
        if leaf.path in allowed and leaf.physical not in allowed[leaf.path]:
            raise CityFileError(f"column {leaf.path} has physical type {leaf.physical}")
    parquet = pq.ParquetFile(pa.BufferReader(rebuilt))
    metadata = parquet.metadata
    header = _header(metadata)
    groups = _groups(header, metadata, size, data)
    schema = parquet.schema_arrow
    _check_schema(schema)
    pieces: dict[int, list[dict[str, Any]]] = {}
    for index, info in enumerate(groups):
        if layers is not None and layer_name(info.layer) not in layers:
            continue
        pieces.setdefault(info.layer, []).append(_read_group(parquet, index, info, schema, columns))
    found = {layer_name(code): _assemble(code, pieces[code]) for code in sorted(pieces)}
    for layer in found.values():
        _check_numbering(layer)
    if columns is None and (layers is None or SEGMENTS in layers):
        _check_cut_anchors(header, found.get(SEGMENTS))
    return CityFile(header=header, layers=found, row_groups=groups)


SEGMENTS = "segments"


def _check_cut_anchors(header: dict[str, Any], segments: LayerArrays | None) -> None:
    """The header's `cut_anchors` against the segment layer's cut ends off the ground, and
    its `anchorless_rows` against the layer's rows."""
    off_ground = 0
    starts: Any = None
    ends: Any = None
    if segments is not None and "cut_start" in segments.columns:
        starts, ends = segments.columns["cut_start"], segments.columns["cut_end"]
        zs = segments.lists.get("zs")
        off_ground = cut_ends_off_ground(
            starts,
            ends,
            None if zs is None else zs.offsets,
            None if zs is None else zs.values,
        )
    problem = cut_anchors_count_error(header, off_ground) or anchorless_rows_count_error(
        header, starts, ends
    )
    if problem is not None:
        raise CityFileError(problem)
