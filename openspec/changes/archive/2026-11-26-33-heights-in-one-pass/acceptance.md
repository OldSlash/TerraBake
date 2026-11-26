# Acceptance: 33 heights in one pass (measured, not applied)

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/33-heights-in-one-pass` from `lean-bake` at
`df82dd6` (the merge of change 32), the raw fetches already on the machine, the shipped
`bake.toml`, without `--trace-memory`, one process.

## Branch and reference (tasks 1.1, 1.2)

`change/33-heights-in-one-pass` was made from `lean-bake` after change 32's merge; `git log
-1` showed `df82dd6` and `git status` listed only the OpenSpec changes 33 and 34.

Tokyo and Kobe were baked (`--ids`) and their sets copied to
`data/baked-before/33-heights-in-one-pass/`. The segments layer alone (`bake --layers
segments`), two runs each, `total_seconds` and the `heights` and `spans` steps of the
report:

| Area | Segments layer s | heights s | spans s |
|---|---|---|---|
| Tokyo | 24.43, 23.84 | 11.96, 11.75 | 4.13, 3.94 |
| Kobe | 6.32, 6.31 | 3.00, 3.01 | 1.20, 1.19 |

`cProfile` of Kobe's whole bake (every layer, 16.7 s under the profiler):
`set_heights` 5.01 s with its callees (4 calls); `positions` 2.14 s (97 980 calls,
0.25 s own); `cumulative` 1.80 s (123 764 calls, 0.33 s own, most of them from
`positions`); `_height_along` 0.26 s (16 042 calls); `_graph` 0.62 s, `_solve` 0.48 s,
`_crossings` 0.46 s, `_profile` 0.33 s. The profiler adds a cost to every call, which
inflates exactly these small functions, so their time was also taken without it: a
segments bake with `positions`, `cumulative`, `_height_along` and `set_heights` wrapped in
`time.perf_counter` (a wrapper adds about 0.5 µs a call, so these are upper bounds):

| Area | Segments bake s (wrapped) | `set_heights` s | `positions` s (with its `cumulative`) | `cumulative` s, all calls | `_height_along` s |
|---|---|---|---|---|---|
| Kobe | 6.82 | 2.81 | 0.99 (97 980 calls) | 0.87 (123 764 calls) | 0.13 (16 042 calls) |
| Tokyo | 25.35 | 11.21 | 3.22 (314 508 calls) | 3.05 (429 156 calls) | 0.58 (70 444 calls) |

## Gate (task 3.1)

The proposal's gate: the segments layer at least 20 % faster on Tokyo and on Kobe, every
set byte-identical. What the rewrite of design decisions 1 to 3 can remove is at most the
time of `positions` (with the `cumulative` calls inside it) and of the other `cumulative`
calls (the moving lines' and `_height_along`'s, about a fifth of the `cumulative` calls):
in Kobe about 0.99 + 0.18 = 1.2 s of 6.3 s, 19 %; in Tokyo about 3.2 + 0.8 = 4.0 s of
24.1 s, 17 %; and that only if the arrays that replace those calls cost nothing. **Neither
area can reach 20 %, so the gate is not met and the rewrite was not made.**
`src/citybake/heights.py` and its tests are those of `lean-bake` (nothing to restore).

Tasks 2.1 and 2.2 (the rewrite and its bit-for-bit test) and 3.2 and 4.1 (docs and the
verification of an applied rewrite) were not done for that reason.

## Checks (tasks 4.2 to 4.4)

The code is that of `lean-bake` at `df82dd6`; the checks ran on it with `data/baked/` as the
measurements left it.

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 425 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 777 passed, none skipped, 927.7 s (second run, see below) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

The first `pytest` run ended with 2 failed, 2 772 passed and 1 skipped: the timed segments
bakes of this measurement had left Tokyo's and Kobe's sets in `data/baked/` with the
segment layer alone, so `tests/test_viewer_sets.py` found them unlike their joined files and
`tests/test_water.py` skipped Tokyo's water. Both sets were baked again whole (`--ids`),
found equal to `data/baked-before/33-heights-in-one-pass/` by `tools/compare_bakes.py`, and
the second run passed whole. (The test count includes the two tests of change 34's bench,
written meanwhile.)

`openspec validate 33-heights-in-one-pass --strict --no-interactive` passes.

### Not tested (task 4.4)

- The rewrite itself: its cost is bounded from the measurement, not measured.
- Linux; grid mode; the 100 × 100 km Bangkok area; any machine other than this one; every
  time is one or two runs.
- The point the design noted while reading (a line's distance along the height graph taken
  from a chunk-wide running sum, whose last bits can depend on the other lines of a chunk):
  change 34's chunk sizes test it on real areas.
