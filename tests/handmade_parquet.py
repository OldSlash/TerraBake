"""A city file assembled byte by byte, without pyarrow or the project's writer.

It follows the city file spec and the Parquet format: the magic `PAR1`, one data page
(version 1) per column chunk compressed with zstd, the file metadata in Thrift's compact
protocol, its length and the magic again. The city's header goes into the key-value
metadata with the CRC-32 of each row group's column chunks. Only what a tiny city file
needs is implemented: required and optional INT32 and INT64 columns with the signed and
unsigned integer logical types (an optional column has definition levels, and a null row
stores no value), and required three-level lists of INT32.
"""

from __future__ import annotations

import json
import struct
import zlib
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

import zstandard

# Thrift compact protocol type ids
_BOOL_TRUE, _BYTE, _I32, _I64, _BINARY, _LIST, _STRUCT = 1, 3, 5, 6, 8, 9, 12
# Parquet enums
_INT32, _INT64 = 1, 2
_REQUIRED, _OPTIONAL, _REPEATED = 0, 1, 2
_PLAIN, _RLE = 0, 3
_ZSTD = 6
_DATA_PAGE = 0
_LIST_CONVERTED, _INT_8, _INT_16 = 3, 15, 16
_UINT_8, _UINT_16, _UINT_32, _UINT_64 = 11, 12, 13, 14

# logical type name: physical type, bit width, signed, converted type (or None), the
# struct format of one plain value
_LOGICAL: dict[str, tuple[int, int, bool, int | None, str]] = {
    "int8": (_INT32, 8, True, _INT_8, "i"),
    "int16": (_INT32, 16, True, _INT_16, "i"),
    "int32": (_INT32, 32, True, None, "i"),
    "uint8": (_INT32, 8, False, _UINT_8, "i"),
    "uint16": (_INT32, 16, False, _UINT_16, "i"),
    "uint32": (_INT32, 32, False, _UINT_32, "I"),
    "uint64": (_INT64, 64, False, _UINT_64, "Q"),
}


def _varint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        if value:
            out.append(byte | 0x80)
        else:
            out.append(byte)
            return bytes(out)


def _zigzag(value: int) -> int:
    return (value << 1) ^ (value >> 63)


@dataclass
class _Struct:
    """A Thrift struct under construction: fields must be added in increasing id order."""

    out: bytearray = field(default_factory=bytearray)
    last: int = 0

    def _head(self, field_id: int, type_id: int) -> None:
        delta = field_id - self.last
        if 0 < delta <= 15:
            self.out.append((delta << 4) | type_id)
        else:
            self.out.append(type_id)
            self.out += _varint(_zigzag(field_id))
        self.last = field_id

    def i32(self, field_id: int, value: int) -> _Struct:
        self._head(field_id, _I32)
        self.out += _varint(_zigzag(value))
        return self

    def i64(self, field_id: int, value: int) -> _Struct:
        self._head(field_id, _I64)
        self.out += _varint(_zigzag(value))
        return self

    def byte(self, field_id: int, value: int) -> _Struct:
        self._head(field_id, _BYTE)
        self.out += struct.pack("b", value)
        return self

    def boolean(self, field_id: int, value: bool) -> _Struct:
        self._head(field_id, _BOOL_TRUE if value else 2)
        return self

    def binary(self, field_id: int, value: bytes) -> _Struct:
        self._head(field_id, _BINARY)
        self.out += _varint(len(value)) + value
        return self

    def struct(self, field_id: int, value: _Struct) -> _Struct:
        self._head(field_id, _STRUCT)
        self.out += value.end()
        return self

    def list(self, field_id: int, element_type: int, items: Sequence[bytes]) -> _Struct:
        self._head(field_id, _LIST)
        if len(items) < 15:
            self.out.append((len(items) << 4) | element_type)
        else:
            self.out.append(0xF0 | element_type)
            self.out += _varint(len(items))
        for item in items:
            self.out += item
        return self

    def end(self) -> bytes:
        return bytes(self.out) + b"\x00"


def _levels(values: Sequence[int]) -> bytes:
    """Levels of bit width 1 as RLE runs of the RLE/bit-packed hybrid, with the 4-byte
    length that data page version 1 puts in front."""
    body = bytearray()
    index = 0
    while index < len(values):
        run = 1
        while index + run < len(values) and values[index + run] == values[index]:
            run += 1
        body += _varint(run << 1) + bytes([values[index]])
        index += run
    return struct.pack("<I", len(body)) + bytes(body)


@dataclass
class Column:
    name: str
    # an int per row (None for a null in an optional column), or a list of ints per row
    # for a LIST column
    rows: list[Any]
    logical: str = "int32"  # a key of _LOGICAL; a list's elements are INT32
    optional: bool = False  # an optional flat column, with definition levels

    @property
    def is_list(self) -> bool:
        return bool(self.rows) and isinstance(self.rows[0], list)

    @property
    def physical(self) -> int:
        return _INT32 if self.is_list else _LOGICAL[self.logical][0]


def _page(column: Column) -> tuple[bytes, int, int]:
    """The column's single data page: page header plus compressed body; also the number
    of level entries and the uncompressed body size."""
    fmt = _LOGICAL[column.logical][4]
    if column.optional and not column.is_list:
        present = [value for value in column.rows if value is not None]
        defs = [0 if value is None else 1 for value in column.rows]
        body = _levels(defs) + struct.pack(f"<{len(present)}{fmt}", *present)
        count = len(column.rows)
    elif column.is_list:
        rep: list[int] = []
        defs: list[int] = []
        values: list[int] = []
        for row in column.rows:
            if not row:
                rep.append(0)
                defs.append(0)
            for i, value in enumerate(row):
                rep.append(0 if i == 0 else 1)
                defs.append(1)
                values.append(value)
        body = _levels(rep) + _levels(defs) + struct.pack(f"<{len(values)}i", *values)
        count = len(rep)
    else:
        body = struct.pack(f"<{len(column.rows)}{fmt}", *column.rows)
        count = len(column.rows)
    compressed = zstandard.ZstdCompressor(level=19, write_content_size=True).compress(body)
    data_page = _Struct().i32(1, count).i32(2, _PLAIN).i32(3, _RLE).i32(4, _RLE)
    header = (
        _Struct()
        .i32(1, _DATA_PAGE)
        .i32(2, len(body))
        .i32(3, len(compressed))
        .struct(5, data_page)
        .end()
    )
    return header + compressed, count, len(header) + len(body)


def _schema_elements(columns: Sequence[Column]) -> list[bytes]:
    def int_type(element: _Struct, logical: str) -> _Struct:
        _, width, signed, converted, _ = _LOGICAL[logical]
        if converted is not None:
            element.i32(6, converted)
        integer = _Struct().byte(1, width).boolean(2, signed)
        return element.struct(10, _Struct().struct(10, integer))

    elements = [_Struct().binary(4, b"schema").i32(5, len(columns)).end()]
    for column in columns:
        if column.is_list:
            outer = (
                _Struct()
                .i32(3, _REQUIRED)
                .binary(4, column.name.encode())
                .i32(5, 1)
                .i32(6, _LIST_CONVERTED)
                .struct(10, _Struct().struct(3, _Struct()))
            )
            elements.append(outer.end())
            elements.append(_Struct().i32(3, _REPEATED).binary(4, b"list").i32(5, 1).end())
            leaf = _Struct().i32(1, _INT32).i32(3, _REQUIRED).binary(4, b"element")
            elements.append(int_type(leaf, column.logical).end())
        else:
            repetition = _OPTIONAL if column.optional else _REQUIRED
            leaf = _Struct().i32(1, column.physical).i32(3, repetition)
            leaf.binary(4, column.name.encode())
            elements.append(int_type(leaf, column.logical).end())
    return elements


def assemble(
    header: dict[str, Any],
    groups: Sequence[tuple[int | None, int, list[Column]]],
    key: bytes = b"citymap",
) -> bytes:
    """A file of the given row groups, each (layer, block, columns), with the header under
    `key`. The header gets `row_groups` with each group's byte range and CRC-32; a group
    whose layer is None (a terrain file's block) lists no layer."""
    out = bytearray(b"PAR1")
    row_groups: list[bytes] = []
    listing: list[dict[str, int]] = []
    total_rows = 0
    for layer, block, columns in groups:
        start = len(out)
        chunks: list[bytes] = []
        group_bytes = 0
        rows = len(columns[0].rows)
        for column in columns:
            page, count, uncompressed = _page(column)
            offset = len(out)
            out += page
            path = [column.name, "list", "element"] if column.is_list else [column.name]
            meta = (
                _Struct()
                .i32(1, column.physical)
                .list(2, _I32, [_varint(_zigzag(_PLAIN)), _varint(_zigzag(_RLE))])
                .list(3, _BINARY, [_varint(len(p)) + p.encode() for p in path])
                .i32(4, _ZSTD)
                .i64(5, count)
                .i64(6, uncompressed)
                .i64(7, len(page))
                .i64(9, offset)
            )
            chunks.append(_Struct().i64(2, offset).struct(3, meta).end())
            group_bytes += uncompressed
        length = len(out) - start
        entry = {
            "block": block,
            "rows": rows,
            "start": start,
            "length": length,
            "crc32": zlib.crc32(bytes(out[start:])),
        }
        listing.append(entry if layer is None else {"layer": layer, **entry})
        row_groups.append(_Struct().list(1, _STRUCT, chunks).i64(2, group_bytes).i64(3, rows).end())
        total_rows += rows
    full = dict(header)
    full["row_groups"] = listing
    text = json.dumps(full, sort_keys=True).encode()
    key_value = _Struct().binary(1, key).binary(2, text).end()
    metadata = (
        _Struct()
        .i32(1, 1)
        .list(2, _STRUCT, _schema_elements(groups[0][2]))
        .i64(3, total_rows)
        .list(4, _STRUCT, row_groups)
        .list(5, _STRUCT, [key_value])
        .binary(6, b"handmade by the citymap tests")
        .end()
    )
    out += metadata + struct.pack("<I", len(metadata)) + b"PAR1"
    return bytes(out)
