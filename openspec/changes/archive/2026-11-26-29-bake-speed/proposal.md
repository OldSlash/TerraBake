# Proposal: 29 bake speed

## Why

The tile bake (change 26) runs Python's allocation tracer, `tracemalloc`, for the whole
bake and the join runs it for the whole join, to report memory peaks. The tracer hooks
every allocation Python makes, and the bake is Python-heavy. Measured on 2026-11-26 on the
owner's machine (Windows 11, Python 3.14, code at `161615b`), Tokyo's 1 000 m point set
with every layer and the shipped `bake.toml`: 134.5 s with the tracer as today, 39.0 s
with it replaced by functions that do nothing, and all 100 tiles byte-identical. The bake
of every area went from about 6 to about 20 minutes over the tile changes (the owner's
observation; the factor of 3.4 is measured on Tokyo only). The tracer also sees Python's
own allocations only: NumPy, Shapely and Arrow memory outside Python's allocator is not
in its figure, so the report does not show what the process really holds (the same Tokyo
run without the tracer peaked at 1.29 GB working set, 2.1 GB private bytes, read from the
system).

A profile of Kobe's bake (a local area, `cProfile`, 61.5 s under the profiler, same
machine and code) names two more costs that do not depend on the data's size per call but
on the number of calls:

- The two height searches over the road graph (the reach of every height and the bounds
  of every node, heap loops in pure Python) take about 4.3 s. They read and write NumPy
  arrays one element at a time inside the loop, and every such access is a Python call
  into NumPy.
- The JSON copies of the nested Overture columns (flag rules, level rules, width rules,
  connectors, access restrictions) are parsed one row at a time: 118 000 calls of
  `json.loads` in Kobe's bake, about 1 to 2 s under the profiler.

Problems this change solves:

- The bake and the join are slowed by a measuring tool that is needed only while
  measuring.
- The report's memory figure is not the memory the process holds.
- The height searches and the JSON parsing spend their time in per-element calls (as the
  profile with the tracer on showed; measured without it, they do not: design, decisions
  3 and 4).

## What Changes

- `tracemalloc` is off by default in `citybake bake` and `citybake join`. A new flag
  `--trace-memory` on both commands turns it on and the report then gives its peaks as
  today. A bake with `[output] join` passes the flag on to its join.
- The report gives, always, the process's peak memory as the operating system counts it
  (Windows: peak working set and peak private bytes; Linux: peak resident set size), and
  for a tile set per chunk the process's resident memory after the chunk and its peak so
  far. Arrow's allocator peak stays as today. The Python standard library is enough on
  both systems; no package is added.
- The two height searches on plain Python lists, and each JSON column of a chunk's
  segments parsed with one call, are built, timed without the tracer, and not kept: the
  searches ran slower on lists, the joined parse saved no measurable time, and both raised
  the chunk's peak memory (design, decisions 3 and 4; the numbers in `acceptance.md`). The
  code of both stays as it was.
- Every file the bake and the join write keeps its bytes: tiles, side files, id files,
  indexes, notices and joined files are byte-identical to those of the code at the start
  of the change. Only the run figures of the reports change (times and memory).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bake-report`: "Run figures" names the process's memory as the operating system counts
  it and Arrow's peak, and Python's allocation peaks only when traced; a new requirement
  says when Python's allocations are traced.

## Impact

- Code: `src/citybake_cli/tile_bake.py`, `src/citybake_cli/join.py`,
  `src/citybake_cli/commands.py`, `src/citybake_cli/bake.py`, a new small module in
  `src/citybake_cli/` for the process's memory. `src/citybake/heights.py`,
  `src/citybake/spans.py` and `src/citybake/layers/segments.py` were changed for the
  measurement of decisions 3 and 4 and restored.
- Tests that read `tracemalloc_peak` from a report (`tests/test_tile_bake.py`,
  `tests/test_bake.py`, `tests/test_join.py`, `tests/test_compare_bakes.py`).
- `tools/compare_bakes.py` already leaves every `memory` object out of the comparison of
  reports; no change there.
- Docs: `docs/ARCHITECTURE.md`, `AGENTS.md` (the flag in the commands).
- No dependency, no file format, no setting in `bake.toml` changes.

## Out of scope

- The memory the bake keeps between chunks and the join's memory (changes 30 and 31).
- Running chunks in parallel, the per-line height profile loop, the raw reading and the
  chunk size (the optional changes 32 to 34).
- The size warning's estimates: they keep the figures they were calibrated from (Python's
  and Arrow's peaks of Osaka's bake), which the warning names.
- The fetch, the terrain commands, the viewer.
