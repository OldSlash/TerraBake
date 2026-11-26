# Proposal: 32 parallel chunks (optional, measured first)

## Why

The chunks of a tile bake are independent: each reads its own raw rows (the network over
its tiles widened by the margin) and writes its own tiles, and "Tiles do not depend on the
chunks or the raw order" already requires that a tile's bytes do not depend on the order
in which chunks are baked. Today they are baked one after the other in one process, so a
bake uses one core of the owner's 24 (Intel Core Ultra 9 275HX). Baking several chunks at
once in separate processes could shorten a bake by about the number of processes, at the
cost of that many chunk peaks of memory (estimate; nothing measured yet).

**This change is optional and starts with a measurement.** It is applied only when the
measurement shows the gain stated below with every file byte-identical; otherwise the
measurement is recorded, nothing else lands, and the work goes on with the next change.

Problems this change solves:

- A bake of many chunks uses one core.

## What Changes

1. **Measurement.** A script in `experiments/parallel-bench/` bakes Tokyo, Kobe and the
   100 × 100 km Bangkok area into a scratch folder under `data/parallel-bench/` with 1, 2,
   4 and 8 worker processes, compares every file with the one-process set, and records
   the time and the memory of the main process and of every worker.
2. **Gate.** Applied when every set is byte-identical to the one-process set and the bake
   of the 100 × 100 km Bangkok area is at least 1.5 times faster at some number of
   workers. The owner may set another threshold before the measurement.
3. **If applied:** `citybake bake --workers N` (default 1, so that a bake stays one light
   process unless asked) bakes up to N chunks at once in separate processes; the main
   process takes their results in baking order, so the report, the index and the notice
   are those of a one-process bake.
4. **If not applied:** the measurement and its numbers stay in the change's
   `acceptance.md` and in `experiments/parallel-bench/`; the delta spec is removed, the
   change gets `skip_specs: true` and is archived as a measurement.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: "Chunks" allows baking chunks in up to N processes at once (if applied).

## Impact

- Code (if applied): `src/citybake_cli/tile_bake.py` (a pool of processes and the results
  taken in order), `src/citybake/pipeline.py` and the layer modules (what a chunk returns
  for the report must cross a process boundary: today it holds a function, `summarise`,
  which cannot), `src/citybake_cli/commands.py` (the flag).
- Measurement: `experiments/parallel-bench/bench.py`, its output in `data/parallel-bench/`.
- Docs: `docs/ARCHITECTURE.md`, `AGENTS.md` (the flag and the bench command).
- Builds on changes 29 and 30; no dependency is added (the standard library's
  `multiprocessing`).

## Out of scope

- Threads inside one chunk; Rust.
- More than one area at once.
- A default other than one worker.
- The join, which change 31 makes sequential by design.
