"""The parallel bench: an area's chunks baked by 1, 2, 4 and 8 processes at once.

    .venv\\Scripts\\python.exe experiments\\parallel-bench\\bench.py tokyo
    .venv\\Scripts\\python.exe experiments\\parallel-bench\\bench.py kobe bangkok-100km `
        --areas-dir data/areas-extra

For each area and each number of processes a pool of `spawn` processes bakes the area's
chunks, handed out in baking order, each chunk read, baked and its tiles written into
`data/parallel-bench/<area>/<processes>/tiles/` with the product's functions; the main
process takes the results in baking order. No report, index or notice is made: the bench
times the chunks' work and compares the tiles and side files of every run with those of one
process (`tools/compare_bakes.py`). Per run it records the wall time, the main process's
memory and every process's peak (`citybake_cli.process_memory`) in
`data/parallel-bench/<area>/results.json`.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import multiprocessing
import shutil
import sys
import time
from pathlib import Path
from types import ModuleType
from typing import Any

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))  # so that every process imports the worker module

import bench_worker  # noqa: E402

from citybake_cli.process_memory import process_memory  # noqa: E402


def compare_bakes() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "compare_bakes", REPO / "tools" / "compare_bakes.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(job: bench_worker.Job, processes: int) -> dict[str, Any]:
    """One bake of an area's chunks by a pool of processes; the run's figures."""
    shutil.rmtree(job.target, ignore_errors=True)
    job.target.mkdir(parents=True)
    count = len(bench_worker.chunks_of(job)[0])
    started = time.perf_counter()
    context = multiprocessing.get_context("spawn")
    results: list[dict[str, Any]] = []
    with context.Pool(processes, initializer=bench_worker.start, initargs=(job,)) as pool:
        for result in pool.imap(bench_worker.bake_one, range(count)):
            results.append(result)  # in baking order
    seconds = time.perf_counter() - started
    main = process_memory()
    peaks: dict[int, dict[str, int | None]] = {}
    for result in results:
        held = peaks.setdefault(result["pid"], {"peak_resident": 0, "peak_private": 0})
        for name in ("peak_resident", "peak_private"):
            value = result[name]
            if value is not None:
                held[name] = max(held[name] or 0, value)
    return {
        "processes": processes,
        "chunks": count,
        "tiles": sum(r["tiles"] for r in results),
        "seconds": round(seconds, 3),
        "chunk_seconds": round(sum(r["seconds"] for r in results), 3),
        "main_peak_resident": main["peak_resident"],
        "workers": [peaks[pid] for pid in sorted(peaks)],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="the parallel bench of a tile bake")
    parser.add_argument("areas", nargs="+", help="area names, as fetched")
    parser.add_argument("--workers", default="1,2,4,8", help="numbers of processes (1,2,4,8)")
    parser.add_argument("--settings", type=Path, default=REPO / "bake.toml")
    parser.add_argument("--areas-dir", type=Path, default=None)
    parser.add_argument("--data-dir", type=Path, default=REPO / "data")
    args = parser.parse_args(argv)
    counts = [int(n) for n in str(args.workers).split(",") if n.strip()]
    compare = compare_bakes()
    for key in args.areas:
        out = args.data_dir / "parallel-bench" / key
        runs = []
        for processes in counts:
            job = bench_worker.Job(
                key, args.data_dir, args.settings, args.areas_dir, out / str(processes)
            )
            figures = run(job, processes)
            first = out / str(counts[0])
            problems = compare.compare(first, job.target) if processes != counts[0] else []
            figures["equal_to_first"] = not problems
            figures["differences"] = problems[:20]
            runs.append(figures)
            print(
                f"{key} {processes} processes: {figures['seconds']:.1f} s, "
                f"{figures['tiles']} tiles, equal to {counts[0]}: {figures['equal_to_first']}",
                flush=True,
            )
        (out / "results.json").write_text(
            json.dumps({"area": key, "runs": runs}, indent=1) + "\n", encoding="utf-8"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
