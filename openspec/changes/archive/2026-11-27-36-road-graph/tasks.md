# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/36-road-graph` from `lean-bake`; verify `git log -1`
  shows the tip of `lean-bake` and `git status` lists nothing changed besides the OpenSpec
  change not yet committed.
- [x] 1.2 Copy the sets and joined files of the five test areas and Kobe from `data/baked/`
  to `data/baked-before/36-road-graph/`, and move `data/baked/grid/` to
  `data/baked-before/36-road-graph/grid/`; verify the copies with `tools/compare_bakes.py`.
- [x] 1.3 Bake Tokyo and Kobe with the current code, two runs each, and record each
  report's total and segments step in `acceptance.md`; verify each set still equals its
  copy from 1.2.
- [x] 1.4 Shoot every named view on the joined files and on the sets (`--set`) into the runs
  `36/before` and `36/before-set`; verify `shots.json` lists every view of both runs.

## 2. Setting and connectors from the heights

- [x] 2.1 Add `[segments] graph` (boolean, false when left out) to `citybake.settings` and
  a commented `graph = false` to `bake.toml`; `header_dict` names it only when true; verify
  a test that the header settings with the graph off equal today's and with it on hold
  `graph: true`, and that a non-boolean value is refused.
- [x] 2.2 Make `set_heights` hand on, per line, each connector's id and its vertex
  in the output coordinates (design decision 4); verify tests on a synthetic network: a side
  road joining in the middle, a line with a hump placed and a line with a ramp end inserted
  each give the vertices `_graph` joined; update the height rules in
  `docs/ARCHITECTURE.md`.

## 3. Segment layer

- [x] 3.1 With the graph on, protect node vertices in `_finish`, map the references to the
  kept vertices and give the layer the `node_vertex` list and the internal key list; verify
  tests for the scenarios "Connector on a straight stretch" (on and off) and "Connector at a
  ramp end", and that a bake with the graph off gives the same arrays as before.
- [x] 3.2 Add the chunk's check of design decision 7 (two ids with one key; two keys at one
  x and y on a grid line), stopping before anything is written and naming both ids
  and the point; verify a test with two synthetic connectors on one border point fails the
  bake and leaves the set as it was.
- [x] 3.3 Add the graph figures of the `bake-report` delta; verify a test on a synthetic set
  of two chunks counts a node on their border once among the nodes and once among the nodes
  on grid lines, and that a report with the graph off has no graph figures; describe the
  segment layer's graph in `docs/ARCHITECTURE.md`.

## 4. Tiles

- [x] 4.1 Cut node references with the pieces in `citybake.tiles.cut` (design decision 6);
  verify tests for the scenarios "Node on a border vertex" and "Border inside an edge".
- [x] 4.2 Number each tile's nodes in `_ordered` by first appearance and drop the keys;
  verify a test for the scenario "First appearance", and that one grid tile baked for two
  areas with different chunks gives the same bytes; update the tile rules in
  `docs/ARCHITECTURE.md`.

## 5. Format, readers and golden files

- [x] 5.1 Add `node_vertex` and `node` to the segment layer's columns in `citymap.schema`,
  and the per-row-group and per-file checks to `citymap.reader`; verify a test for every
  refusal of the `city-file-format` delta and for a file without the columns.
- [x] 5.2 Add the two columns and the same checks to `viewer/reader.js`, and leave them out
  of the merge in `viewer/tiles.js` and `viewer/tools/dump.mjs --merged`; verify
  `node --test "viewer/**/*.test.mjs"` passes with tests for every refusal.
- [x] 5.3 Add the golden file with a graph and the golden tile with a border node, with
  their hand-written dumps, to `tests/golden_cities.py` and `testdata/golden/`, and the
  damaged graph variants; verify both readers' dumps equal the hand-written ones, every
  variant is refused by both, and every other golden file keeps its bytes.
- [x] 5.4 Describe the two columns, their checks and the numbering in the city file format
  of `docs/ARCHITECTURE.md`; verify it names no file outside git.

## 6. Join

- [x] 6.1 Carry node references through `citybake.tiles.join` and number the joined file's
  nodes in `citybake_cli.join` by identity (design decision 8); verify tests for the
  scenarios "Road across three tiles with a junction on a border" and "Set without a graph",
  the latter against a join before this change; update the join in `docs/ARCHITECTURE.md`.
- [x] 6.2 Add `tests/test_graph.py` (marked `realdata`): for every set in `data/baked/`
  with graph columns, the graph built from its tiles equals the graph of its joined file as
  the `road-graph` delta says; verify it passes on a synthetic set built in the test.

## 7. Bakes, comparison and measurements

- [x] 7.1 Bake the five test areas, Kobe and the grid strips with the graph off; verify with
  `tools/compare_bakes.py` that every set, joined file and strip equals its copy in
  `data/baked-before/36-road-graph/`, and record both results in `acceptance.md`.
- [x] 7.2 Bake the five test areas and Kobe with the graph on (a copy of `bake.toml` with
  `graph = true` in `data/graph-test/`), with `--ids`, and join them; bake the grid strips
  the same way; record per area in `acceptance.md` the city files, the whole set and the
  joined file before and after (bytes and percent) and the graph figures of each report,
  beside the proposal's table.
- [x] 7.3 Bake Tokyo and Kobe with the graph on, two runs each; record each report's total
  and segments step in `acceptance.md` against task 1.3.
- [x] 7.4 Run `pytest` on the graph-on data; verify the conformance check of every file, the
  seam checks, `tests/test_viewer_sets.py` and `tests/test_graph.py` pass.
- [x] 7.5 Shoot every named view on the graph-on joined files and sets with `--compare`
  against the runs of task 1.4; open every PNG of both runs, judge them against the
  `visual-acceptance` spec, and fill one row per view in `acceptance.md`, naming every view
  not taken and every view that differs.
- [x] 7.6 Add the graph setting and the bake with the graph on to the commands that
  `AGENTS.md` points to; verify the commands run as written.

## 8. Verification

- [x] 8.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 8.2 Verify `openspec validate 36-road-graph --strict --no-interactive` passes.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; any machine other
  than this one; the 100 × 100 km Bangkok area; a reader building a route; the graph drawn).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/36-road-graph/` is removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/36-road-graph` into `lean-bake`.
