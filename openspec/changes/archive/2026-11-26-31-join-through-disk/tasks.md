# Tasks

## 1. Branch and reference

- [x] 1.1 After `30-bake-bounded-memory` is merged into `lean-bake`, create the branch
  `change/31-join-through-disk` from `lean-bake`; verify `git log -1` shows that merge and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 At the tip of `lean-bake`, before any code change, run `citybake join --all` with
  `--ids`, the same for Kobe, and the terrain joins (`citybake join` joins both), timing
  each; copy `data/baked/` to `data/baked-before/31-join-through-disk/`; verify the copy
  holds every joined city and terrain file and record the times and the reports' memory
  figures in `acceptance.md`.
- [x] 1.3 Read `openspec/specs/tile-join` and `bake-terrain` as changes 29 and 30 left them
  and reconcile this change's deltas; verify
  `openspec validate 31-join-through-disk --strict --no-interactive` passes.

## 2. Writers by row group

- [x] 2.1 Add `CityWriter` to `src/citymap/writer.py` as design decision 3 says and make
  `city_bytes` use it; verify every golden file in `testdata/golden/` is written with the
  same bytes and `pytest tests/test_citymap.py tests/test_tile_format.py` passes.
- [x] 2.2 Add the reader option that reads chosen layers and columns of a city file; test
  it against `read_city` on the golden files; verify the test passes.
- [x] 2.3 Give `src/citymap/terrain.py` a block-by-block writer with the checks of
  `terrain_bytes` per block, and make `terrain_bytes` use it; verify the terrain golden
  files keep their bytes and `pytest tests/test_terrain.py` passes.

## 3. The city join in three passes

- [x] 3.1 Write pass 1 (design decision 1) with the set checks of today; verify the
  refusal tests of `tests/test_join.py` (missing tile, wrong SHA-256, another tool
  version, a tile without its id file) pass unchanged.
- [x] 3.2 Write pass 2 (design decision 2) on today's group functions, with the join
  position keys and the spill files; add the synthetic tests of the tile-join delta (a line
  cut in twenty tiles of one column, a lake from four tiles) and one with a multi-part
  piece whose parts end in two merged polygons; verify each joined file equals the one of
  the in-memory join (kept in the test module as the reference) and the waiting count is
  as the scenario says.
- [x] 3.3 Write pass 3 (design decision 3) and the report's waiting count and memory
  figures; replace the docstring's "Everything is held in memory" with what is held now;
  verify `pytest tests/test_join.py tests/test_joined_format.py tests/test_seams.py`
  passes.

## 4. The terrain join by rows of blocks

- [x] 4.1 Rewrite `join_terrain` as design decision 4 says; add the delta's synthetic test
  of a tile that disagrees with its neighbour across a block border, and a test that a set
  with a missing tile in the middle joins as today; verify
  `pytest tests/test_terrain_tiles.py tests/test_terrain_seams.py` passes.

## 5. Docs and specs

- [x] 5.1 Update `docs/ARCHITECTURE.md` (the join's passes, the writers, the terrain join)
  and the join's description in `AGENTS.md`; verify neither names a file outside git
  besides `AGENTS.md`.

## 6. Verification

- [x] 6.1 Run the joins of task 1.2 again, timing each; verify
  `python tools/compare_bakes.py data/baked-before/31-join-through-disk data/baked`
  reports no difference, and record the times and memory beside those of task 1.2 in
  `acceptance.md`.
- [x] 6.2 Join the 100 × 100 km Bangkok set (`bangkok-100km`) with `--ids`; verify it
  finishes, run `pytest tests/test_conformance.py -k bangkok-100km`, and record its time,
  the process's peak and the most pieces waiting in `acceptance.md`.
- [x] 6.3 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 6.4 List in `acceptance.md` what was not tested (at least: Linux; a joined grid strip
  of several areas; the terrain join of an area larger than the test areas, as no such
  terrain was fetched; sets larger than 100 × 100 km; any machine other than this one).

## Workflow follow-up

- The owner reads `acceptance.md` before the commit.
- When the owner accepts the change, `data/baked-before/31-join-through-disk/` is removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/31-join-through-disk` into `lean-bake`,
  not `main`.
