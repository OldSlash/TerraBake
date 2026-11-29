"""The Parquet footer, checked and rebuilt with our own code before pyarrow reads it.

pyarrow 26 aborts the whole process, instead of raising, on some damaged footers (measured:
a changed byte in a column's `path_in_schema`, and in a column chunk's size statistics).
So the reader parses the footer here, with a bounds-checked reader of Thrift's compact
protocol, checks every field a city file needs against the schema and the data, and
writes a new minimal footer from the checked fields only: statistics, page indexes, bloom
filters and other optional entries are left out. pyarrow then reads the data pages, which
the row group checksums cover, together with that rebuilt footer.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass
from typing import Any

from citymap.errors import CityFileError, CitymapError

_MAX_DEPTH = 32
_MAX_LIST = 10_000_000

# Thrift compact protocol types
_TRUE, _FALSE, _BYTE, _I16, _I32, _I64, _DOUBLE, _BINARY, _LIST, _SET, _MAP, _STRUCT = range(1, 13)
_INTEGERS = (_I16, _I32, _I64)

# Parquet enums
_REQUIRED, _OPTIONAL, _REPEATED = 0, 1, 2
_ENCODINGS = {0, 2, 3, 4, 5, 6, 7, 8, 9}
_CODECS = {0, 1, 2, 3, 4, 5, 6, 7}
_CONVERTED = {3, 11, 12, 13, 14, 15, 16, 17, 18}  # LIST, UINT_8..64, INT_8..64


def _key_value(key: bytes, value: bytes) -> bytes:
    """A key-value entry of the footer's metadata in Thrift's compact protocol, without its
    stop byte: field 1 (the key) and field 2 (the value), both binary."""
    return b"\x18" + _varint(len(key)) + key + b"\x18" + _varint(len(value)) + value


def replace_key_value(data: bytes, key: bytes, old: bytes, new: bytes) -> bytes:
    """A Parquet file's bytes with the value of one key-value entry of its footer's metadata
    replaced: the bytes before the footer kept, the footer's other bytes kept, its length
    written again. Serializing the footer anew with the new value gives the same bytes, since
    a compact-protocol string is its length and its bytes and nothing else counts them."""
    size = len(data)
    if size < 12 or data[-4:] != b"PAR1":
        raise CitymapError("not a Parquet file")
    length = int.from_bytes(data[-8:-4], "little")
    start = size - 8 - length
    if length < 2 or start < 4:
        raise CitymapError("the footer length is out of range")
    footer = data[start : size - 8]
    entry = _key_value(key, old)
    at = footer.find(entry)
    if at < 0 or footer.find(entry, at + 1) >= 0:
        raise CitymapError(f"the footer does not hold the entry {key.decode()!r} once")
    rebuilt = footer[:at] + _key_value(key, new) + footer[at + len(entry) :]
    return data[:start] + rebuilt + len(rebuilt).to_bytes(4, "little") + b"PAR1"


@dataclass
class Value:
    """A Thrift value with its compact-protocol type."""

    type: int
    value: Any


# ------------------------------------------------------------------------------- reading


class _Reader:
    def __init__(self, data: bytes, position: int, end: int) -> None:
        self.data = data
        self.position = position
        self.end = end

    def _byte(self) -> int:
        if self.position >= self.end:
            raise CityFileError("footer ends inside a value")
        value = self.data[self.position]
        self.position += 1
        return value

    def varint(self) -> int:
        result = 0
        for shift in range(0, 70, 7):
            byte = self._byte()
            result |= (byte & 0x7F) << shift
            if byte < 0x80:
                return result
        raise CityFileError("footer holds a varint that is too long")

    def zigzag(self) -> int:
        value = self.varint()
        return (value >> 1) ^ -(value & 1)

    def value(self, type_id: int, depth: int) -> Value:
        if depth > _MAX_DEPTH:
            raise CityFileError("footer nests too deep")
        if type_id in (_TRUE, _FALSE):
            return Value(_TRUE, type_id == _TRUE)
        if type_id == _BYTE:
            return Value(_BYTE, struct.unpack("b", bytes([self._byte()]))[0])
        if type_id in _INTEGERS:
            return Value(type_id, self.zigzag())
        if type_id == _DOUBLE:
            if self.end - self.position < 8:
                raise CityFileError("footer ends inside a value")
            self.position += 8
            return Value(_DOUBLE, None)
        if type_id == _BINARY:
            length = self.varint()
            if length > self.end - self.position:
                raise CityFileError("footer holds a string longer than the footer")
            raw = self.data[self.position : self.position + length]
            self.position += length
            return Value(_BINARY, raw)
        if type_id in (_LIST, _SET):
            head = self._byte()
            size = head >> 4
            element = head & 0x0F
            if size == 15:
                size = self.varint()
            if size > _MAX_LIST or size > self.end - self.position:
                raise CityFileError("footer holds a list longer than the footer")
            if element in (_TRUE, _FALSE):
                return Value(_LIST, [Value(_TRUE, self._byte() == 1) for _ in range(size)])
            return Value(_LIST, [self.value(element, depth + 1) for _ in range(size)])
        if type_id == _MAP:
            size = self.varint()
            if size > _MAX_LIST or size > self.end - self.position:
                raise CityFileError("footer holds a map longer than the footer")
            if size:
                kinds = self._byte()
                for _ in range(size):
                    self.value(kinds >> 4, depth + 1)
                    self.value(kinds & 0x0F, depth + 1)
            return Value(_MAP, None)
        if type_id == _STRUCT:
            return Value(_STRUCT, self.struct(depth + 1))
        raise CityFileError(f"footer holds an unknown Thrift type {type_id}")

    def struct(self, depth: int = 0) -> dict[int, Value]:
        fields: dict[int, Value] = {}
        last = 0
        while True:
            head = self._byte()
            if head == 0:
                return fields
            type_id = head & 0x0F
            delta = head >> 4
            field_id = last + delta if delta else self.zigzag()
            last = field_id
            fields[field_id] = self.value(type_id, depth)


# ------------------------------------------------------------------------------- writing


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


def _write_struct(fields: list[tuple[int, Value]]) -> bytes:
    out = bytearray()
    last = 0
    for field_id, item in sorted(fields, key=lambda f: f[0]):
        type_id = item.type
        if type_id == _TRUE and item.value is False:
            type_id = _FALSE
        delta = field_id - last
        if 0 < delta <= 15:
            out.append((delta << 4) | type_id)
        else:
            out.append(type_id)
            out += _varint(_zigzag(field_id))
        last = field_id
        out += _write_value(item)
    return bytes(out) + b"\x00"


def _write_value(item: Value) -> bytes:
    if item.type in (_TRUE, _FALSE):
        return b""
    if item.type == _BYTE:
        return struct.pack("b", item.value)
    if item.type in _INTEGERS:
        return _varint(_zigzag(item.value))
    if item.type == _BINARY:
        return _varint(len(item.value)) + item.value
    if item.type == _STRUCT:
        return _write_struct(list(item.value.items()))
    if item.type == _LIST:
        elements: list[Value] = item.value
        element_type = elements[0].type if elements else _STRUCT
        head = (
            bytes([(len(elements) << 4) | element_type])
            if len(elements) < 15
            else bytes([0xF0 | element_type]) + _varint(len(elements))
        )
        return head + b"".join(_write_value(e) for e in elements)
    raise CityFileError(f"cannot rebuild a footer value of type {item.type}")


# --------------------------------------------------------------------------- the checks


def _int(fields: dict[int, Value], field_id: int, where: str, minimum: int = 0) -> int:
    item = fields.get(field_id)
    if item is None or item.type not in _INTEGERS or item.value < minimum:
        raise CityFileError(f"{where}: field {field_id} missing or out of range")
    return item.value


def _list(fields: dict[int, Value], field_id: int, where: str) -> list[Value]:
    item = fields.get(field_id)
    if item is None or item.type != _LIST:
        raise CityFileError(f"{where}: field {field_id} is not a list")
    return item.value


def _keep(fields: dict[int, Value], *ids: int) -> dict[int, Value]:
    return {i: fields[i] for i in ids if i in fields}


@dataclass(frozen=True)
class Leaf:
    path: str
    physical: int


def _schema(elements: list[Value]) -> tuple[list[Value], list[Leaf]]:
    """Check the schema elements and return them rebuilt, with the leaf columns."""
    rebuilt: list[Value] = []
    leaves: list[Leaf] = []
    if not elements or elements[0].type != _STRUCT:
        raise CityFileError("footer holds no schema")
    position = 0

    def element(prefix: list[str], depth: int) -> None:
        nonlocal position
        if position >= len(elements) or elements[position].type != _STRUCT:
            raise CityFileError("schema is cut short")
        fields: dict[int, Value] = elements[position].value
        position += 1
        where = f"schema element {position - 1}"
        name = fields.get(4)
        if name is None or name.type != _BINARY:
            raise CityFileError(f"{where}: no name")
        try:
            text = name.value.decode("utf-8")
        except UnicodeDecodeError as error:
            raise CityFileError(f"{where}: name is not UTF-8") from error
        children = fields.get(5)
        kept = _keep(fields, 1, 3, 4, 5, 6)
        if 3 in kept and (kept[3].type not in _INTEGERS or kept[3].value not in (0, 1, 2)):
            raise CityFileError(f"{where}: unknown repetition")
        if 6 in kept and (kept[6].type not in _INTEGERS or kept[6].value not in _CONVERTED):
            raise CityFileError(f"{where}: unknown converted type")
        rebuilt.append(Value(_STRUCT, kept))
        if children is not None:
            if children.type not in _INTEGERS or not 0 < children.value <= len(elements):
                raise CityFileError(f"{where}: bad number of children")
            if depth > 4:
                raise CityFileError("schema nests too deep")
            for _ in range(children.value):
                element([*prefix, text] if depth else [], depth + 1)
        else:
            physical = fields.get(1)
            if physical is None or physical.type not in _INTEGERS or physical.value not in range(8):
                raise CityFileError(f"{where}: leaf without a known type")
            leaves.append(Leaf(".".join([*prefix, text]), physical.value))

    element([], 0)
    if position != len(elements):
        raise CityFileError("schema holds elements outside its tree")
    return rebuilt, leaves


def _chunk(chunk: Value, leaf: Leaf, footer_start: int, where: str, rows: int) -> Value:
    if chunk.type != _STRUCT or 1 in chunk.value:
        raise CityFileError(f"{where}: column chunk in another file or not a structure")
    meta_item = chunk.value.get(3)
    if meta_item is None or meta_item.type != _STRUCT:
        raise CityFileError(f"{where}: column chunk without metadata")
    meta: dict[int, Value] = meta_item.value
    path = _list(meta, 3, where)
    if not all(p.type == _BINARY for p in path):
        raise CityFileError(f"{where}: path is not text")
    if b".".join(p.value for p in path).decode("utf-8", "replace") != leaf.path:
        raise CityFileError(f"{where}: path differs from the schema")
    if _int(meta, 1, where) != leaf.physical:
        raise CityFileError(f"{where}: type differs from the schema")
    encodings = _list(meta, 2, where)
    if not encodings or not all(e.type in _INTEGERS and e.value in _ENCODINGS for e in encodings):
        raise CityFileError(f"{where}: unknown encoding")
    if _int(meta, 4, where) not in _CODECS:
        raise CityFileError(f"{where}: unknown compression")
    values = _int(meta, 5, where)
    if "." not in leaf.path and values != rows:
        raise CityFileError(f"{where}: value count differs from the row count")
    _int(meta, 6, where)
    stored = _int(meta, 7, where)
    data_page = _int(meta, 9, where, minimum=4)
    first = data_page
    if 11 in meta:
        first = min(first, _int(meta, 11, where, minimum=4))
    if first + stored > footer_start:
        raise CityFileError(f"{where}: column chunk runs into the footer")
    rebuilt_meta = Value(_STRUCT, _keep(meta, 1, 2, 3, 4, 5, 6, 7, 9, 11))
    offset = chunk.value.get(2, Value(_I64, first))
    if offset.type not in _INTEGERS:
        offset = Value(_I64, first)
    return Value(_STRUCT, {2: offset, 3: rebuilt_meta})


def rebuild_footer(data: bytes) -> tuple[bytes, list[Leaf]]:
    """Check the footer of `data` and return the file with a rebuilt minimal footer, and
    the leaf columns. Raises CityFileError."""
    size = len(data)
    footer_length = int.from_bytes(data[-8:-4], "little")
    footer_start = size - 8 - footer_length
    if footer_length < 2 or footer_start < 4:
        raise CityFileError("footer length is out of range")
    reader = _Reader(data, footer_start, size - 8)
    metadata = reader.struct()
    if reader.position != size - 8:
        raise CityFileError("footer has bytes after its end")
    schema, leaves = _schema(_list(metadata, 2, "footer"))
    rows = _int(metadata, 3, "footer")
    groups: list[Value] = []
    total = 0
    for index, group in enumerate(_list(metadata, 4, "footer")):
        where = f"row group {index}"
        if group.type != _STRUCT:
            raise CityFileError(f"{where}: not a structure")
        columns = _list(group.value, 1, where)
        if len(columns) != len(leaves):
            raise CityFileError(f"{where}: wrong number of columns")
        group_rows = _int(group.value, 3, where)
        total += group_rows
        chunks = [
            _chunk(c, leaf, footer_start, f"{where}, column {leaf.path}", group_rows)
            for c, leaf in zip(columns, leaves, strict=True)
        ]
        rebuilt = {
            1: Value(_LIST, chunks),
            2: Value(_I64, _int(group.value, 2, where)),
            3: Value(_I64, group_rows),
        }
        groups.append(Value(_STRUCT, rebuilt))
    if total != rows:
        raise CityFileError("row groups do not add up to the file's row count")
    entries: list[Value] = []
    for entry in _list(metadata, 5, "footer") if 5 in metadata else []:
        if entry.type != _STRUCT:
            raise CityFileError("footer metadata entry is not a structure")
        key = entry.value.get(1)
        value = entry.value.get(2)
        if key is None or key.type != _BINARY or (value is not None and value.type != _BINARY):
            raise CityFileError("footer metadata entry is not text")
        entries.append(Value(_STRUCT, _keep(entry.value, 1, 2)))
    footer = _write_struct(
        [
            (1, Value(_I32, 1)),
            (2, Value(_LIST, schema)),
            (3, Value(_I64, rows)),
            (4, Value(_LIST, groups)),
            (5, Value(_LIST, entries)),
        ]
    )
    rebuilt_file = data[:footer_start] + footer + struct.pack("<I", len(footer)) + b"PAR1"
    return rebuilt_file, leaves
