"""The two references: the raw extract of the same features (its size only), and the same
arrays as flat uncompressed buffers, each starting on an 8-byte boundary."""

from __future__ import annotations

import struct
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq

from layers import LayerArrays

ALIGN = 8
MAGIC = b"FLAT"


def raw_extract_size(table: pa.Table, path: Path) -> int:
    """Bytes of the kept features' rows as fetched, written as Parquet with zstd at
    pyarrow's default level."""
    pq.write_table(table, path, compression="zstd")
    return path.stat().st_size


def _arrays(a: LayerArrays) -> list[tuple[str, np.ndarray]]:
    items = [
        ("part_offsets", a.part_offsets.astype("<i8")),
        ("vertex_offsets", a.vertex_offsets.astype("<i8")),
        ("x", a.x.astype("<i4")),
        ("y", a.y.astype("<i4")),
        ("roles", a.roles.astype("u1")),
    ]
    items += [(name, a.attributes[name].astype("<i4")) for name in sorted(a.attributes)]
    return items


def write_flat(path: Path, a: LayerArrays) -> None:
    """A table of (name, dtype, offset, count) entries, then each array at an offset that is
    a multiple of eight."""
    items = _arrays(a)
    table_size = 4 + len(items) * 32
    offset = (table_size + ALIGN - 1) // ALIGN * ALIGN
    entries = []
    for name, values in items:
        entries.append((name, values, offset))
        offset = (offset + values.nbytes + ALIGN - 1) // ALIGN * ALIGN
    with open(path, "wb") as handle:
        handle.write(struct.pack("<I", len(items)))
        for name, values, at in entries:
            handle.write(
                struct.pack("<16s4sQI", name.encode(), values.dtype.str.encode(), at, len(values))
            )
        for _name, values, at in entries:
            handle.write(b"\0" * (at - handle.tell()))
            handle.write(values.tobytes())


def read_flat(path: Path) -> tuple[LayerArrays, list[int]]:
    """The arrays as views into the file's bytes, no copy; also each array's offset."""
    data = path.read_bytes()
    (count,) = struct.unpack_from("<I", data, 0)
    arrays: dict[str, np.ndarray] = {}
    offsets: list[int] = []
    for i in range(count):
        name, dtype, at, length = struct.unpack_from("<16s4sQI", data, 4 + i * 32)
        arrays[name.rstrip(b"\0").decode()] = np.frombuffer(
            data, dtype=dtype.rstrip(b"\0").decode(), count=length, offset=at
        )
        offsets.append(at)
    core = {"part_offsets", "vertex_offsets", "x", "y", "roles"}
    return (
        LayerArrays(
            arrays["part_offsets"],
            arrays["vertex_offsets"],
            arrays["x"],
            arrays["y"],
            arrays["roles"],
            {k: v for k, v in arrays.items() if k not in core},
        ),
        offsets,
    )
