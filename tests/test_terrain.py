"""The terrain file format: writer, reader, dump, golden files and damaged input."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from citybake_cli.main import main
from citymap import CityFileError, CitymapError, read_terrain, terrain_bytes, terrain_dump
from citymap.terrain import (
    block_points,
    decode_block,
    encode_block,
    grid_over,
    is_terrain,
)
from golden_cities import GOLDEN
from golden_terrains import _source, base_header, full_bytes, full_grid, handmade_bytes
from handmade_parquet import Column, assemble

NAMES = ["handmade", "full"]


def header(points: tuple[int, int] = (2, 2), **changes: object) -> dict:
    """A header for a grid of `points` (across, up) from the origin: its extent reaches
    from (0, 0) to the last point."""
    out = {**base_header(), "sources": [_source("fine", 5.0, "bare-earth", None)]}
    out.update(changes)
    cell = float(out["cell_m"])  # pyright: ignore[reportArgumentType]
    if "extent_m" not in changes:
        out["extent_m"] = [0.0, 0.0, (points[0] - 1) * cell, (points[1] - 1) * cell]
    return out


def test_header_read() -> None:
    terrain = read_terrain(GOLDEN / "full.terrain.parquet")
    assert terrain.header["format"] == "cityterrain"
    assert terrain.header["format_version"] == 0


def test_grid_over_a_10_km_box() -> None:
    i0, j0, points_x, points_y = grid_over([-5000.0, -5000.0, 5000.0, 5000.0], 5.0)
    assert (i0, j0) == (-1000, -1000) and points_x == points_y == 2001
    assert (i0 + points_x - 1) * 5.0 == 5000.0
    # an extent between grid lines: the grid reaches on or past its edges
    assert grid_over([-12.0, 3.0, 7.0, 9.0], 5.0) == (-3, 0, 6, 3)


def test_height_read_back() -> None:
    heights = np.array([[8123, 0], [1, 2]])
    data = terrain_bytes(header(), heights, np.ones((2, 2), dtype=int))
    assert read_terrain(data).heights[0, 0] == 8123


def test_last_block_narrower() -> None:
    # i from -1000 to 1000, blocks of 400 points counted from the origin: columns -3 to 2,
    # the first holding 200 points across and the last 201
    assert block_points(2000.0, 5.0) == 400
    heights = np.zeros((3, 2001), dtype=int)
    head = header(block_m=2000.0, extent_m=[-5000.0, 0.0, 5000.0, 10.0])
    terrain = read_terrain(terrain_bytes(head, heights, np.ones((3, 2001), dtype=int)))
    assert terrain.header["first_point"] == [-1000, 0]
    assert terrain.header["block_min"] == [-3, 0] and terrain.header["blocks_x"] == 6
    blocks = [line for line in terrain_dump(terrain).splitlines() if line.startswith("block ")]
    assert blocks[0].startswith("block 0 points 200 3 ")
    assert blocks[-1].startswith("block 5 points 201 3 ")


def test_decoding_a_block() -> None:
    block = decode_block(np.array([100, 2, 5, -1]), 2, 2)
    assert block.tolist() == [[100, 102], [105, 104]]
    assert encode_block(block).tolist() == [100, 2, 5, -1]


def test_differences_round_trip_on_random_grids() -> None:
    rng = np.random.default_rng(18)
    for _ in range(20):
        ny, nx = rng.integers(1, 9, size=2)
        a = rng.integers(-(1 << 29), 1 << 29, size=(ny, nx))
        assert np.array_equal(decode_block(encode_block(a), int(nx), int(ny)), a)


def test_point_over_the_sea() -> None:
    terrain = read_terrain(GOLDEN / "full.terrain.parquet")
    assert terrain.sources[2, 3] == 0 and terrain.heights[2, 3] == 0
    heights = np.array([[5, 0], [0, 0]])
    with pytest.raises(CitymapError, match="without a source"):
        terrain_bytes(header(), heights, np.array([[0, 1], [1, 1]]))


def test_point_counts_add_up() -> None:
    terrain = read_terrain(GOLDEN / "full.terrain.parquet")
    counted = sum(s["points"] for s in terrain.header["sources"])
    without = int((terrain.sources == 0).sum())
    assert counted + without == terrain.points_x * terrain.points_y == 20


def handmade_with(
    sources_of_block_1: list[int], heights_of_block_1: list[int], **changes: object
) -> bytes:
    full = {
        **base_header(),
        "format": "cityterrain",
        "format_version": 0,
        "first_point": [0, 0],
        "points_x": 3,
        "points_y": 3,
        "block_min": [0, 0],
        "blocks_x": 2,
        "sources": [_source("fine", 5.0, "bare-earth", 8)],
        **changes,
    }

    def block(number: int, heights: list[int], sources: list[int]) -> list[Column]:
        return [
            Column("block", [number]),
            Column("heights", [heights]),
            Column("sources", [sources], "int8"),
        ]

    return assemble(
        full,
        [
            (None, 0, block(0, [10, 2, 1, -14], [1, 1, 1, 1])),
            (None, 1, block(1, heights_of_block_1, sources_of_block_1)),
            (None, 2, block(2, [20, 5], [1, 1])),
            (None, 3, block(3, [30], [1])),
        ],
        key=b"cityterrain",
    )


def test_handmade_variant_reads_like_the_golden_file() -> None:
    assert handmade_with([1, 0], [15, -15]) == handmade_bytes()


def test_source_index_out_of_range() -> None:
    with pytest.raises(CityFileError, match=r"row group 1 \(block 1\).*source"):
        read_terrain(handmade_with([1, 2], [15, -15]))


def test_point_without_a_source_with_a_height_is_refused() -> None:
    with pytest.raises(CityFileError, match="without a source"):
        read_terrain(handmade_with([1, 0], [15, -14]))


def test_point_counts_must_match_the_header() -> None:
    with pytest.raises(CityFileError, match="point count"):
        read_terrain(handmade_with([1, 1], [15, -15]))


def test_absurd_grid_size_fails_before_reading() -> None:
    with pytest.raises(CityFileError, match="points_x is out of range"):
        read_terrain(handmade_with([1, 0], [15, -15], points_x=4_000_000_000))


def test_grid_that_does_not_match_the_blocks_is_refused() -> None:
    with pytest.raises(CityFileError, match="miss the extent"):
        read_terrain(handmade_with([1, 0], [15, -15], points_x=5, blocks_x=3))
    with pytest.raises(CityFileError, match="block_min"):
        read_terrain(handmade_with([1, 0], [15, -15], block_min=[1, 0]))
    with pytest.raises(CityFileError, match="system"):
        read_terrain(handmade_with([1, 0], [15, -15], system=None))


def test_oversized_terrain_header_fails() -> None:
    with pytest.raises(CityFileError, match="over the limit"):
        read_terrain(handmade_with([1, 0], [15, -15], padding="x" * (2 << 20)))


def test_damaged_block_found() -> None:
    data = (GOLDEN / "full.terrain.parquet").read_bytes()
    terrain = read_terrain(data)
    for index, group in enumerate(terrain.row_groups):
        for offset in (group["start"], group["start"] + group["length"] // 2):
            damaged = bytearray(data)
            damaged[offset] ^= 0x01
            with pytest.raises(CityFileError, match=rf"row group {index} \(block {index}\)"):
                read_terrain(bytes(damaged))


def test_writer_refuses_a_spacing_that_does_not_divide_the_block() -> None:
    with pytest.raises(CitymapError, match="whole multiple"):
        terrain_bytes(header(block_m=2000.0, cell_m=3.0), np.zeros((2, 2)), np.ones((2, 2)))


def test_a_city_file_is_not_a_terrain_file() -> None:
    assert is_terrain((GOLDEN / "full.terrain.parquet").read_bytes())
    assert not is_terrain((GOLDEN / "full.city.parquet").read_bytes())
    with pytest.raises(CityFileError, match="not a terrain file|no terrain header"):
        read_terrain(GOLDEN / "full.city.parquet")


# ---------------------------------------------------------------------------- golden files


@pytest.mark.parametrize("name", NAMES)
def test_golden_terrain_file_reads_as_written(name: str) -> None:
    expected = (GOLDEN / f"{name}.terrain.dump").read_bytes().decode("utf-8")
    assert terrain_dump(read_terrain(GOLDEN / f"{name}.terrain.parquet")) == expected


def test_handmade_golden_terrain_is_assembled_from_the_spec() -> None:
    assert handmade_bytes() == (GOLDEN / "handmade.terrain.parquet").read_bytes()


def test_writer_bytes_for_the_golden_terrain_do_not_change() -> None:
    assert full_bytes() == (GOLDEN / "full.terrain.parquet").read_bytes()


def test_full_golden_grid_reads_back() -> None:
    _, heights, sources = full_grid()
    terrain = read_terrain(GOLDEN / "full.terrain.parquet")
    assert np.array_equal(terrain.heights, heights)
    assert np.array_equal(terrain.sources, sources)


# ---------------------------------------------------------------------------- damaged input


def read_or_format_error(data: bytes) -> str:
    try:
        read_terrain(data)
    except CityFileError:
        return "error"
    return "ok"


@pytest.mark.parametrize("name", NAMES)
def test_truncated_terrain_file(name: str) -> None:
    data = (GOLDEN / f"{name}.terrain.parquet").read_bytes()
    for cut in range(len(data)):
        assert read_or_format_error(data[:cut]) == "error", cut


@pytest.mark.parametrize("name", NAMES)
def test_random_damage_gives_a_value_or_the_format_error(name: str) -> None:
    rng = np.random.default_rng(1818)
    data = (GOLDEN / f"{name}.terrain.parquet").read_bytes()
    for _ in range(300):
        damaged = bytearray(data)
        for _ in range(int(rng.integers(1, 4))):
            damaged[int(rng.integers(0, len(damaged)))] = int(rng.integers(0, 256))
        read_or_format_error(bytes(damaged))


def test_citybake_dump_writes_the_terrain_dump(capsysbinary: pytest.CaptureFixture[bytes]) -> None:
    assert main(["dump", str(GOLDEN / "full.terrain.parquet")]) == 0
    assert capsysbinary.readouterr().out == (GOLDEN / "full.terrain.dump").read_bytes()


def test_citybake_dump_of_a_damaged_terrain_file_exits_1(
    tmp_path: Path, capsysbinary: pytest.CaptureFixture[bytes]
) -> None:
    data = (GOLDEN / "full.terrain.parquet").read_bytes()
    bad = tmp_path / "bad.terrain.parquet"
    bad.write_bytes(data[:-20])
    assert main(["dump", str(bad)]) == 1
    captured = capsysbinary.readouterr()
    assert captured.out == b""
    assert captured.err.count(b"\n") == 1


def test_citybake_stats_of_a_terrain_file(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["stats", str(GOLDEN / "full.terrain.parquet")]) == 0
    figures = json.loads(capsys.readouterr().out)
    assert figures["points"] == {"x": 5, "y": 4, "total": 20}
    assert figures["points_by_source"] == {"none": 1, "fine": 12, "coarse": 7}
