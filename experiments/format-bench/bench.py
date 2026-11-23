"""Measure the candidate forms of the city file on the fetched data of the test areas.

    python experiments/format-bench/bench.py --all             # every area, the whole grid
    python experiments/format-bench/bench.py tokyo --quick     # one cell, as a check

Results go to docs/reports/M1-format-results.json (merged per area, so areas can be run
one at a time); candidate files are written under data/bench/ and removed after each cell.
Not part of the product.
"""

from __future__ import annotations

import argparse
import cProfile
import json
import platform
import pstats
import shutil
import sys
import time
import tracemalloc
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import duckdb
import numpy as np
import pyarrow as pa

import candidate_a
import candidate_b
import references
from inputs import LayerInput, load_layers
from layers import Block, LayerArrays

REPO = Path(__file__).resolve().parents[2]
RESULTS = REPO / "docs" / "reports" / "M1-format-results.json"
WORK = REPO / "data" / "bench"
UNITS = (0.1, 0.2, 0.25)
BLOCKS_M = (512, 1000, 2000, 0)  # 0: one block for the whole map
LEVELS = (3, 19)
REPEATS = 5
AREAS = ("bangkok", "tokyo", "osaka", "kamikochi", "boston")
LAYER_CODES = {"buildings": 1, "roads_rail": 2}


def best_of(function: Callable[[], Any], repeats: int) -> tuple[float, list[float]]:
    times: list[float] = []
    for _ in range(repeats):
        t0 = time.perf_counter()
        function()
        times.append(time.perf_counter() - t0)
    return min(times), times


def memory_peak(function: Callable[[], Any]) -> dict[str, int]:
    """Peak of tracemalloc (NumPy reports its buffers to it) and peak of Arrow's
    allocations, measured on a proxy pool with its own statistics set as the default
    pool for the call. Neither is the process's resident size."""
    previous = pa.default_memory_pool()
    pool = pa.proxy_memory_pool(previous)
    pa.set_memory_pool(pool)
    tracemalloc.start()
    try:
        function()
        _, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
        pa.set_memory_pool(previous)
    return {"tracemalloc_peak": int(peak), "arrow_pool_peak": int(pool.max_memory() or 0)}


def python_share(function: Callable[[], Any]) -> float:
    """Own time of Python-level functions over all own time, from cProfile.

    NumPy operators written in a Python function (`a + b`) run in C but count as that
    function's own time, so this is an upper bound of the time spent in Python itself.
    """
    profile = cProfile.Profile()
    profile.enable()
    function()
    profile.disable()
    stats: dict[Any, Any] = pstats.Stats(profile).stats  # type: ignore[attr-defined]
    total = python = 0.0
    for (filename, _line, _name), (_cc, _nc, tottime, _ct, _callers) in stats.items():
        total += tottime
        if filename.endswith(".py"):
            python += tottime
    return round(python / total, 4) if total else 0.0


def split_blocks(layer: LayerInput, block_m: int, unit: float) -> tuple[list[Block], int]:
    block_units = 0 if block_m == 0 else round(block_m / unit)
    ordered, bx, by = layer.ordered(block_units)
    if ordered.feature_count == 0:
        return [], block_units
    change = np.flatnonzero((np.diff(bx) != 0) | (np.diff(by) != 0)) + 1
    starts = np.concatenate([[0], change])
    ends = np.concatenate([change, [ordered.feature_count]])
    blocks = [
        Block(
            LAYER_CODES[layer.name],
            int(bx[s]),
            int(by[s]),
            int(bx[s]) * block_units,
            int(by[s]) * block_units,
            layer.arrays_of(ordered, int(s), int(e)),
        )
        for s, e in zip(starts, ends, strict=True)
    ]
    return blocks, block_units


def concatenate(parts: list[LayerArrays]) -> LayerArrays:
    """Blocks in file order as one set of arrays."""
    if not parts:
        empty = np.zeros(0, dtype=np.int64)
        return LayerArrays(
            np.zeros(1, np.int64), np.zeros(1, np.int64), empty, empty, empty.astype(np.uint8), {}
        )
    part_offsets = [np.zeros(1, np.int64)]
    vertex_offsets = [np.zeros(1, np.int64)]
    parts_done = vertices_done = 0
    for p in parts:
        part_offsets.append(p.part_offsets[1:] + parts_done)
        vertex_offsets.append(p.vertex_offsets[1:] + vertices_done)
        parts_done += int(p.part_offsets[-1])
        vertices_done += int(p.vertex_offsets[-1])
    return LayerArrays(
        np.concatenate(part_offsets),
        np.concatenate(vertex_offsets),
        np.concatenate([p.x for p in parts]).astype(np.int64),
        np.concatenate([p.y for p in parts]).astype(np.int64),
        np.concatenate([p.roles for p in parts]).astype(np.uint8),
        {
            k: np.concatenate([p.attributes[k] for p in parts]).astype(np.int64)
            for k in parts[0].attributes
        },
    )


def header_for(
    area: str, layer: LayerInput, unit: float, block_m: int, block_units: int
) -> dict[str, Any]:
    return {
        "area": area,
        "layer": layer.name,
        "unit_m": unit,
        "block_m": block_m,
        "block_units": block_units,
        "release": layer.release,
        "m_per_degree": [layer.projection.m_x, layer.projection.m_y],
        "origin": [layer.projection.west, layer.projection.south],
    }


def measure_cell(
    area: str, layer: LayerInput, unit: float, block_m: int, level: int, repeats: int
) -> list[dict[str, Any]]:
    blocks, block_units = split_blocks(layer, block_m, unit)
    expected = concatenate([b.arrays for b in blocks])
    header = header_for(area, layer, unit, block_m, block_units)
    names = sorted(layer.attributes)
    rows: list[dict[str, Any]] = []
    WORK.mkdir(parents=True, exist_ok=True)

    def record(
        candidate: str,
        variant: str,
        path: Path,
        write: Callable[[], None],
        read: Callable[[], LayerArrays],
        extra: dict[str, Any],
    ) -> None:
        write_s, write_all = best_of(write, repeats)
        read_s, read_all = best_of(read, repeats)
        exact = read().equals(expected)
        size = path.stat().st_size
        rows.append(
            {
                "area": area,
                "layer": layer.name,
                "unit_m": unit,
                "block_m": block_m,
                "level": level,
                "candidate": candidate,
                "variant": variant,
                "bytes": size,
                "blocks": len(blocks),
                "features": expected.feature_count,
                "vertices": len(expected.x),
                "write_s": round(write_s, 5),
                "read_s": round(read_s, 5),
                "write_all_s": [round(t, 5) for t in write_all],
                "read_all_s": [round(t, 5) for t in read_all],
                "memory_write": memory_peak(write),
                "memory_read": memory_peak(read),
                "python_share_write": python_share(write),
                "python_share_read": python_share(read),
                "exact": bool(exact),
                **extra,
            }
        )
        path.unlink()

    for variant in candidate_a.VARIANTS:
        path = WORK / f"{area}-{layer.name}-a.cmap"
        record(
            "A",
            variant.name,
            path,
            lambda v=variant, p=path: candidate_a.write(p, header, blocks, v, level),
            lambda v=variant, p=path: concatenate(
                [b.arrays for b in candidate_a.read(p, names, v)[1]]
            ),
            {},
        )
    for variant in candidate_b.VARIANTS:
        path = WORK / f"{area}-{layer.name}-b.parquet"
        write_b = lambda v=variant, p=path: candidate_b.write(p, header, blocks, v, level, names)  # noqa: E731
        write_b()
        extra = duckdb_check(path, expected)
        record(
            "B",
            variant,
            path,
            write_b,
            lambda p=path: candidate_b.read(p, names)[1],
            extra,
        )
    return rows


def duckdb_check(path: Path, expected: LayerArrays) -> dict[str, Any]:
    """Open the Parquet file in DuckDB: row count and every coordinate must match."""
    try:
        con = duckdb.connect()
        p = path.as_posix().replace("'", "''")
        count = con.execute(f"SELECT count(*) FROM read_parquet('{p}')").fetchone()
        coords = con.execute(
            f"SELECT x0 + unnest(xs), y0 + unnest(ys) FROM read_parquet('{p}') WITH ORDINALITY"
        ).fetchnumpy()
        con.close()
        values = list(coords.values())
        same = (
            count is not None
            and count[0] == expected.feature_count
            and np.array_equal(values[0].astype(np.int64), expected.x)
            and np.array_equal(values[1].astype(np.int64), expected.y)
        )
        return {"duckdb_opens": True, "duckdb_same": bool(same)}
    except duckdb.Error as error:
        return {"duckdb_opens": False, "duckdb_same": False, "duckdb_error": str(error)}


def measure_references(area: str, layer: LayerInput, unit: float, repeats: int) -> dict[str, Any]:
    WORK.mkdir(parents=True, exist_ok=True)
    blocks, _ = split_blocks(layer, 0, unit)
    arrays = concatenate([b.arrays for b in blocks])
    flat = WORK / f"{area}-{layer.name}.flat"
    write_s, _ = best_of(lambda: references.write_flat(flat, arrays), repeats)
    read_s, _ = best_of(lambda: references.read_flat(flat), repeats)
    back, offsets = references.read_flat(flat)
    result = {
        "area": area,
        "layer": layer.name,
        "unit_m": unit,
        "flat_bytes": flat.stat().st_size,
        "flat_write_s": round(write_s, 5),
        "flat_read_s": round(read_s, 5),
        "flat_aligned": all(o % references.ALIGN == 0 for o in offsets),
        "flat_exact": bool(back.equals(arrays)),
    }
    flat.unlink()
    return result


def run_area(area: str, quick: bool, repeats: int) -> dict[str, Any]:
    out: dict[str, Any] = {"cells": [], "references": [], "inputs": []}
    units = UNITS[:1] if quick else UNITS
    blocks_m = BLOCKS_M[2:3] if quick else BLOCKS_M
    levels = LEVELS[:1] if quick else LEVELS
    raw_done: set[str] = set()
    for unit in units:
        for layer in load_layers(REPO, area, unit):
            out["inputs"].append(layer.summary())
            if layer.name not in raw_done:
                raw_path = WORK / f"{area}-{layer.name}-raw.parquet"
                WORK.mkdir(parents=True, exist_ok=True)
                out["raw"] = out.get("raw", {})
                out["raw"][layer.name] = references.raw_extract_size(layer.raw_table, raw_path)
                raw_path.unlink()
                raw_done.add(layer.name)
            out["references"].append(measure_references(area, layer, unit, repeats))
            for block_m in blocks_m:
                for level in levels:
                    t0 = time.perf_counter()
                    rows = measure_cell(area, layer, unit, block_m, level, repeats)
                    out["cells"].extend(rows)
                    print(
                        f"{area} {layer.name} unit {unit} block {block_m} level {level}: "
                        f"{len(rows)} files in {time.perf_counter() - t0:.1f} s",
                        flush=True,
                    )
    return out


def machine() -> dict[str, Any]:
    import numpy
    import pyarrow
    import zstandard

    return {
        "platform": platform.platform(),
        "processor": platform.processor(),
        "python": sys.version.split()[0],
        "numpy": numpy.__version__,
        "pyarrow": pyarrow.__version__,
        "zstandard": zstandard.__version__,
        "duckdb": duckdb.__version__,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("areas", nargs="*")
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--quick", action="store_true", help="one cell per layer, one repeat")
    args = parser.parse_args(argv)
    areas = list(AREAS) if args.all else args.areas
    repeats = 1 if args.quick else REPEATS
    results: dict[str, Any] = (
        json.loads(RESULTS.read_text("utf-8")) if RESULTS.exists() and not args.quick else {}
    )
    results.setdefault("areas", {})
    for area in areas:
        t0 = time.perf_counter()
        results["areas"][area] = run_area(area, args.quick, repeats)
        results["areas"][area]["seconds"] = round(time.perf_counter() - t0, 1)
        results["machine"] = machine()
        results["written_at"] = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        results["grid"] = {
            "units_m": UNITS,
            "blocks_m": BLOCKS_M,
            "levels": LEVELS,
            "repeats": repeats,
        }
        target = RESULTS if not args.quick else WORK / "quick-results.json"
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(results, indent=1) + "\n", encoding="utf-8")
    if not args.quick:
        shutil.rmtree(WORK, ignore_errors=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
