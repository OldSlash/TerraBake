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


def write_golden_files() -> None:
    """Write the golden terrain files (their dumps are written by hand)."""
    GOLDEN.mkdir(parents=True, exist_ok=True)
    (GOLDEN / "handmade.terrain.parquet").write_bytes(handmade_bytes())
    (GOLDEN / "full.terrain.parquet").write_bytes(full_bytes())


if __name__ == "__main__":
    write_golden_files()
