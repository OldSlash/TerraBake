# Tasks

## 1. Branch

- [x] 1.1 After `33-heights-in-one-pass` is merged into `lean-bake` (or archived as a
  measurement), create the branch `change/34-raw-reading-and-chunks` from `lean-bake`; verify
  `git log -1` shows that merge and `git status` lists nothing changed besides the
  OpenSpec changes not yet committed.
- [x] 1.2 Write `experiments/reading-bench/bench.py` with the two items of design decision
  1 and a test in the style of `tests/test_format_bench.py` on synthetic files (item 1's
  copies hold the same rows; item 2's settings copies differ only in `chunk`); verify the
  test passes.

## 2. Item 1: raw row groups

- [x] 2.1 Run `bench.py --item 1` on Tokyo and `bangkok-100km`; record in `acceptance.md`
  per copy its size, the read step's time and the rows decoded and kept, and whether every
  set is byte-identical; decide by the gate (the Bangkok read step at least 30 % shorter,
  sets identical). If not met: record the decision and go to group 3.
- [x] 2.2 If applied: write the `overture-fetch` delta for "Raw rows ordered by place" with
  the winning order and size, remove `skip_specs` from `.openspec.yaml`, change the fetch's
  SQL and writer, and update the fetch tests; verify `pytest tests/test_fetch.py` passes.
  Not applied: the gate of task 2.1 was not met (`acceptance.md`).

## 3. Item 2: chunk size

- [x] 3.1 Run `bench.py --item 2` on the five test areas, Kobe and `bangkok-100km`; record
  in `acceptance.md` per area and chunk size the time, the resident memory after each
  chunk, the process's peak, and whether every set equals the chunk-8 set. On any
  difference: record the first differing tile and feature, stop item 2, and leave the
  decision to the owner.
- [x] 3.2 Decide by the gate (all areas at least 15 % faster, the largest chunk's resident
  memory at most 1.5 times chunk 8's). If applied: change `chunk` in `bake.toml`, write the
  `tile-bake` and `bake-report` deltas of design decision 3, remove `skip_specs` from
  `.openspec.yaml`, and update the tests that name the shipped chunking; verify
  `pytest tests/test_warning.py tests/test_tile_bake.py` passes.
  Not applied: the gate was not met; Bangkok 100 km is 8.6 % and 8.9 % shorter (`acceptance.md`).

## 4. Docs

- [x] 4.1 Update `docs/ARCHITECTURE.md` for each applied item and `AGENTS.md` (the bench
  command, and the chunk size if it changed); verify neither names a file outside git
  besides `AGENTS.md`.

## 5. Verification

- [x] 5.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 5.2 Verify `openspec validate 34-raw-reading-and-chunks --strict --no-interactive`
  passes.
- [x] 5.3 List in `acceptance.md` what was not tested (at least: Linux; grid mode; new
  fetches written with item 1's order, if applied, since no area is fetched again; terrain
  files; any machine other than this one).

## Workflow follow-up

- The owner reads `acceptance.md`, and each item's decision in it, before the commit.
- When the owner says so: one commit on the branch with the applied items or the
  measurements only, the docs and this change archived, then
  `git merge --no-ff --log change/34-raw-reading-and-chunks` into `lean-bake`, not `main`.
- When the owner accepts the whole line: `git merge --no-ff --log lean-bake` into `main`.
