"""Writing a city file: one Parquet file, one row group per layer and block, the header
in the file's key-value metadata with a CRC-32 per row group."""

from __future__ import annotations

import io
import json
import zlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, BinaryIO

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from citymap.errors import CitymapError
from citymap.footer import replace_key_value
from citymap.schema import (
    COMMON_FIELDS,
    DEFAULT_ZSTD_LEVEL,
    FORMAT,
    FORMAT_VERSION,
    HEADER_KEY,
    LAYER_COLUMNS,
    LIST_COLUMNS,
    NULLABLE_COLUMNS,
    PIECE_NAMES,
    REQUIRED_HEADER,
    anchorless_rows_count_error,
    anchorless_rows_error,
    cut_anchors_count_error,
    cut_anchors_error,
    cut_ends_off_ground,
    layer_name,
    tile_error,
    tile_grid_error,
)
from citymap.types import LayerArrays

SEGMENT_CODE = 2


@dataclass(frozen=True)
class LayerSpec:
    """What a file's schema needs of one layer: its code and the names of its columns and
    list columns."""

    code: int
    columns: tuple[str, ...]
    lists: tuple[str, ...]

    @classmethod
    def of(cls, layer: LayerArrays) -> LayerSpec:
        return cls(layer.code, tuple(layer.columns), tuple(layer.lists))


def _schema(layers: Sequence[LayerSpec]) -> pa.Schema:
    extra: dict[str, pa.DataType] = {}
    for layer in layers:
        known = {c.name: c.type for c in LAYER_COLUMNS.get(layer.code, ())}
        for name in [*layer.columns, *layer.lists]:
            if name not in known:
                raise CitymapError(f"layer {layer_name(layer.code)} has no column {name!r}")
            if name in extra and extra[name] != known[name]:
                raise CitymapError(f"column {name!r} has two types")
            extra[name] = known[name]
    fields = list(COMMON_FIELDS)
    fields += [pa.field(name, extra[name], nullable=True) for name in sorted(extra)]
    return pa.schema(fields)


def _check_layers(layers: Sequence[LayerSpec]) -> None:
    """Each layer once; the line piece columns in every line layer of a file or in none."""
    codes = [layer.code for layer in layers]
    if len(set(codes)) != len(codes):
        raise CitymapError("a layer is given twice")
    line_layers = [
        layer.code
        for layer in layers
        if any(c.name in PIECE_NAMES for c in LAYER_COLUMNS.get(layer.code, ()))
    ]
    cut_layers = [layer.code for layer in layers if PIECE_NAMES[0] in layer.columns]
    if cut_layers and cut_layers != line_layers:
        raise CitymapError("the line piece columns go in every line layer of a file or in none")


def _check_header(header: Mapping[str, Any], zstd_level: int) -> None:
    missing = [k for k in REQUIRED_HEADER if k not in header]
    if missing:
        raise CitymapError(f"header fields missing: {', '.join(missing)}")
    # a tile file's `tile`, a joined file's `tile_grid`, `cut_anchors` and `anchorless_rows`
    # as the readers check them
    given = dict(header)
    problem = (
        tile_grid_error(given)
        or tile_error(given)
        or cut_anchors_error(given)
        or anchorless_rows_error(given)
    )
    if problem is not None:
        raise CitymapError(problem)
    _check_level(zstd_level)


def _check_level(zstd_level: int) -> None:
    if not 0 < zstd_level <= 19:
        raise CitymapError(f"zstd level {zstd_level} is outside 1 to 19")


def _check(layer: LayerArrays) -> None:
    name = layer_name(layer.code)
    n = layer.feature_count
    if n < 0 or len(layer.block) != n or len(layer.kind) != n:
        raise CitymapError(f"layer {name}: block and kind need one value per feature")
    if layer.part_offsets[0] != 0 or layer.vertex_offsets[0] != 0:
        raise CitymapError(f"layer {name}: offsets must start at 0")
    if np.any(np.diff(layer.part_offsets) < 1) or np.any(np.diff(layer.vertex_offsets) < 1):
        raise CitymapError(f"layer {name}: every feature needs a part and every part a vertex")
    if int(layer.part_offsets[-1]) != layer.part_count or len(layer.roles) != layer.part_count:
        raise CitymapError(f"layer {name}: part offsets and roles disagree")
    if int(layer.vertex_offsets[-1]) != len(layer.x) or len(layer.x) != len(layer.y):
        raise CitymapError(f"layer {name}: vertex offsets and coordinates disagree")
    for column, values in layer.columns.items():
        if len(values) != n:
            raise CitymapError(f"layer {name}: column {column} needs one value per feature")
    lists = {c.name for c in LAYER_COLUMNS.get(layer.code, ()) if c.is_list}
    for column, values in layer.lists.items():
        if column not in lists:
            raise CitymapError(f"layer {name}: column {column} is not a list column")
        offsets = np.asarray(values.offsets)
        if (
            len(offsets) != n + 1
            or offsets[0] != 0
            or np.any(np.diff(offsets) < 0)
            or int(offsets[-1]) != len(values.values)
        ):
            raise CitymapError(f"layer {name}: list column {column} has inconsistent offsets")
    for column in layer.columns:
        if column in lists:
            raise CitymapError(f"layer {name}: list column {column} given as values")
    _check_pieces(layer, name, n)


def _check_pieces(layer: LayerArrays, name: str, n: int) -> None:
    """The line piece columns come all four or none, `line_key` as np.uint64; only
    `line_key` and `piece_start_dm` may be null, and only together."""
    pieces = [column for column in PIECE_NAMES if column in layer.columns]
    if pieces and len(pieces) != len(PIECE_NAMES):
        raise CitymapError(
            f"layer {name}: the line piece columns {', '.join(PIECE_NAMES)} go together"
        )
    for column, mask in layer.nulls.items():
        if column not in NULLABLE_COLUMNS or column not in layer.columns:
            raise CitymapError(f"layer {name}: column {column} cannot be null")
        if len(mask) != n:
            raise CitymapError(f"layer {name}: the nulls of {column} need one value per feature")
    if not pieces:
        return
    if np.asarray(layer.columns["line_key"]).dtype != np.uint64:
        raise CitymapError(f"layer {name}: line_key must be np.uint64")
    key, distance = (
        np.asarray(layer.nulls.get(c, np.zeros(n, dtype=bool)), dtype=bool)
        for c in NULLABLE_COLUMNS
    )
    if not np.array_equal(key, distance):
        raise CitymapError(f"layer {name}: line_key and piece_start_dm must be null together")


def _table(layer: LayerArrays, start: int, end: int, schema: pa.Schema) -> pa.Table:
    """The rows of features start..end of a layer."""
    parts = layer.part_offsets[start : end + 1]
    vertices = layer.vertex_offsets[parts]
    first = vertices[:-1]
    x0 = layer.x[first]
    y0 = layer.y[first]
    counts = np.diff(vertices)
    v0, v1 = int(vertices[0]), int(vertices[-1])
    xs = layer.x[v0:v1] - np.repeat(x0, counts)
    ys = layer.y[v0:v1] - np.repeat(y0, counts)
    part_offsets = pa.array((parts - parts[0]).astype(np.int32))
    vertex_offsets = pa.array((vertices - v0).astype(np.int32))
    sizes = np.diff(layer.vertex_offsets[int(parts[0]) : int(parts[-1]) + 1]).astype(np.int32)
    rows = end - start
    data: dict[str, pa.Array] = {
        "layer": pa.array(np.full(rows, layer.code, dtype=np.int8)),
        "block": pa.array(layer.block[start:end].astype(np.int32)),
        "kind": pa.array(layer.kind[start:end].astype(np.int16)),
        "x0": pa.array(x0.astype(np.int32)),
        "y0": pa.array(y0.astype(np.int32)),
        "part_sizes": pa.ListArray.from_arrays(part_offsets, pa.array(sizes)),
        "part_roles": pa.ListArray.from_arrays(
            part_offsets, pa.array(layer.roles[int(parts[0]) : int(parts[-1])].astype(np.int8))
        ),
        "xs": pa.ListArray.from_arrays(vertex_offsets, pa.array(xs.astype(np.int32))),
        "ys": pa.ListArray.from_arrays(vertex_offsets, pa.array(ys.astype(np.int32))),
    }
    arrays: list[pa.Array] = []
    for field in schema:
        if field.name in data:
            arrays.append(data[field.name])
        elif field.name in layer.nulls:
            mask = np.asarray(layer.nulls[field.name][start:end], dtype=bool)
            values = layer.columns[field.name][start:end]
            arrays.append(pa.array(values, type=field.type, mask=mask))
        elif field.name in layer.columns:
            arrays.append(pa.array(layer.columns[field.name][start:end], type=field.type))
        elif field.name in layer.lists:
            values = layer.lists[field.name]
            bounds = np.asarray(values.offsets[start : end + 1], dtype=np.int64)
            element = field.type.value_type.to_pandas_dtype()
            arrays.append(
                pa.ListArray.from_arrays(
                    pa.array((bounds - bounds[0]).astype(np.int32)),
                    pa.array(values.values[int(bounds[0]) : int(bounds[-1])].astype(element)),
                    type=field.type,
                )
            )
        else:
            arrays.append(pa.nulls(rows, type=field.type))
    return pa.Table.from_arrays(arrays, schema=schema)


def _runs(block: np.ndarray) -> list[tuple[int, int]]:
    """Consecutive runs of equal block values; a block may form one run only."""
    if len(block) == 0:
        return []
    change = np.flatnonzero(np.diff(block) != 0) + 1
    starts = np.concatenate([[0], change]).astype(int)
    ends = np.concatenate([change, [len(block)]]).astype(int)
    seen = block[starts]
    if len(np.unique(seen)) != len(seen):
        raise CitymapError("the features of one block must follow each other")
    return list(zip(starts.tolist(), ends.tolist(), strict=True))


class ByteSink:
    """A file-like sink around a binary stream that counts the bytes written through it and
    keeps the CRC-32 of those written since the last `mark`."""

    def __init__(self, raw: BinaryIO) -> None:
        self.raw = raw
        self.position = 0
        self.crc = 0

    def write(self, data: Any) -> int:
        view = memoryview(data)
        self.raw.write(view)
        self.position += view.nbytes
        self.crc = zlib.crc32(view, self.crc)
        return view.nbytes

    def mark(self) -> None:
        self.crc = 0

    def tell(self) -> int:
        return self.position

    def flush(self) -> None:
        self.raw.flush()

    def close(self) -> None:
        """The stream stays open: its owner closes it."""

    @property
    def closed(self) -> bool:
        return False

    def writable(self) -> bool:
        return True


class CityWriter:
    """A city file written into a binary stream one row group at a time: give each layer's
    features in code order, in file order and grouped by block, through `write` (a layer may
    come in several calls, each block in one), then `close` with the header. The bytes are
    those `city_bytes` gives for the same layers and header."""

    def __init__(
        self,
        stream: BinaryIO,
        layers: Sequence[LayerSpec],
        zstd_level: int = DEFAULT_ZSTD_LEVEL,
    ) -> None:
        _check_level(zstd_level)
        self.layers = sorted(layers, key=lambda layer: layer.code)
        _check_layers(self.layers)
        self.schema = _schema(self.layers)
        self.zstd_level = zstd_level
        leaf_paths = [
            f"{f.name}.list.element"
            if f.name in LIST_COLUMNS or pa.types.is_list(f.type)
            else f.name
            for f in self.schema
        ]
        self._sink = ByteSink(stream)
        self._writer = pq.ParquetWriter(
            self._sink,
            self.schema,
            compression="zstd",
            compression_level=zstd_level,
            use_dictionary=False,
            column_encoding=dict.fromkeys(leaf_paths, "PLAIN"),
            write_page_checksum=True,
        )
        self.groups: list[dict[str, int]] = []
        self._codes = [layer.code for layer in self.layers]
        self._written: set[tuple[int, int]] = set()
        self._off_ground = 0  # cut ends off the ground of the segment layer written
        # the cut codes of the segment layer's rows written, in file order
        self._cut_start: list[int] = []
        self._cut_end: list[int] = []

    def write(self, layer: LayerArrays) -> None:
        """Features of one layer, in file order, grouped by block; a block of a layer may
        not come twice."""
        if layer.code not in self._codes:
            raise CitymapError(f"layer {layer_name(layer.code)} is not one of the file's layers")
        if self.groups and layer.code < self.groups[-1]["layer"]:
            raise CitymapError("layers must come in order of their code")
        _check(layer)
        if layer.code == SEGMENT_CODE and "cut_start" in layer.columns:
            zs = layer.lists.get("zs")
            self._off_ground += cut_ends_off_ground(
                layer.columns["cut_start"],
                layer.columns["cut_end"],
                None if zs is None else zs.offsets,
                None if zs is None else zs.values,
            )
            self._cut_start += [int(v) for v in layer.columns["cut_start"]]
            self._cut_end += [int(v) for v in layer.columns["cut_end"]]
        for start, end in _runs(layer.block):
            block = int(layer.block[start])
            if (layer.code, block) in self._written:
                raise CitymapError("the features of one block must follow each other")
            self._written.add((layer.code, block))
            before = self._sink.tell()
            self._sink.mark()
            self._writer.write_table(
                _table(layer, start, end, self.schema), row_group_size=end - start
            )
            after = self._sink.tell()
            self.groups.append(
                {
                    "layer": layer.code,
                    "block": block,
                    "rows": end - start,
                    "start": before,
                    "length": after - before,
                    "crc32": self._sink.crc,
                }
            )

    def close(self, header: Mapping[str, Any]) -> dict[str, Any]:
        """Put the header with the row group list into the file's footer and finish the
        file; return the header as written."""
        _check_header(header, self.zstd_level)
        given = dict(header)
        problem = cut_anchors_count_error(given, self._off_ground) or anchorless_rows_count_error(
            given, self._cut_start, self._cut_end
        )
        if problem is not None:
            raise CitymapError(problem)
        full = dict(header)
        full["format"] = FORMAT
        full["format_version"] = FORMAT_VERSION
        full["layers"] = {layer_name(code): code for code in self._codes}
        full["row_groups"] = self.groups
        settings = dict(full.get("settings", {}))
        settings["zstd_level"] = self.zstd_level
        full["settings"] = settings
        self._writer.add_key_value_metadata({HEADER_KEY: json.dumps(full, sort_keys=True).encode()})
        self._writer.close()
        return full


def file_header(data: bytes, key: bytes = HEADER_KEY) -> tuple[dict[str, Any], bytes]:
    """The header of a file written by this package as it stands in its footer: the parsed
    object and its bytes."""
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata.metadata or {}
    raw = metadata.get(key)
    if raw is None:
        raise CitymapError(f"the file holds no {key.decode()!r} header")
    return json.loads(raw), bytes(raw)


def rewrite_header(
    data: bytes, changes: Mapping[str, Any | None], key: bytes = HEADER_KEY
) -> bytes:
    """A file's bytes with header fields set (a value of None leaves the field out) and only
    its footer written again: the bytes of a file written whole with that header. The caller
    answers for the fields' agreement with the file's layers."""
    header, raw = file_header(data, key)
    for name, value in changes.items():
        if value is None:
            header.pop(name, None)
        else:
            header[name] = value
    if key == HEADER_KEY:
        problem = cut_anchors_error(header) or anchorless_rows_error(header)
        if problem is not None:
            raise CitymapError(problem)
    text = json.dumps(header, sort_keys=True).encode()
    if text == raw:
        return data
    return replace_key_value(data, key, raw, text)


def city_bytes(
    header: Mapping[str, Any], layers: Sequence[LayerArrays], zstd_level: int = DEFAULT_ZSTD_LEVEL
) -> bytes:
    """The bytes of a city file. Layers are written in order of their code; within a
    layer the features must already be in file order, grouped by block."""
    _check_header(header, zstd_level)
    ordered = sorted(layers, key=lambda layer: layer.code)
    specs = [LayerSpec.of(layer) for layer in ordered]
    if len({s.code for s in specs}) != len(specs):
        raise CitymapError("a layer is given twice")
    for layer in ordered:
        _check(layer)
    sink = io.BytesIO()
    writer = CityWriter(sink, specs, zstd_level)
    for layer in ordered:
        writer.write(layer)
    full = writer.close(header)
    data = sink.getvalue()
    _verify_ranges(data, full["row_groups"])
    return data


def _verify_ranges(data: bytes, groups: list[dict[str, int]]) -> None:
    """The byte ranges recorded while writing must be the ones the file's metadata states."""
    metadata = pq.ParquetFile(pa.BufferReader(data)).metadata
    for index, group in enumerate(groups):
        row_group = metadata.row_group(index)
        start, length = chunk_range(row_group)
        if (start, length) != (group["start"], group["length"]):
            raise CitymapError(f"row group {index}: recorded range differs from the metadata")
        if zlib.crc32(data[start : start + length]) != group["crc32"]:
            raise CitymapError(f"row group {index}: checksum taken before the bytes were final")


def verify_file(path: Path, groups: list[dict[str, int]]) -> None:
    """`_verify_ranges` of a city file written into a file: each row group's range against
    the file's metadata and its CRC-32 against the bytes on disk, one group at a time."""
    metadata = pq.ParquetFile(path).metadata
    with path.open("rb") as stream:
        for index, group in enumerate(groups):
            start, length = chunk_range(metadata.row_group(index))
            if (start, length) != (group["start"], group["length"]):
                raise CitymapError(f"row group {index}: recorded range differs from the metadata")
            stream.seek(start)
            if zlib.crc32(stream.read(length)) != group["crc32"]:
                raise CitymapError(f"row group {index}: checksum taken before the bytes were final")


def chunk_range(row_group: Any) -> tuple[int, int]:
    """First byte and total stored size of a row group's column chunks."""
    starts = []
    total = 0
    for i in range(row_group.num_columns):
        column = row_group.column(i)
        first = column.data_page_offset
        if column.has_dictionary_page and column.dictionary_page_offset is not None:
            first = min(first, column.dictionary_page_offset)
        starts.append(first)
        total += column.total_compressed_size
    return min(starts), total


def write_city(
    path: Path,
    header: Mapping[str, Any],
    layers: Sequence[LayerArrays],
    zstd_level: int = DEFAULT_ZSTD_LEVEL,
) -> None:
    """Write a city file to `path`."""
    path.write_bytes(city_bytes(header, layers, zstd_level))
