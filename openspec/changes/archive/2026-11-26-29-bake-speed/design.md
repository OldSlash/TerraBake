# Design: 29 bake speed

## Context

See proposal.md for the measurements. What the code does today (read at `161615b`):

- `SetBake.run` in `src/citybake_cli/tile_bake.py` starts `tracemalloc` before the first
  chunk and stops it after the last; `_chunk` resets its peak at the start of each chunk
  and reads it at the end into the chunk's `memory.tracemalloc_peak`; the report's
  `memory` holds the largest of them and the Arrow pool's peak. `build_joined` in
  `src/citybake_cli/join.py` does the same for the whole join. Arrow's peak comes from a
  proxy pool (`measuring_pool`), which counts in C++ and costs nothing measurable.
- `_active` and `_bound` in `src/citybake/heights.py` are heap searches over the road
  graph. Inside the loop they index NumPy arrays element by element (`left[n]`,
  `offsets[n]`, `other[k]`, `cost[k]`, `pinned[m]`, `active[m]`, `best[m]`) and write
  results back the same way (`left[m] = rest`, `best[n] = key`).
- The fetch stores Overture's nested segment columns as JSON text (`road_flags_json`,
  `rail_flags_json`, `level_rules_json`, `width_rules_json`, `connectors_json`,
  `access_restrictions_json`). `segments.bake` passes each row's text to `rules_of`,
  `connectors_of` and `is_one_way`, each of which calls `json.loads` on it.

## Goals / Non-Goals

**Goals:**

- Every file the bake and the join write keeps its bytes; only reports' run figures change.
- The run figures show the process's real memory.

**Non-Goals:**

- Any change to what the height rules compute or to the order of anything they visit.
- The warning's estimates (their calibration stays as named in the warning).

## Decisions

### 1. Tracing behind a flag, not a setting

`--trace-memory` on `citybake bake` and `citybake join`; `run_bake` and `run_join` take a
`trace_memory` argument and hand it to `SetBake` and `build_joined`, which start and stop
the tracer only when it is set. A bake with `[output] join` passes its own value.

Alternative: a "dev mode" entry in `bake.toml`. Rejected: `bake.toml` is the bake's
settings, which the notice prints and the report and index record (read in
`tile_bake.py`: `settings.as_dict()` goes into the notice, `[tiles]` and `[output]` into
the index); a switch for measuring would show up in files that must not depend on how
the run was measured ("No trace of the run in a tile"). An environment variable was also
possible; a flag is visible in `--help` and in the command the report was made by.

### 2. The process's memory from the operating system

A module `src/citybake_cli/process_memory.py` with one function returning
`{"resident": int | None, "peak_resident": int | None, "peak_private": int | None}`:

- Windows: `GetProcessMemoryInfo` from `psapi` through `ctypes`, with `argtypes` and
  `restype` declared (`HANDLE`, pointer to `PROCESS_MEMORY_COUNTERS`, `DWORD`); without
  the declarations the pseudo-handle of `GetCurrentProcess` overflows the default `int`
  conversion, as a probe on 2026-11-26 showed. `WorkingSetSize`, `PeakWorkingSetSize`,
  `PeakPagefileUsage`.
- Linux: `resource.getrusage(RUSAGE_SELF).ru_maxrss` (kibibytes) for the peak, the second
  field of `/proc/self/statm` times the page size for the resident memory; no private
  peak (null).
- Anything else: nulls.

The system keeps one peak per process and does not reset it, so per chunk the report gives
the resident memory after the chunk and the peak so far; growth between chunks shows as
growth of the resident figure. Report keys: the run's `memory` gets `process_peak_resident`
and `process_peak_private`; each chunk's `memory` gets `resident_after` and
`peak_resident_so_far`; `tracemalloc_peak` and `largest_chunk_tracemalloc_peak` appear only
when traced; `arrow_pool_peak` stays. `tools/compare_bakes.py` leaves out every `memory`
object already.

Alternative: `psutil`. Rejected: a new package needs the owner's word, and the two calls
above are all it would be used for.

### 3. Height searches on lists

Before each loop: `offsets`, `other`, `cost`, `pins.value`, `pins.pinned`, `active` and the
result arrays (`left`, `best`, `source`, `allowance`) are turned into Python lists with
`.tolist()`; the loop reads and writes the lists; after the loop the result lists become
arrays of the same dtype again. `.tolist()` gives Python `float` and `int` objects holding
exactly the array's values; a Python `float` is an IEEE 754 double like `float64`, and
`+`, `-`, `<`, `<=` give the same bits and answers on both, so every pushed key, every
comparison and every heap order stays as today. The heap entries keep their tuple layout,
so ties break the same way. `float(pins.value[n])` already turns values into Python floats
today, so the values pushed are unchanged.

Read to decide: the loop bodies of `_active` and `_bound`; the profile's own-time lines
for them (about 4.3 s in Kobe under `cProfile`). Alternatives: SciPy's graph searches
(not a dependency, and they cannot express the budget and allowance rules) and a compiled
loop (out of scope until the Rust question of the plan).

**Measured, not applied (2026-11-26, the owner's decision).** Built as above and timed
without the tracer, the lists were slower: on the captured inputs of every search of a
segments bake, Tokyo's eight `_bounds` calls took 1.74 to 1.83 s on lists against 1.20 s on
the arrays, Kobe's 0.34 to 0.36 s against 0.25 s; the heights step of Tokyo's segments bake
rose from 12.0 to 12.5 s, and its peak working set from 0.89 to 0.92 GB to 0.94 to 0.96 GB.
The searches visit few nodes per call, so copying whole arrays costs more than the
per-element calls into NumPy it saves; the 4.3 s of the profile came from `cProfile` with
the tracer on, which inflates exactly those calls. A variant copying once per `_bounds`
with dictionaries for the results was no faster than the arrays either. The searches stay
on the arrays.

### 4. JSON once per column and chunk

A helper `parse_json_column(texts) -> list[object | None]`: empty or null texts become
`None`; the others are joined as `"[" + ",".join(...) + "]"` and parsed by one
`json.loads`. If that raises, or the result is not a list of exactly one value per non-empty
text, every text is parsed alone as today, a failing one giving a marker that the callers
treat as "malformed" exactly as they treat a `ValueError` now. `rules_of`, `connectors_of`
and `is_one_way` take the parsed value instead of the text; their logic after `json.loads`
is unchanged.

The joined text cannot make a valid row read differently: `json.loads` on `[a,b]` returns
`[loads(a), loads(b)]` for valid JSON values `a` and `b`, and the length check rejects any
text that is not one complete value (it would split into another count or fail).

Read to decide: the six JSON columns in `segments.bake` and the three parsers; the profile
count of 118 000 calls in Kobe. Alternative: let the fetch store structs instead of JSON.
Rejected here: every area would need a new fetch, and an older release cannot be fetched
again.

**Measured, not applied (2026-11-26, the owner's decision).** Built and timed without the
tracer, the joined parse saved no measurable time in the bake: Tokyo's segments bake took
23.98 and 23.72 s against 24.03 and 23.88 s, Kobe's 6.22 and 6.28 s against 6.28 and
6.25 s. Over Tokyo's whole segment file the parse alone took 0.63 s row by row and 0.42 s
joined, so the saving is at most about 0.2 s of a 38 s bake. The parsed connectors of a
chunk, held at once, raised the peak working set of Tokyo's segments bake from 0.89 to
0.92 GB to 0.96 to 0.98 GB. Building it also showed two points the text above misses: an
empty text is malformed today (`json.loads("")` raises), not null; and the count check does
not reject every malformed text, as several can make up for each other (`[[1]` and
`[2]],[[3]]` join into two values for two texts). The JSON copies stay parsed row by row.

### 5. The check that nothing else changed

Before any code change, `citybake bake --all` and the joins run at the tip of `lean-bake` into
the usual folders; that set is moved to `data/baked-before/29-bake-speed/` as the
reference (it is also the "before" time). After the change the same commands run again
and `tools/compare_bakes.py` compares the two folders.

## Risks / Trade-offs

- [The lists cost memory: a graph of a million nodes becomes several lists of Python
  objects of about 24 to 32 bytes per element, more than the arrays' 8.] → They live only
  during one search; the chunk's peak is recorded before and after, and the bytes are
  compared anyway.
- [The JSON fall-back hides a performance cliff: one malformed text makes the whole column
  of the chunk parse row by row.] → Correct by construction; the report's counts of
  malformed rules stay as today, so such a chunk is visible.
- [Per-chunk peaks are no longer per chunk: the system's peak only grows.] → The resident
  memory after each chunk is given beside it; with `--trace-memory` the per-chunk Python
  peaks are there as before.
- [The speed-up of decisions 3 and 4 is an estimate from a profile taken with the tracer
  on.] → Each is timed on its own in the tasks and the times go into `acceptance.md`.
