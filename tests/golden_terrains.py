"""The golden terrain files: small synthetic terrain files kept in testdata/golden/ with
their dumps written by hand. No elevation data is in them.

- `handmade`: assembled byte by byte from the spec by `handmade_parquet`, without the
  writer: 3 x 3 points at 5 m in blocks of 2 x 2 points, one source, a negative height,
  one point without a source.
- `full`: written by the writer: 5 x 4 points at 2 m in blocks of 3 x 3 points, so the
  last column and row of blocks are narrower; two sources, a point without a source, a
  zero height that has a source, negative heights, heights above 3 000 m, the area and a
  header field no reader knows, with an empty object and an empty list.
"""

from __future__ import annotations

from typing import Any

import numpy as np

from citymap import terrain_bytes
from golden_cities import GOLDEN
from handmade_parquet import Column, assemble


def _source(key: str, resolution: float, kind: str, points: int | None) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "key": key,
        "name": f"Example elevation {key}",
        "producer": "Example producer",
        "kind": kind,
        "resolution_m": resolution,
        "datum": "Example datum",
        "licence": "Example licence",
        "credit": f"Example credit for {key}",
    }
    if points is not None:
        entry["points"] = points
    return entry


def base_header() -> dict[str, Any]:
    return {
        "system": {
            "projection": "transverse-mercator",
            "ellipsoid": "WGS84",
            "longitude_of_origin": 10.0,
            "latitude_of_origin": 50.0,
            "scale_factor": 1.0,
        },
        "extent_m": [0.0, 0.0, 10.0, 10.0],
        "box": [10.0, 50.0, 10.0001, 50.00008],
        "cell_m": 5.0,
        "height_unit_m": 0.1,
        "block_m": 10.0,
        "attribution": "Example credit for fine",
        "provider": {"name": "example", "version": "1", "fetched": "2099-01-01"},
        "tool": {"name": "citybake", "version": "0.1.0"},
        "settings": {"zstd_level": 19},
    }


def handmade_bytes() -> bytes:
    header = {
        **base_header(),
        "format": "cityterrain",
        "format_version": 0,
        "first_point": [0, 0],
        "points_x": 3,
        "points_y": 3,
        "block_min": [0, 0],
        "blocks_x": 2,
        "sources": [_source("fine", 5.0, "bare-earth", 8)],
    }

    def block(number: int, heights: list[int], sources: list[int]) -> list[Column]:
        return [
            Column("block", [number]),
            Column("heights", [heights]),
            Column("sources", [sources], "int8"),
        ]

    # heights, south row first: [10, 12, 15], [11, -3, 0], [20, 25, 30]; (2, 1) has no source
    groups: list[tuple[int | None, int, list[Column]]] = [
        (None, 0, block(0, [10, 2, 1, -14], [1, 1, 1, 1])),
        (None, 1, block(1, [15, -15], [1, 0])),
        (None, 2, block(2, [20, 5], [1, 1])),
        (None, 3, block(3, [30], [1])),
    ]
    return assemble(header, groups, key=b"cityterrain")


def full_grid() -> tuple[dict[str, Any], np.ndarray, np.ndarray]:
    header = {
        **base_header(),
        # a grid around the origin: points i from -2 to 2 and j from -1 to 2, blocks of 3
        # points counted from the origin, so the first column and row of blocks are narrower
        "extent_m": [-4.0, -2.0, 4.0, 4.0],
        "box": [10.0, 50.0, 10.0001, 50.00005],
        "cell_m": 2.0,
        "block_m": 6.0,
        "area": {"key": "example", "name": "Example area"},
        "attribution": "Example credit for fine; Example credit for coarse",
        "note": {"empty_list": [], "empty_object": {}, "text": "a field no reader knows"},
        "sources": [
            _source("fine", 1.0, "bare-earth", None),
            _source("coarse", 30.0, "surface", None),
        ],
        "settings": {"cell_m": 2.0, "zstd_level": 19},
    }
    heights = np.array(
        [
            [-25, -20, 0, 7, 9],
            [-18, 4, 6, 8, 10],
            [30000, 30010, 30020, 0, 12],
            [1, 2, 3, 4, 5],
        ]
    )
    sources = np.array(
        [
            [1, 1, 1, 2, 2],
            [1, 1, 1, 2, 2],
            [1, 1, 1, 0, 2],
            [1, 1, 1, 2, 2],
        ]
    )
    return header, heights, sources


def full_bytes() -> bytes:
    header, heights, sources = full_grid()
    return terrain_bytes(header, heights, sources, zstd_level=19)


# --------------------------------------------------------------------- terrain tiles
#
# Tiles of 10 m at 5 m: 3 x 3 points each, both borders included, one block numbered 0.
# - `tile_point`: point-mode tile (-2, 3) of an anchor at 10° E, 50° N, written by the writer.
# - `tile_grid`: grid-mode tile (-3, -372000) of strip 18, south of the equator, by the writer.
# - `tile_west`: point-mode tile (0, 0), assembled from the spec without the writer.
# - `tile_east`: point-mode tile (1, 0), by the writer; its west column is `tile_west`'s
#   east column (heights 12, 13, 0, sources 1, 1, 0).

POINT_SYSTEM = {
    "projection": "transverse-mercator",
    "ellipsoid": "WGS84",
    "longitude_of_origin": 10.0,
    "latitude_of_origin": 50.0,
    "scale_factor": 1.0,
}


def tile_header(i: int, j: int, box: list[float], **changes: Any) -> dict[str, Any]:
    header: dict[str, Any] = {
        "system": POINT_SYSTEM,
        "tile": {"mode": "point", "size_m": 10.0, "i": i, "j": j},
        "extent_m": [i * 10.0, j * 10.0, (i + 1) * 10.0, (j + 1) * 10.0],
        "box": box,
        "cell_m": 5.0,
        "height_unit_m": 0.1,
        "block_m": 10.0,
        "attribution": "Example credit for fine",
        "provider": {"name": "example", "version": "1", "fetched": "2099-01-01"},
        "tool": {"name": "citybake", "version": "0.1.0"},
        "settings": {"cell_m": 5.0, "height_unit_m": 0.1, "zstd_level": 19},
        "sources": [_source("fine", 5.0, "bare-earth", None)],
    }
    header.update(changes)
    return header


def tile_point_bytes() -> bytes:
    header = tile_header(
        -2, 3, [9.999721041370254, 50.00026971333775, 9.999860520945234, 50.00035961814383]
    )
    heights = np.array([[-5, 0, 7], [8, 9, 10], [3000, 0, -12]])
    sources = np.array([[1, 0, 1], [1, 1, 1], [1, 1, 1]])
    return terrain_bytes(header, heights, sources, zstd_level=19)


def tile_grid_bytes() -> bytes:
    header = tile_header(
        -3,
        -372000,
        [18.49967675457356, -33.60636585209381, 18.499784503273343, -33.60627569296859],
        system={**POINT_SYSTEM, "longitude_of_origin": 18.5, "latitude_of_origin": 0.0},
        tile={"mode": "grid", "strip": 18, "size_m": 10.0, "i": -3, "j": -372000},
        attribution="Example credit for fine; Example credit for coarse",
        sources=[
            _source("fine", 1.0, "bare-earth", None),
            _source("coarse", 30.0, "surface", None),
        ],
    )
    heights = np.array([[100, 101, 102], [110, 111, 0], [120, 121, 122]])
    sources = np.array([[1, 1, 2], [1, 2, 0], [2, 2, 2]])
    return terrain_bytes(header, heights, sources, zstd_level=19)


WEST_BOX = [10.0, 49.99999999991709, 10.000139478534557, 50.000089904559694]
EAST_BOX = [10.000139478274454, 49.9999999996656, 10.000278957069112, 50.00008990447588]


def tile_west_bytes() -> bytes:
    """Tile (0, 0) assembled from the spec: one block, number 0, 3 x 3 points. Heights, south
    row first: [10, 11, 12], [20, 21, 13], [30, 31, 0]; the point (2, 2) has no source."""
    header = {
        **tile_header(0, 0, WEST_BOX),
        "format": "cityterrain",
        "format_version": 0,
        "first_point": [0, 0],
        "points_x": 3,
        "points_y": 3,
        "block_min": [0, 0],
        "blocks_x": 1,
        "sources": [_source("fine", 5.0, "bare-earth", 8)],
    }
    heights = [10, 11, 12, 20, 21, 13, 30, 31, 0]
    sources = [1, 1, 1, 1, 1, 1, 1, 1, 0]
    # stored: the first point absolute, each row's first from the row before, the rest from
    # their west neighbour
    stored = [10, 1, 1, 10, 1, -8, 10, 1, -31]
    assert len(heights) == len(stored)
    columns = [
        Column("block", [0]),
        Column("heights", [stored]),
        Column("sources", [sources], "int8"),
    ]
    return assemble(header, [(None, 0, columns)], key=b"cityterrain")


def tile_east_bytes() -> bytes:
    header = tile_header(1, 0, EAST_BOX)
    heights = np.array([[12, 40, 41], [13, 42, 43], [0, 44, 45]])
    sources = np.array([[1, 1, 1], [1, 1, 1], [0, 1, 1]])
    return terrain_bytes(header, heights, sources, zstd_level=19)


TILE_FILES = {
    "tile_point": tile_point_bytes,
    "tile_grid": tile_grid_bytes,
    "tile_west": tile_west_bytes,
    "tile_east": tile_east_bytes,
}


def write_golden_files() -> None:
    """Write the golden terrain files (their dumps are written by hand)."""
    GOLDEN.mkdir(parents=True, exist_ok=True)
    (GOLDEN / "handmade.terrain.parquet").write_bytes(handmade_bytes())
    (GOLDEN / "full.terrain.parquet").write_bytes(full_bytes())
    for name, make in TILE_FILES.items():
        (GOLDEN / f"{name}.terrain.parquet").write_bytes(make())


if __name__ == "__main__":
    write_golden_files()
