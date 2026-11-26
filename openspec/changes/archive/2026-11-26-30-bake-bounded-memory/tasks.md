# Tasks

## 1. Branch and reference

- [x] 1.1 After `29-bake-speed` is merged into `lean-bake`, create the branch
  `change/30-bake-bounded-memory` from `lean-bake`; verify `git log -1` shows that merge and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 At the tip of `lean-bake`, before any code change, bake every test area, Kobe and the
  100 × 100 km Bangkok area of change 26 (`bangkok-100km`, with `--areas-dir` as for
  Kobe), timing each; copy `data/baked/` to `data/baked-before/30-bake-bounded-memory/`;
  verify every set is in the copy and record per area the time and the resident memory
  after each chunk (from the report) in `acceptance.md`.
- [x] 1.3 Read `openspec/specs/tile-bake` and `bake-report` as change 29 left them and
  reconcile this change's delta with them; verify
  `openspec validate 30-bake-bounded-memory --strict --no-interactive` passes.

## 2. The reader

- [x] 2.1 Make `read_region` read and filter one row group at a time as design decision 5
  says; add a test on a synthetic fetched file of several row groups that the table equals
  the one read the old way, column by column; verify the test and
  `tests/test_tile_bake.py` pass.
- [x] 2.2 Give `read_region` the chunks' read boxes and return each kept row's last
  reading chunk (design decision 1), carried through the raw layer, `joined_raw` and
  `ChunkLayer`; add a test with rows inside one chunk, across a chunk border, inside the
  margin of a later chunk only and spanning three rows of chunks, checking each row's
  value; verify the test passes.

## 3. What waits between chunks

- [x] 3.1 Rewrite `Outcomes` and the owned-feature keys as design decision 2 says and add
  `waiting_rows` and `waiting_features` to every chunk entry of the report; add tests: a
  synthetic set baked with chunks of 2 and of 8 tiles gives the same accounting and
  figures as the old accumulators (kept for the test as a reference implementation in the
  test module), and both counts are 0 after the last chunk; verify the tests pass.
- [x] 3.2 Move `Values` and `Items` to files in the partial folder as design decision 3
  says; add tests that `finish` gives the same summaries as in-memory values for random
  values on fixed seeds, that the files are removed with the partial folder on success and
  after a failure in a chunk; verify the tests pass.
- [x] 3.3 Write the tile entries to the partial folder and the index from them as design
  decision 4 says; add the writer test of that decision; verify it and
  `tests/test_tile_bake_grid.py` pass.

## 4. Docs and specs

- [x] 4.1 Update `docs/ARCHITECTURE.md` (what is kept between chunks and where, the
  reader) and the report keys in `AGENTS.md` if it lists them; verify neither names a file
  outside git besides `AGENTS.md`.

## 5. Verification

- [x] 5.1 Bake every test area, Kobe and `bangkok-100km` again as in task 1.2; verify
  `python tools/compare_bakes.py data/baked-before/30-bake-bounded-memory data/baked`
  reports no difference, and record per area the time, the resident memory after each
  chunk and the most rows and features kept waiting in `acceptance.md`, beside the figures
  of task 1.2.
- [x] 5.2 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 5.3 List in `acceptance.md` what was not tested (at least: Linux; grid mode on a
  real area beyond the tests; a strip shared by several areas, whose index is still read
  whole; areas larger than 100 × 100 km; the peak of a single chunk, which this change
  does not lower beyond the reader; any machine other than this one).

## Workflow follow-up

- The owner reads `acceptance.md` before the commit.
- When the owner accepts the change, `data/baked-before/30-bake-bounded-memory/` is
  removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/30-bake-bounded-memory` into
  `lean-bake`, not `main`.
