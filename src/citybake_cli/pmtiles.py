"""A small reader of PMTiles version 3 archives held in memory, enough for Mapterhorn's
coverage index: the fixed header, gzip-compressed or plain directories of variable-length
integers, leaf directories, and tile ids along the Hilbert curve.

Format: https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
"""

from __future__ import annotations

import gzip
import struct
from dataclasses import dataclass

from citybake_cli.errors import CliError

_HEADER = struct.Struct("<7sB11QBBBBBBiiiiBii")
_COMPRESSION_NONE, _COMPRESSION_GZIP = 1, 2


@dataclass(frozen=True)
class _Entry:
    tile_id: int
    run_length: int
    length: int
    offset: int


def tile_id(z: int, x: int, y: int) -> int:
    """The tile id of (z, x, y): the tiles of all lower zooms, then the position along the
    Hilbert curve of zoom z."""
    acc = ((1 << (2 * z)) - 1) // 3
    d = 0
    s = (1 << z) >> 1
    while s > 0:
        rx = 1 if x & s else 0
        ry = 1 if y & s else 0
        d += s * s * ((3 * rx) ^ ry)
        if ry == 0:
            if rx == 1:
                x = s - 1 - x
                y = s - 1 - y
            x, y = y, x
        s >>= 1
    return acc + d


def _varint(data: bytes, position: int) -> tuple[int, int]:
    value = 0
    shift = 0
    while True:
        if position >= len(data) or shift > 63:
            raise CliError("PMTiles directory ends inside a number")
        byte = data[position]
        position += 1
        value |= (byte & 0x7F) << shift
        if byte < 0x80:
            return value, position
        shift += 7


def _directory(data: bytes) -> list[_Entry]:
    count, p = _varint(data, 0)
    ids, runs, lengths, offsets = [], [], [], []
    last = 0
    for _ in range(count):
        delta, p = _varint(data, p)
        last += delta
        ids.append(last)
    for _ in range(count):
        value, p = _varint(data, p)
        runs.append(value)
    for _ in range(count):
        value, p = _varint(data, p)
        lengths.append(value)
    for i in range(count):
        value, p = _varint(data, p)
        offsets.append(offsets[i - 1] + lengths[i - 1] if value == 0 and i > 0 else value - 1)
    return [_Entry(*e) for e in zip(ids, runs, lengths, offsets, strict=True)]


class PMTiles:
    """A PMTiles archive in memory."""

    def __init__(self, data: bytes) -> None:
        if len(data) < _HEADER.size:
            raise CliError("not a PMTiles archive: too short")
        head = _HEADER.unpack_from(data, 0)
        if head[0] != b"PMTiles" or head[1] != 3:
            raise CliError("not a PMTiles archive of version 3")
        self._data = data
        (
            self._root_offset,
            self._root_length,
            _,
            _,
            self._leaf_offset,
            _,
            self._tile_offset,
            _,
        ) = head[2:10]
        # after the eleven offsets and counts: clustered, internal compression, tile
        # compression, tile type, min zoom, max zoom
        self._internal = head[14]
        self._tiles = head[15]
        if self._internal not in (_COMPRESSION_NONE, _COMPRESSION_GZIP) or self._tiles not in (
            _COMPRESSION_NONE,
            _COMPRESSION_GZIP,
        ):
            raise CliError("PMTiles archive uses a compression this reader does not know")
        self.min_zoom = head[17]
        self.max_zoom = head[18]

    def _bytes(self, offset: int, length: int, compression: int) -> bytes:
        if offset < 0 or length < 0 or offset + length > len(self._data):
            raise CliError("PMTiles archive points outside itself")
        raw = self._data[offset : offset + length]
        try:
            return gzip.decompress(raw) if compression == _COMPRESSION_GZIP else raw
        except (OSError, EOFError) as error:
            raise CliError(f"PMTiles archive holds a damaged part: {error}") from error

    def tile(self, z: int, x: int, y: int) -> bytes | None:
        """The tile's bytes, or None when the archive does not hold it."""
        wanted = tile_id(z, x, y)
        offset, length = self._root_offset, self._root_length
        for _ in range(4):
            entries = _directory(self._bytes(offset, length, self._internal))
            low, high = 0, len(entries) - 1
            found = None
            while low <= high:
                middle = (low + high) // 2
                if entries[middle].tile_id <= wanted:
                    found = entries[middle]
                    low = middle + 1
                else:
                    high = middle - 1
            if found is None:
                return None
            if found.run_length == 0:
                offset, length = self._leaf_offset + found.offset, found.length
                continue
            if wanted < found.tile_id + found.run_length:
                return self._bytes(self._tile_offset + found.offset, found.length, self._tiles)
            return None
        raise CliError("PMTiles archive nests its directories too deep")
