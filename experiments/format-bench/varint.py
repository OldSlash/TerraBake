"""Unsigned LEB128 varints (at most five bytes, 32-bit values) and zigzag, on whole arrays."""

from __future__ import annotations

import numpy as np

MAX_VARINT_BYTES = 5


class VarintError(ValueError):
    pass


def zigzag_encode(values: np.ndarray) -> np.ndarray:
    v = np.asarray(values, dtype=np.int64)
    if len(v) and (v.min() < -(2**31) or v.max() > 2**31 - 1):
        raise VarintError("a value does not fit in a signed 32-bit integer")
    return ((v << 1) ^ (v >> 63)).astype(np.uint64)


def zigzag_decode(values: np.ndarray) -> np.ndarray:
    u = np.asarray(values, dtype=np.uint64)
    return ((u >> np.uint64(1)).astype(np.int64)) ^ (-((u & np.uint64(1)).astype(np.int64)))


def varint_encode(values: np.ndarray) -> bytes:
    v = np.asarray(values, dtype=np.uint64)
    if len(v) and int(v.max()) > 2**32 - 1:
        raise VarintError("a value does not fit in an unsigned 32-bit integer")
    lengths = (
        1
        + (v >= 1 << 7).astype(np.int64)
        + (v >= 1 << 14).astype(np.int64)
        + (v >= 1 << 21).astype(np.int64)
        + (v >= 1 << 28).astype(np.int64)
    )
    starts = np.concatenate([[0], np.cumsum(lengths)[:-1]]).astype(np.int64)
    out = np.zeros(int(lengths.sum()), dtype=np.uint8)
    for k in range(MAX_VARINT_BYTES):
        mask = lengths > k
        if not mask.any():
            break
        chunk = ((v[mask] >> np.uint64(7 * k)) & np.uint64(0x7F)).astype(np.uint8)
        more = (lengths[mask] > k + 1).astype(np.uint8) << 7
        out[starts[mask] + k] = chunk | more
    return out.tobytes()


def varint_decode(data: bytes | memoryview, count: int) -> np.ndarray:
    """Exactly `count` varints filling `data`; anything else is a VarintError."""
    b = np.frombuffer(data, dtype=np.uint8)
    ends = np.flatnonzero(b < 0x80)
    if len(ends) != count or (count and ends[-1] != len(b) - 1) or (not count and len(b)):
        raise VarintError(f"expected {count} varints in {len(b)} bytes, found {len(ends)}")
    starts = np.concatenate([[0], ends[:-1] + 1]).astype(np.int64)
    lengths = ends - starts + 1
    if len(lengths) and lengths.max() > MAX_VARINT_BYTES:
        raise VarintError("a varint is longer than five bytes")
    values = np.zeros(count, dtype=np.uint64)
    for k in range(MAX_VARINT_BYTES):
        mask = lengths > k
        if not mask.any():
            break
        values[mask] |= (b[starts[mask] + k].astype(np.uint64) & np.uint64(0x7F)) << np.uint64(
            7 * k
        )
    if len(values) and int(values.max()) > 2**32 - 1:
        raise VarintError("a varint exceeds 32 bits")
    return values
