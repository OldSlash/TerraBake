# Acceptance: 32 parallel chunks

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/32-parallel-chunks` from `lean-bake` at
`f4c5c80` (the merge of change 31), the raw fetches already on the machine, the shipped
`bake.toml` (1 000 m tiles, chunks of 8 × 8, 3 000 m margin). Every time is one run,
measured, without `--trace-memory`, the machine otherwise idle.

## Branch (task 1.1)

`change/32-parallel-chunks` was made from `lean-bake` after change 31's merge; `git log -1`
showed `f4c5c80`. Besides the OpenSpec changes 32 to 34, `git status` listed the bench files
of this change (`experiments/parallel-bench/`, `tests/test_parallel_bench.py`), written
while change 31's checks ran.

## Measurement (tasks 2.1, 2.2)

`experiments/parallel-bench/bench.py` (with `bench_worker.py`, the work of one process, in
a module of its own so that `spawn` can import it) bakes an area's chunks with a pool of 1,
2, 4 and 8 `spawn` processes, the product's `read_chunk`, `bake_chunk` and `city_bytes`
per chunk, the results taken in baking order, the tiles and side files written into
`data/parallel-bench/<area>/<processes>/tiles/`, and compares every run with one process's
(`tools/compare_bakes.py`). `tests/test_parallel_bench.py` runs it on a synthetic 2 × 2 km
area in chunks of one tile: one and two processes give the same tiles, and those of one
process are the product's tiles of the same area (SHA-256 of every tile and side file).

`bench.py tokyo --areas-dir areas` and `bench.py kobe bangkok-100km --areas-dir
data/areas-extra` (88 s and 1 022 s for the commands):

| Area | Processes | Seconds | Sum of chunk seconds | Every file equal to 1 process | Worker peak WS GB | Worker peak private GB | Main process peak WS GB |
|---|---|---|---|---|---|---|---|
| Tokyo | 1 | 38.4 | 37.8 | (itself) | 1.20 | 2.25 | 0.08 |
| Tokyo | 2 | 21.0 | 38.6 | yes | 1.03, 1.13 | 2.06, 2.17 | 0.08 |
| Tokyo | 4 | 12.6 | 40.3 | yes | 0.81 to 1.08 | 1.85 to 2.14 | 0.08 |
| Tokyo | 8 | 12.6 | 40.4 | yes | 0.79 to 1.08 (4 used) | 1.82 to 2.14 | 0.08 |
| Kobe | 1 | 10.7 | 10.2 | (itself) | 0.60 | 1.62 | 0.08 |
| Kobe | 2 | 6.7 | 10.7 | yes | 0.50, 0.53 | 1.52, 1.53 | 0.08 |
| Kobe | 4 | 4.4 | 11.1 | yes | 0.44 to 0.53 | 1.43 to 1.51 | 0.08 |
| Kobe | 8 | 4.4 | 11.0 | yes | 0.42 to 0.52 (4 used) | 1.41 to 1.52 | 0.08 |
| Bangkok 100 km | 1 | 394.7 | 393.8 | (itself) | 1.18 | 2.09 | 0.09 |
| Bangkok 100 km | 2 | 206.6 | 411.0 | yes | 1.10, 1.13 | 2.01, 2.03 | 0.09 |
| Bangkok 100 km | 4 | 116.3 | 461.3 | yes | 1.02 to 1.13 | 1.94 to 2.06 | 0.10 |
| Bangkok 100 km | 8 | 68.2 | 532.8 | yes | 0.87 to 1.08 | 1.83 to 2.03 | 0.10 |

Tokyo and Kobe have four chunks each, so more than four processes do not help them. The
sum of the chunks' own seconds grows with the processes (393.8 to 532.8 s in Bangkok 100 km
at 8): the processes share the machine's memory bandwidth and caches.

## Gate (task 3.1)

The proposal's gate: every set byte-identical, and the 100 × 100 km Bangkok bake at least
1.5 times faster at some number of processes. Every run's files equal those of one process,
and Bangkok 100 km is 1.9 times faster with 2 processes, 3.4 times with 4 and 5.8 times with
8. **The gate is met; the change is applied.**

## Figures as data (task 4.1)

Each layer's `summarise` closure became a top-level function of the layer's module and a
`Figures` (`src/citybake/layers/base.py`): the function and the per-feature data it reads,
given as keywords; calling it gives the figures of a subset as the closure did, from the
same arrays in the same order. The functions are the closures' bodies, unchanged but for
three names read from an object before (`settings.green.forest_source`, and
`finished.spans_lost`, `.plain`, `.errors` and `.z` of the segment layer, now given as
data). `pytest` of the layer, bake and bounded-memory tests passes (361 tests), and the
reports of the real bakes of task 6.1 equal those of the code before this change.

## Workers (tasks 5.1, 5.2)

`citybake bake --workers N` (default 1) as design decision 3 says (`run_bake`, `bake_area`,
`SetBake.workers`; `src/citybake_cli/tile_bake.py`): `work_chunk` reads, bakes and encodes a
chunk (the same function for one process and for a worker), `start_worker` and
`work_in_worker` run it in a `spawn` pool, and `SetBake._account` writes the tiles and keeps
the books in baking order. A worker's error names the chunk (`chunk 3 of 4: ...`); the pool
is stopped and the partial folder removed. The report gives `workers` and `worker_peaks`
under `memory`, each chunk entry its worker's peaks. `tests/test_tile_bake_workers.py`:
a synthetic 4 × 4 km set in 16 chunks baked with one and four workers gives the same tiles,
side files, id files, index and notice, and reports equal but for their run figures; a
building of a dataset the attribution table does not know stops the bake in a worker, the
command exits with 1 naming the dataset and the chunk, and the set baked before is
unchanged. `docs/ARCHITECTURE.md` and `AGENTS.md` describe the flag and the bench command.

## Verification (tasks 6.1 to 6.4)

Every test area and Kobe baked with `--ids` by `citybake bake --workers 1` and then by
`--workers 8` (the best number of the bench; each of these areas has four chunks, so four
workers took part); after each, `tools/compare_bakes.py` compared each area's set with the
set baked by the code before this change (`data/baked-before/31-join-through-disk/<area>`,
baked with `--ids` at `39e73e7`, whose bake is the bake of `f4c5c80`): "equal" for every
area with both numbers of workers (tiles, side files, id files, index, notice, and the
report without its run figures, so the figures made from `Figures` equal those of the
closures before). The two folders are therefore equal to each other.

| Command | `--workers 1` s | `--workers 8` s |
|---|---|---|
| `citybake bake --all --ids` | 130.3 | 47.3 |
| `citybake bake --ids --areas-dir data/areas-extra kobe` | 11.6 | 5.6 |

Per area (reports; `bake --all` runs the areas one after the other in one main process):

| Area | Bake s, 1 worker | 8 workers | Main peak WS GB, 1 worker | 8 workers | Workers' peak WS GB |
|---|---|---|---|---|---|
| Bangkok | 24.9 | 8.3 | 0.72 | 0.29 | 0.59, 0.58, 0.57, 0.58 |
| Boston | 25.1 | 9.9 | 1.03 | 0.29 | 0.84, 0.63, 0.70, 0.87 |
| Kamikōchi | 1.4 | 1.2 | 1.03 | 0.29 | 0.22, 0.22, 0.23, 0.22 |
| Osaka | 37.1 | 12.3 | 1.22 | 0.33 | 0.80, 0.92, 0.93, 0.86 |
| Tokyo | 39.4 | 13.7 | 1.24 | 0.33 | 0.99, 0.82, 0.92, 1.07 |
| Kobe | 10.8 | 4.9 | 0.60 | 0.17 | 0.43, 0.42, 0.45, 0.52 |

With workers, the memory of the bake is the main process's plus each worker's: four
workers of Tokyo held 3.8 GB working set together at their peaks, against 1.24 GB of one
process. The default stays one process.

The five checks (task 6.2), after these bakes, with `data/baked/` as they left it:

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 424 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 775 passed, none skipped, 982.5 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

`openspec validate 32-parallel-chunks --strict --no-interactive` passes (task 6.3).

### Not tested (task 6.4)

- Linux: the `spawn` start method is asked for on every system, but no worker has run on
  Linux.
- Machines with fewer cores, and more than 8 workers.
- Grid mode with workers on a real area (the synthetic grid tests run with one process; the
  worker path takes the grid check of `place_tile` in the main process, as one process does).
- `--trace-memory` with workers (the tracer then runs in each worker; not run).
- `--workers` with `[output] join` (the join stays one process; not run with workers).
- Any machine other than this one; every time is one run.
