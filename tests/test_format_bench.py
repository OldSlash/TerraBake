"""The measurement prototypes in experiments/format-bench: every candidate reads back
exactly what it was given."""

from __future__ import annotations

import random
from collections.abc import Callable
from pathlib import Path

import duckdb
import numpy as np
import pytest

import candidate_a
import candidate_b
import references
from bench import concatenate, duckdb_check
from layers import Block, LayerArrays
from varint import VarintError, varint_decode, varint_encode, zigzag_decode, zigzag_encode

NAMES = ["height_dm"]


def synthetic_city(seed: int) -> list[Block]:
    """Three blocks of random features: one to three rings each, some holes, some
    coordinates below zero (buildings kept whole across the map edge)."""
    rng = random.Random(seed)
    blocks: list[Block] = []
    for b in range(3):
        part_counts: list[int] = []
        vertex_counts: list[int] = []
        roles: list[int] = []
        xs: list[int] = []
        ys: list[int] = []
        heights: list[int] = []
        for _ in range(rng.randint(0, 40)):
            parts = rng.randint(1, 3)
            part_counts.append(parts)
            heights.append(rng.randint(0, 3000))
            x0, y0 = rng.randint(-500, 40_000), rng.randint(-500, 40_000)
            for p in range(parts):
                n = rng.randint(3, 9)
                vertex_counts.append(n)
                roles.append(0 if p == 0 else rng.randint(0, 1))
                for _ in range(n):
                    xs.append(x0 + rng.randint(-300, 300) * rng.choice([1, 1, 1, 100]))
                    ys.append(y0 + rng.randint(-300, 300))
        arrays = LayerArrays(
            np.concatenate([[0], np.cumsum(part_counts, dtype=np.int64)]).astype(np.int64),
            np.concatenate([[0], np.cumsum(vertex_counts, dtype=np.int64)]).astype(np.int64),
            np.array(xs, dtype=np.int64),
            np.array(ys, dtype=np.int64),
            np.array(roles, dtype=np.uint8),
            {"height_dm": np.array(heights, dtype=np.int64)},
        )
        blocks.append(Block(1, b, 0, b * 20_000, 0, arrays))
    return blocks


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
@pytest.mark.parametrize("variant", candidate_a.VARIANTS, ids=lambda v: v.name)
@pytest.mark.parametrize("level", [3, 19])
def test_candidate_a_reads_back_exactly(
    tmp_path: Path, seed: int, variant: candidate_a.Variant, level: int
) -> None:
    blocks = synthetic_city(seed)
    path = tmp_path / "city.cmap"
    candidate_a.write(path, {"block_units": 20_000}, blocks, variant, level)
    _, back = candidate_a.read(path, NAMES, variant)
    assert len(back) == len(blocks)
    for written, read in zip(blocks, back, strict=True):
        assert read.arrays.equals(written.arrays)


def test_candidate_a_checksum_catches_a_changed_byte(tmp_path: Path) -> None:
    blocks = synthetic_city(1)
    path = tmp_path / "city.cmap"
    variant = candidate_a.VARIANTS[0]
    candidate_a.write(path, {"block_units": 20_000}, blocks, variant, 3)
    data = bytearray(path.read_bytes())
    data[-3] ^= 0xFF
    path.write_bytes(bytes(data))
    with pytest.raises(ValueError, match="checksum"):
        candidate_a.read(path, NAMES, variant)


@pytest.mark.parametrize("seed", [1, 2, 3, 4, 5])
@pytest.mark.parametrize("variant", candidate_b.VARIANTS)
def test_candidate_b_reads_back_exactly_and_opens_in_duckdb(
    tmp_path: Path, seed: int, variant: str
) -> None:
    blocks = synthetic_city(seed)
    expected = concatenate([b.arrays for b in blocks])
    path = tmp_path / "city.parquet"
    candidate_b.write(path, {"block_units": 20_000}, blocks, variant, 19, NAMES)
    _, back = candidate_b.read(path, NAMES)
    assert back.equals(expected)
    assert duckdb_check(path, expected) == {"duckdb_opens": True, "duckdb_same": True}
    groups = (
        duckdb.connect()
        .execute(f"SELECT count(DISTINCT row_group_id) FROM parquet_metadata('{path.as_posix()}')")
        .fetchone()
    )
    assert groups is not None
    assert groups[0] == sum(1 for b in blocks if b.arrays.feature_count)


def test_candidate_b_delta_variant_uses_delta_encoding(tmp_path: Path) -> None:
    import pyarrow.parquet as pq

    path = tmp_path / "city.parquet"
    candidate_b.write(path, {"block_units": 20_000}, synthetic_city(2), "delta", 3, NAMES)
    metadata = pq.ParquetFile(path).metadata
    encodings = {
        metadata.row_group(0).column(i).path_in_schema: metadata.row_group(0).column(i).encodings
        for i in range(metadata.num_columns)
    }
    assert "DELTA_BINARY_PACKED" in encodings["xs.list.element"]
    assert "DELTA_BINARY_PACKED" in encodings["x0"]


def test_flat_reference_is_aligned_and_exact(tmp_path: Path) -> None:
    arrays = concatenate([b.arrays for b in synthetic_city(3)])
    path = tmp_path / "city.flat"
    references.write_flat(path, arrays)
    back, offsets = references.read_flat(path)
    assert all(o % 8 == 0 for o in offsets)
    assert back.equals(arrays)


def test_varints_round_trip_and_refuse_bad_input() -> None:
    rng = np.random.default_rng(5)
    values = rng.integers(-(2**31), 2**31 - 1, 10_000)
    encoded = varint_encode(zigzag_encode(values))
    assert np.array_equal(zigzag_decode(varint_decode(encoded, len(values))), values)
    with pytest.raises(VarintError):
        varint_decode(b"\xff\xff\xff\xff\xff\x01", 1)  # six bytes
    with pytest.raises(VarintError):
        varint_decode(encoded[:-1], len(values))  # cut short


@pytest.mark.realdata
def test_input_step_accounts_for_every_feature(raw_area: Callable[[str], Path]) -> None:
    from inputs import load_layers

    raw_area("kamikochi")
    repo = Path(__file__).resolve().parents[1]
    for layer in load_layers(repo, "kamikochi", 0.1):
        summary = layer.summary()
        assert summary["features_out"] + sum(summary["dropped"].values()) == summary["features_in"]
