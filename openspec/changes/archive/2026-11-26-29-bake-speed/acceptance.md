# Acceptance: 29 bake speed

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/29-bake-speed` from `lean-bake` at `161615b`
(the tip of `main`), the raw fetches of release `2026-11-18.0` already on the machine (none
was fetched again), the shipped `bake.toml` (point mode, 1 000 m tiles, chunks of 8 × 8,
3 000 m margin, `[output] join = false`). Every time is one run, measured; the machine was
otherwise idle.

## Branch and reference (tasks 1.1, 1.2)

`lean-bake` was made from `main` at `161615b`, then `change/29-bake-speed` from it; `git log
-1` showed `161615b` and `git status` listed only the six OpenSpec changes 29 to 34, not yet
committed.

The reference was baked at that tip before any code change: `citybake bake --all`, `citybake
join --all`, then Kobe's bake and join (`--areas-dir data/areas-extra kobe`). `data/baked/`
was copied to `data/baked-before/29-bake-speed/` (a copy, so that the terrain files and the
other folders the bake does not write stay in both); `tools/compare_bakes.py` found the copy
equal to `data/baked/`, every area's set and joined file included.

Whole commands, wall clock (Python's start included):

| Command | Seconds |
|---|---|
| `citybake bake --all` (five areas) | 414.5 |
| `citybake join --all` (five areas, city and terrain) | 76.4 |
| `citybake bake --areas-dir data/areas-extra kobe` | 40.5 |
| `citybake join --areas-dir data/areas-extra kobe` (city and terrain) | 11.8 |

Per area, from the reports (`total_seconds` of the set report and of the joined city file's
report; the city join only), and the `heights` and `spans` steps of the set:

| Area | Tiles | Bake s | heights s | spans s | tracemalloc peak MiB | City join s |
|---|---|---|---|---|---|---|
| Bangkok | 100 | 78.7 | 30.0 | 11.7 | 227 | 11.8 |
| Boston | 100 | 83.9 | 34.4 | 13.6 | 380 | 9.4 |
| Kamikōchi | 100 | 3.6 | 0.4 | 0.7 | 48 | 1.8 |
| Osaka | 100 | 115.3 | 45.8 | 16.9 | 415 | 14.8 |
| Tokyo | 100 | 131.1 | 57.1 | 19.5 | 500 | 13.9 |
| Kobe | 100 | 39.8 | 16.3 | 6.1 | 186 | 7.0 |

## Tracing on request (tasks 2.1 to 2.4)

`src/citybake_cli/process_memory.py` reads the process's memory from the system (Windows:
`GetProcessMemoryInfo` with declared argument and result types; Linux: `/proc/self/statm`
and `getrusage`; nulls elsewhere). `tests/test_process_memory.py` checks on this machine that
the resident figure is positive and not above the peak, that the peak does not fall, and
that a system without a reader (forced through the `system` parameter) gives nulls.

`--trace-memory` is listed by `citybake bake --help` and `citybake join --help` and is passed
through `run_bake`, `bake_area`/`SetBake`, `run_join`, `join_area` and `build_joined`; a bake
with `[output] join` passes its own value (`test_joined_in_the_bake_traced`). The set report,
every chunk entry and the join report carry the keys of design decision 2;
`tracemalloc_peak` and `largest_chunk_tracemalloc_peak` appear only when traced
(`test_traced_bake`, `test_join_traced_on_request`, `test_chunks_timed`,
`test_memory_of_the_process`). `test_traced_bake` bakes a synthetic set of four chunks with
and without the flag and finds every tile, side file, the index and the notice equal.

One choice the design leaves open: a chunk's `resident_after` is read after the chunk's own
result has been released, so that it shows what the bake keeps between chunks.

Tokyo's set, the shipped settings, one run each (wall clock of the command; `total_seconds`
of the report; the process's peaks from the report):

| Run | Command s | Report s | Peak working set GB | Peak private GB | tracemalloc peak GB |
|---|---|---|---|---|---|
| without `--trace-memory` | 38.7 | 37.8 | 1.30 | 2.20 | (not traced) |
| with `--trace-memory` | 132.5 | 131.5 | 1.77 | 2.70 | 0.526 |

Both sets equal the reference (`tools/compare_bakes.py`, "equal" each time), so they equal
each other. Resident memory after the four chunks without the tracer: 0.35, 0.41, 0.47 and
0.52 GB (it grows by chunk; that is change 30's subject).

## Height searches on lists (tasks 3.1 to 3.3): measured, not applied

The owner decided on 2026-11-26, from the numbers below, not to keep this rewrite; the
loops are back on the arrays as at `161615b` (task 3.3).

`_active` and `_bound` in `src/citybake/heights.py` run their loops on lists copied with
`tolist()` before each search and turned back into arrays after it, as design decision 3
says. `tests/test_heights.py` and `tests/test_segments.py` pass unchanged (119 tests), and
on the inputs of every height search of Kobe's and Tokyo's segment bakes, captured in a run
and replayed, the list loops give results equal bit for bit to the array loops.

**The rewrite is slower, not faster.** Segments layer only (`bake --layers segments`, no
tracing), two runs each, `total_seconds` and the `heights` step of the report:

| Area | Before s | heights s | After s | heights s |
|---|---|---|---|---|
| Tokyo | 24.03, 23.88 | 12.06, 11.97 | 24.61, 24.43 | 12.59, 12.49 |
| Kobe | 6.28, 6.25 | 3.01, 2.98 | 6.45, 6.46 | 3.17, 3.13 |

The two searches themselves, timed alone on the captured inputs (all eight `_bounds` calls of
a segment bake, two runs each): Kobe 0.254 s on arrays against 0.34 to 0.36 s on lists,
Tokyo 1.20 s against 1.74 to 1.83 s. A variant that copies the arrays once per `_bounds` and
keeps the results in dictionaries gave 0.24 s (Kobe) and 1.31 to 1.38 s (Tokyo): no better
than the arrays either. The searches visit few nodes per call (Kobe: 95 170 nodes, 149 122
and 225 808 adjacency entries), so copying whole arrays costs more than the per-element calls
into NumPy save. The design's estimate of about 4.3 s came from a `cProfile` run with the
tracer on, which inflates exactly these per-call costs; without them the searches take
about a tenth of the heights step. The lists also raised the peak working set of Tokyo's
segments-only bake from 0.89 and 0.92 GB to 0.94 and 0.96 GB.

Tokyo's and Kobe's full sets baked with the list loops equal the reference.

## JSON once per column (tasks 4.1 to 4.3): measured, not applied

The owner decided on 2026-11-26, from the numbers below, not to keep the column parser; the
per-row parsers and their tests are back as at `161615b`, and the parser and its test file
are removed (task 4.3).

`citybake.spans.parse_json_column` parses a column's non-empty texts with one `json.loads`
of the texts joined into an array and falls back to one parse per text when that fails or
gives another count. `rules_of`, `has_flag`, `connectors_of`, `is_one_way` and the segment
layer's `subclass_code` take parsed values. `tests/test_json_column.py` checks a column of
nulls, empty, valid and malformed texts against the per-row parse (values, rules,
connectors, one-way answers, malformed counts), the fall-back for `1],[2`, `1,2`, a blank
text and a string split over two texts, and that a valid column takes one call.

Two departures from the wording of design decision 4, both to keep today's behaviour:

- The design says empty texts become null. Today `json.loads("")` raises, so the rules
  parser counted an empty text as malformed (connectors and one-way gave nothing, as for a
  null). An empty text therefore becomes the malformed marker, not null, and the counts stay
  as they were.
- The design says the count check rejects any text that is not one complete value. That
  holds for one such text, but not for several that make up for each other: for example
  `[[1]` and `[2]],[[3]]` join into two values for two texts, and `"a`, `b"` and `1,2` into
  three for three, each value then wrong. The fall-back is exact for every text that is
  valid JSON and for malformed texts that do not combine in this way. An exact check costs
  about as much as the parse saves (a second joined parse, or a scan of the joined text).
  The fetch writes these columns with DuckDB, whose JSON output is valid; every malformed
  count in the reports of the five areas and Kobe is 0, and the bytes are equal.

Measured with the height loops on arrays, so that only the JSON change differs from the
"before" runs of task 3.2: segments layer only, two runs each:

| Area | Before s | After s | spans s after | Peak working set before GB | after GB |
|---|---|---|---|---|---|
| Tokyo | 24.03, 23.88 | 23.98, 23.72 | 3.90, 3.90 | 0.89, 0.92 | 0.98, 0.96 |
| Kobe | 6.28, 6.25 | 6.22, 6.28 | 1.16, 1.17 | 0.33, 0.33 | 0.34, 0.34 |

The gain is within the run-to-run spread. Over Tokyo's whole segment file (255 000 rows,
six columns, 63 MB of text) the parse alone took 0.63 s row by row and 0.42 s joined (three
runs each), so the change saves at most about 0.2 s of a Tokyo bake. It costs memory: the
parsed connectors of a chunk are held at once (about 0.07 GB more peak in Tokyo's
segments-only bake). Tokyo's and Kobe's full sets baked with the change equal the
reference.

## Verification (tasks 6.1 to 6.3)

### The final code (tracing on request only)

After tasks 3.3 and 4.3 the final code baked every area and Kobe as in task 1.2.
`tools/compare_bakes.py data/baked-before/29-bake-speed data/baked` found every file of the
reference equal: every set, every joined city and terrain file, notices, indexes and the
reports without their run figures. Its only findings were the 311 files of an area
`yerevan` that the owner baked into `data/baked/` between the two runs, with this code; they
are not in the reference and nothing of this change's runs wrote them.

| Command | Reference s | Final s |
|---|---|---|
| `citybake bake --all` | 414.5 | 131.7 |
| `citybake join --all` | 76.4 | 52.6 |
| `citybake bake --areas-dir data/areas-extra kobe` | 40.5 | 11.9 |
| `citybake join --areas-dir data/areas-extra kobe` | 11.8 | 7.6 |

Per area (`total_seconds` of the reports) and the process's memory from the final reports.
`bake --all` and `join --all` run every area in one process, and the system's peak never
falls, so an area's peak there includes the areas before it (Kamikōchi shows Boston's);
Kobe ran alone.

| Area | Bake s before | after | City join s before | after | Peak WS GB | Peak private GB | Resident after chunks GB | Join peak WS GB |
|---|---|---|---|---|---|---|---|---|
| Bangkok | 78.7 | 25.4 | 11.8 | 5.9 | 0.83 | 1.74 | 0.32, 0.39, 0.42, 0.46 | 0.37 |
| Boston | 83.9 | 25.6 | 9.4 | 4.3 | 1.16 | 2.05 | 0.46, 0.58, 0.59, 0.60 | 0.37 |
| Kamikōchi | 3.6 | 1.4 | 1.8 | 1.0 | 1.16 | 2.05 | 0.50, 0.55, 0.58, 0.58 | 0.38 |
| Osaka | 115.3 | 37.2 | 14.8 | 8.2 | 1.33 | 2.24 | 0.63, 0.60, 0.72, 0.76 | 0.52 |
| Tokyo | 131.1 | 40.3 | 13.9 | 7.2 | 1.45 | 2.37 | 0.62, 0.64, 0.74, 0.66 | 0.52 |
| Kobe | 39.8 | 11.1 | 7.0 | 3.0 | 0.66 | 1.63 | 0.29, 0.33, 0.39, 0.40 | 0.20 |

The speed-up is the tracer's: the bake of every area takes about a third of the reference
time, the joins about half.

The five checks on the final code, after that bake, with `data/baked/` as it was left (the
conformance and seam checks read every set and joined file there, the owner's `yerevan`
set included, which is why more tests ran than below):

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 413 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 730 passed, none skipped, 909.1 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

### With decisions 3 and 4 built (before tasks 3.3 and 4.3)

The code with tracing on request, the height loops on lists and the JSON columns parsed
once baked every area and Kobe as in task 1.2. `tools/compare_bakes.py
data/baked-before/29-bake-speed data/baked` printed "equal" (every file of every set, every
joined city and terrain file, notices, indexes, id files, and the reports without their run
figures).

| Command | Reference s | After s |
|---|---|---|
| `citybake bake --all` | 414.5 | 131.3 |
| `citybake join --all` | 76.4 | 52.9 |
| `citybake bake --areas-dir data/areas-extra kobe` | 40.5 | 11.9 |
| `citybake join --areas-dir data/areas-extra kobe` | 11.8 | 7.5 |

Per area (`total_seconds` of the reports), and the process's memory from the reports after
the change. `bake --all` and `join --all` run every area in one process, and the system's
peak never falls, so an area's peak there includes the areas before it (Kamikōchi shows
Boston's); Kobe ran alone.

| Area | Bake s before | after | City join s before | after | Peak WS GB | Peak private GB | Resident after chunks GB | Join peak WS GB |
|---|---|---|---|---|---|---|---|---|
| Bangkok | 78.7 | 25.3 | 11.8 | 5.8 | 0.93 | 1.83 | 0.32, 0.43, 0.46, 0.51 | 0.37 |
| Boston | 83.9 | 25.5 | 9.4 | 4.7 | 1.31 | 2.21 | 0.53, 0.64, 0.62, 0.62 | 0.37 |
| Kamikōchi | 3.6 | 1.4 | 1.8 | 1.1 | 1.31 | 2.21 | 0.50, 0.57, 0.59, 0.60 | 0.37 |
| Osaka | 115.3 | 37.2 | 14.8 | 8.1 | 1.44 | 2.33 | 0.57, 0.65, 0.77, 0.67 | 0.52 |
| Tokyo | 131.1 | 40.1 | 13.9 | 7.3 | 1.62 | 2.54 | 0.65, 0.79, 0.67, 0.71 | 0.52 |
| Kobe | 39.8 | 11.2 | 7.0 | 2.8 | 0.69 | 1.66 | 0.27, 0.33, 0.39, 0.43 | 0.20 |

Almost all of the speed-up comes from the tracer: Tokyo alone 37.8 s without it against
131.5 s with it (task 2.4), and the height loops and the JSON parse did not change the time
measurably.

The five checks on that code, after that bake, with `data/baked/` as the bake left it (so
the conformance and seam checks read every set and joined file):

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 414 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 533 passed, none skipped, 888.8 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

### Not tested (task 6.3)

- Linux: the memory reader's Linux branch (`/proc/self/statm`, `getrusage`) has never run;
  the byte check across systems stays postponed (the owner's decision of 2026-11-25).
- Any machine other than this one; every time above is from one Windows machine.
- The 100 × 100 km Bangkok set (`bangkok-100km`): not baked; its folder in `data/baked/`
  was compared as it was, untouched by this change.
- Grid mode on real data: `data/baked/grid/` holds strips from earlier changes and was
  compared untouched; it was not baked again here. Grid mode ran in the synthetic tests
  only.
- The terrain commands (`fetch-terrain`, `bake-terrain`): not run. `citybake join` joined
  the terrain tiles as before, and the joined terrain files equal the reference.
- `--trace-memory` on real data only for Tokyo's bake; the traced join and the traced join
  inside a bake only on synthetic sets.
- The timing figures of each run are single runs except where two or three are given; the
  spread between runs was not measured beyond that.
- No picture changed, so no screenshots were taken (the bytes of every file the viewer reads
  are equal).
