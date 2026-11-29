# Tasks

## 1. Branch and reference

- [x] 1.1 Create the line branch `lean-bake` from `main` for changes 29 to 34 (it stays
  apart from `main` until the owner accepts the line), then the branch
  `change/29-bake-speed` from `lean-bake`; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 At the tip of `lean-bake`, before any code change, run `citybake bake --all`, then
  `citybake join --all`, and the same for Kobe (`--areas-dir data/areas-extra kobe`),
  timing each command; copy `data/baked/` to `data/baked-before/29-bake-speed/` as the
  reference (a copy, so that the terrain files the bake does not write stay in both);
  verify the copy holds every area's set and joined file, and record the times per area in
  `acceptance.md`.

## 2. Tracing on request

- [x] 2.1 Add `src/citybake_cli/process_memory.py` as design decision 2 says, with a test
  that on the running system the resident figure is positive and not above the peak, and
  that the function returns nulls when no reader fits (forced through a parameter);
  verify the test passes.
- [x] 2.2 Add `--trace-memory` to `citybake bake` and `citybake join` and pass it through
  `run_bake`, `run_join`, `SetBake` and `build_joined`, a bake with `[output] join`
  passing its own value; trace only when set; verify `citybake bake --help` and
  `citybake join --help` list the flag.
- [x] 2.3 Write the report keys of design decision 2 in the set report, every chunk entry
  and the join report, with the tracer's keys only when traced; update
  `tests/test_tile_bake.py`, `tests/test_bake.py`, `tests/test_join.py` and
  `tests/test_compare_bakes.py` to the new keys; add a test that bakes a synthetic set
  with and without the flag and finds every tile, side file, index and notice equal and
  the tracer's keys only in the traced report; verify the tests pass.
- [x] 2.4 Bake Tokyo with and without `--trace-memory`; verify with
  `tools/compare_bakes.py` that the sets are equal and record both times in
  `acceptance.md`.

## 3. Height searches on lists

- [x] 3.1 Rewrite the loops of `_active` and `_bound` in `src/citybake/heights.py` on lists
  as design decision 3 says; verify `pytest tests/test_heights.py` (and every test of
  `segment-heights`) passes unchanged.
- [x] 3.2 Time the segments layer of Tokyo and Kobe before and after the rewrite (`bake
  --layers segments`, without tracing) and bake both; verify their sets equal the
  reference with `tools/compare_bakes.py`, and record the times in `acceptance.md`.
- [x] 3.3 Measured slower and with a higher peak (design, decision 3): restore the loops of
  `_active` and `_bound` to the arrays, as the owner decided on 2026-11-26.

## 4. JSON once per column

- [x] 4.1 Add the column parser of design decision 4 and make `rules_of`, `connectors_of`
  and `is_one_way` take parsed values; add tests: a column with null, empty, valid and
  malformed texts gives the same rules, connectors and one-way answers and the same
  malformed counts as the per-row parse; a text such as `1],[2` that would split the
  joined array falls back to per-row parsing; verify the tests pass.
- [x] 4.2 Time the segments layer of Tokyo and Kobe again and bake both; verify their sets
  equal the reference and record the times in `acceptance.md`.
- [x] 4.3 Measured with no gain and a higher peak (design, decision 4): restore the per-row
  parsers and their tests, and remove the column parser and its tests, as the owner
  decided on 2026-11-26.

## 5. Docs and specs

- [x] 5.1 Update `docs/ARCHITECTURE.md` (memory figures, the flag, the two loops) and
  `AGENTS.md` (the flag in the bake and join commands, the report's memory keys, and the
  line branch `lean-bake` in its Git flow section, as the tile map line was recorded);
  verify neither names a file outside git besides `AGENTS.md`.
- [x] 5.2 Verify `openspec validate 29-bake-speed --strict --no-interactive` passes.

## 6. Verification

- [x] 6.1 Run `citybake bake --all`, `citybake join --all` and Kobe's bake and join as in
  task 1.2, timing each; verify `python tools/compare_bakes.py data/baked-before/29-bake-speed
  data/baked` reports no difference, and record the times beside the reference times in
  `acceptance.md`.
- [x] 6.2 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux, where the memory
  reader and the byte check across systems are postponed; the 100 × 100 km Bangkok set;
  grid mode on real data unless the reference holds a strip; any machine other than this
  one; the terrain commands, which this change does not touch).

## Workflow follow-up

- The owner reads `acceptance.md` before the commit.
- When the owner accepts the change, `data/baked-before/29-bake-speed/` is removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/29-bake-speed` into `lean-bake`, not
  `main`.
