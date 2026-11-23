"""Candidate A: a container of our own. A prototype that writes and reads back, no more.

File:  b"CMAP" | u16 version | u32 header length | JSON header | u32 block count |
       block table (per block: u8 layer, i32 block x, i32 block y, u32 features,
       u32 stored size, u32 raw size, u32 CRC-32 of the stored bytes) | blocks back to back
Block: columns, each a u32 length and its bytes:
       part counts per feature (varint), vertex counts per part (varint), part roles (u8),
       x steps, y steps, then the layer's attribute columns.
Steps: zigzag varints, or fixed int16 (when every step fits) or int32, little-endian,
       preceded by one byte giving the width (2 or 4).
       "restart": the first vertex of each feature is a step from the block's south-west
       corner; "chain": from the last vertex of the feature before.
All little-endian. Each block is one zstd frame with its content size.
"""

from __future__ import annotations

import json
import struct
import zlib
from dataclasses import dataclass

import numpy as np
import zstandard

from layers import Block, LayerArrays
from varint import varint_decode, varint_encode, zigzag_decode, zigzag_encode

MAGIC = b"CMAP"
VERSION = 0
ENTRY = struct.Struct("<BiiIIII")


@dataclass(frozen=True)
class Variant:
    steps: str  # "varint" or "fixed"
    origin: str  # "restart" or "chain"

    @property
    def name(self) -> str:
        return f"{self.steps}-{self.origin}"


VARIANTS = tuple(Variant(s, o) for s in ("varint", "fixed") for o in ("restart", "chain"))


def _column(data: bytes) -> bytes:
    return struct.pack("<I", len(data)) + data


def _steps(values: np.ndarray, variant: Variant) -> bytes:
    if variant.steps == "varint":
        return varint_encode(zigzag_encode(values))
    if len(values) == 0 or (values.min() >= -32768 and values.max() <= 32767):
        return b"\x02" + values.astype("<i2").tobytes()
    return b"\x04" + values.astype("<i4").tobytes()


def _unsteps(data: memoryview, count: int, variant: Variant) -> np.ndarray:
    if variant.steps == "varint":
        return zigzag_decode(varint_decode(data, count))
    width = data[0]
    dtype = {2: "<i2", 4: "<i4"}[width]
    values = np.frombuffer(data[1:], dtype=dtype)
    if len(values) != count:
        raise ValueError("step column has the wrong length")
    return values.astype(np.int64)


def _deltas(
    coord: np.ndarray, first_vertex: np.ndarray, origin_value: int, variant: Variant
) -> np.ndarray:
    """Steps along the vertices; at each feature's first vertex the step starts from the
    block corner (restart) or simply continues from the vertex before (chain)."""
    previous = np.concatenate([[origin_value], coord[:-1]])
    if variant.origin == "restart":
        previous = np.where(first_vertex, origin_value, previous)
    return coord - previous


def _undeltas(
    steps: np.ndarray, first_vertex: np.ndarray, origin_value: int, variant: Variant
) -> np.ndarray:
    if variant.origin == "chain":
        return origin_value + np.cumsum(steps)
    # restart: cumulative sums that reset at every feature's first vertex
    total = np.cumsum(steps)
    reset_at = np.flatnonzero(first_vertex)
    base = np.zeros(len(steps), dtype=np.int64)
    if len(reset_at):
        before = np.concatenate([[0], total])[reset_at]  # sum of all steps before the reset
        group = np.cumsum(first_vertex) - 1
        base = before[group]
    return origin_value + total - base


def encode_block(block: Block, variant: Variant) -> bytes:
    a = block.arrays
    first_vertex = np.zeros(len(a.x), dtype=bool)
    first_vertex[a.vertex_offsets[a.part_offsets[:-1]][np.diff(a.part_offsets) > 0]] = True
    parts = [
        _column(varint_encode(np.diff(a.part_offsets))),
        _column(varint_encode(np.diff(a.vertex_offsets))),
        _column(a.roles.astype(np.uint8).tobytes()),
        _column(_steps(_deltas(a.x, first_vertex, block.origin_x, variant), variant)),
        _column(_steps(_deltas(a.y, first_vertex, block.origin_y, variant), variant)),
    ]
    for _, values in sorted(a.attributes.items()):
        parts.append(_column(varint_encode(values)))
    return b"".join(parts)


def decode_block(
    raw: bytes,
    features: int,
    origin_x: int,
    origin_y: int,
    attribute_names: list[str],
    variant: Variant,
) -> LayerArrays:
    view = memoryview(raw)
    position = 0
    columns: list[memoryview] = []
    while position < len(view):
        (length,) = struct.unpack_from("<I", view, position)
        columns.append(view[position + 4 : position + 4 + length])
        position += 4 + length
    part_counts = varint_decode(columns[0], features).astype(np.int64)
    part_offsets = np.concatenate([[0], np.cumsum(part_counts)])
    vertex_counts = varint_decode(columns[1], int(part_offsets[-1])).astype(np.int64)
    vertex_offsets = np.concatenate([[0], np.cumsum(vertex_counts)])
    roles = np.frombuffer(columns[2], dtype=np.uint8).copy()
    vertices = int(vertex_offsets[-1])
    first_vertex = np.zeros(vertices, dtype=bool)
    starts = vertex_offsets[part_offsets[:-1]][part_counts > 0]
    first_vertex[starts] = True
    x = _undeltas(_unsteps(columns[3], vertices, variant), first_vertex, origin_x, variant)
    y = _undeltas(_unsteps(columns[4], vertices, variant), first_vertex, origin_y, variant)
    attributes = {
        name: varint_decode(columns[5 + i], features).astype(np.int64)
        for i, name in enumerate(sorted(attribute_names))
    }
    return LayerArrays(part_offsets, vertex_offsets, x, y, roles, attributes)


def write(path, header: dict, blocks: list[Block], variant: Variant, level: int) -> None:
    compressor = zstandard.ZstdCompressor(level=level, write_content_size=True)
    stored: list[bytes] = []
    table = bytearray()
    for block in blocks:
        raw = encode_block(block, variant)
        packed = compressor.compress(raw)
        stored.append(packed)
        table += ENTRY.pack(
            block.layer,
            block.bx,
            block.by,
            block.arrays.feature_count,
            len(packed),
            len(raw),
            zlib.crc32(packed),
        )
    head = json.dumps(header, sort_keys=True, separators=(",", ":")).encode()
    with open(path, "wb") as handle:
        handle.write(MAGIC + struct.pack("<HI", VERSION, len(head)) + head)
        handle.write(struct.pack("<I", len(blocks)) + bytes(table))
        for packed in stored:
            handle.write(packed)


def read(path, attribute_names: list[str], variant: Variant) -> tuple[dict, list[Block]]:
    data = memoryview(open(path, "rb").read())
    if bytes(data[:4]) != MAGIC:
        raise ValueError("not a city file")
    _version, head_length = struct.unpack_from("<HI", data, 4)
    header = json.loads(bytes(data[10 : 10 + head_length]))
    position = 10 + head_length
    (count,) = struct.unpack_from("<I", data, position)
    position += 4
    entries = [ENTRY.unpack_from(data, position + i * ENTRY.size) for i in range(count)]
    position += count * ENTRY.size
    decompressor = zstandard.ZstdDecompressor()
    edge = header["block_units"]
    blocks: list[Block] = []
    for layer, bx, by, features, stored_size, raw_size, crc in entries:
        packed = data[position : position + stored_size]
        position += stored_size
        if zlib.crc32(packed) != crc:
            raise ValueError(f"block {bx},{by}: checksum mismatch")
        raw = decompressor.decompress(packed)
        if len(raw) != raw_size:
            raise ValueError("raw size mismatch")
        ox, oy = (0, 0) if edge == 0 else (bx * edge, by * edge)
        arrays = decode_block(raw, features, ox, oy, attribute_names, variant)
        blocks.append(Block(layer, bx, by, ox, oy, arrays))
    return header, blocks
