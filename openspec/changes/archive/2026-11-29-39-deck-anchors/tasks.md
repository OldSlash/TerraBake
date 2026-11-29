# Tasks

## 1. Branch and reference

- [x] 1.1 Once change 37 is merged into `lean-bake`, create the branch `change/39-deck-anchors`
  from `lean-bake`; verify `git log -1` shows the tip of `lean-bake` and `git status` lists
  nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 Copy the sets, joined files and terrain files of the five test areas and Kobe from
  `data/baked/` to `data/baked-before/39-deck-anchors/`, and move `data/baked/grid/` to
  `data/baked-before/39-deck-anchors/grid/`; verify the copies with
  `tools/compare_bakes.py`.
- [x] 1.3 Bake Tokyo and Kobe with the current code, two runs each, and record each report's
  total and cut step in `acceptance.md`; verify each set still equals its copy from 1.2.
- [x] 1.4 Shoot every named view with terrain on the joined files and on the sets (`--set`)
  into the runs `39/before` and `39/before-set`; verify `shots.json` lists every view of both
  runs.

## 2. Anchors in the format and the readers

- [x] 2.1 Write the anchor rule of the `city-file-format` delta as a function over one part
  of a line in `citybake`, with the points the cut added left out, and extend the fixture of
  lines with their expected anchors in `testdata/anchors/` that the Python tests and the
  viewer's tests both read; verify tests for "Bridge between two roads on the ground", "Line
  ending inside a tunnel", "Tunnel all the way", and that `viewer/drape.js` gives the same
  anchors for every line of the fixture.
- [x] 2.2 Write, read and check `cut_anchors` in centimetres and `anchorless_rows` in
  `citymap.schema`, `citymap.writer`, `citymap.reader` and the dump; verify a test for every
  refusal of the delta, "Anchors in the dump", and that a file without the fields reads as
  before.
- [x] 2.3 Read and check both fields in `viewer/reader.js` with the same refusals and hand
  each cut end its anchor and each listed row its mark in the layer it returns; verify a Node
  test for every refusal.
- [x] 2.4 Update the golden tile with anchors and its hand-written dump in
  `tests/golden_cities.py` and `testdata/golden/` (a point the cut added at height 0 beside a
  vertex off the ground, a listed row), with the damaged variants of the `format-conformance`
  delta; verify both readers' dumps equal the hand-written one, every variant is refused by
  both, and every other golden file keeps its bytes.
- [x] 2.5 Describe ground anchors, `cut_anchors` and `anchorless_rows` in the city file
  format of `docs/ARCHITECTURE.md`; verify it names no file outside git.

## 3. Anchors in the bake

- [x] 3.1 Give a point the cut adds 1 or −1 dm where its interpolated height rounds to 0 and
  an end of its edge is off the ground (`tile-grid`, "Heights at a cut"); verify tests for
  "Deck across a border" and "Line leaving the ground at a border".
- [x] 3.2 In a new `citybake.tiles.seams` module, turn the pieces of a chunk's cut lines into
  records (key, ends, length, first and last own anchor) and join records at their cut points
  into the lines they hold to give every cut end its anchor and every listed row; make each
  chunk write its tiles with the anchors its own records give; verify tests for "Deck across
  three tiles", "Ramp leaving the area", "Two pieces off the ground", "Cut ends on the ground
  only" and "Tunnel all the way".
- [x] 3.3 After the last chunk, in `citybake_cli.tile_bake`, give the cut ends from all
  chunks' records and the segment layers of the folder's other tiles their anchors, rewrite
  only the footer of every tile whose fields change, and update the index; verify tests for
  "Tile corrected at a chunk border" and "Deck across a chunk border", that chunks of 2 and 8
  and 1 and 4 workers still give the same bytes, and that a failed bake leaves the folder as
  it was.
- [x] 3.4 Follow lines into the strip's other tiles in grid mode and check a tile already in
  the strip after the seams; verify tests for "Neighbour baked later", "Neighbour area
  completes a seam", "Two areas in either order" and "Same tiles from two areas".
- [x] 3.5 Describe the anchors at a cut and the seams in the tile rules and the bake of
  `docs/ARCHITECTURE.md`.

## 4. Join

- [x] 4.1 Carry `cut_anchors` and `anchorless_rows` through `citybake.tiles.join` and
  `citybake_cli.join` for the cut ends left at the set's border; verify tests for "Viaduct
  leaving the set", "Line leaving and coming back", "Tunnel leaving the set" and "Set without
  cut ends that need an anchor", the last against a join before this change; update the join
  in `docs/ARCHITECTURE.md`.

## 5. Terrain

- [x] 5.1 Write, read and check `anchor_cells`, `anchor_heights` and `anchor_sources` in
  `citymap.terrain` and `viewer/terrain.js`, with the sources rule of the
  `terrain-file-format` delta; add the golden terrain tile with anchors and its dump and the
  damaged variants; verify both readers' dumps equal the hand-written one, every variant is
  refused by both, and every other golden terrain file keeps its bytes.
- [x] 5.2 Take back the first application's terrain fetch from the city files and its order
  of the steps: `citybake fetch-terrain` covers the area's tiles alone and a run goes `fetch`,
  `fetch-terrain`, `bake`, `bake-terrain`, `join` (`citybake_cli.terrain_fetch`,
  `citybake_cli.options`, their tests, the panel's form test and `testdata/viewer/`); verify
  that the fetched region of every test area is the one from before this change and that the
  server's runs list the steps in that order.
- [x] 5.3 Make `citybake bake-terrain` take the four grid points of every anchor from the
  terrain tile that holds them, in the folder or baked in the same run, and sample them
  otherwise; verify tests for "Anchor inside the area", "Anchor in another area's tile" and
  "Area larger than its fetch".
- [x] 5.4 Make `citybake bake-terrain` rewrite only the footer of every other terrain tile in
  the folder whose city tile's anchors it no longer answers, and update the index; verify a
  test for "Neighbour area baked later".
- [x] 5.5 Give the joined terrain file the anchors of the joined city file; verify tests for
  the scenarios "City tiles removed by the bake's join" and the joined file's "Viaduct
  leaving the set".
- [x] 5.6 Describe the anchor points and where they come from in `docs/ARCHITECTURE.md` and
  the order of the steps in the commands that `AGENTS.md` points to; verify the commands run
  as written.
- [x] 5.7 Make an anchor never stop `citybake bake-terrain`: points copied from another
  area's terrain tile keep their sources, a source the fetch does not list taken with that
  tile's header entry; where no terrain tile holds them, four points of source −1 at height
  0 (`citymap.terrain.NOT_BAKED`, accepted and checked by both terrain readers, three damaged
  variants), counted in the report and named in the log; the terrain bake's last step takes
  again the points of every other terrain tile's anchor in a tile it wrote; the join without
  the bake writes an anchor it cannot find as not baked. Verify tests for "Anchor where no
  terrain is baked", "Neighbour's terrain baked later", "Anchor from a source this fetch
  lacks", "Anchor where no terrain is known" and "Not baked for one point only".
- [x] 5.8 Make the city bake's last step in a strip rewrite only the header of every terrain
  tile beside a city tile it wrote or rewrote that no longer answers its anchors, through the
  partial folder, and bring the strip index's terrain part (and its notice when a source is
  added) up to date; verify tests for "Terrain of a neighbour brought up to date" and
  "Source added by an anchor".

## 6. Viewer

- [x] 6.1 In `viewer/drape.js` treat a cut end that needs an anchor as no anchor, add the
  stored anchor at its distance in centimetres beyond it, its height from its four points by
  the surface's bilinear rule, and take a listed row's own ends as anchors; verify tests for
  "Tile opened alone", "Tunnel piece opened alone", "Anchor in a loaded neighbour" and "Deck
  without its neighbour" on synthetic files.
- [x] 6.2 In `viewer/tiles.js` keep the stored anchor of a cut end the merge leaves open, drop
  it where two pieces join, and list a merged row when one of its pieces was listed, also in
  `viewer/tools/dump.mjs --merged`; verify the test that a set loaded whole and its joined file
  give the same buffers still passes.
- [x] 6.3 Compare every loaded city file's anchors with its terrain file's cells on load;
  verify a test for the scenario "Terrain tile older than its city tile"; describe the anchors
  in the viewer's part of `docs/ARCHITECTURE.md`.
- [x] 6.4 In `viewer/terrain.js` and `viewer/drape.js` take an anchor whose four sources are
  −1 as no anchor beyond, its known points first where a cell appears twice, and an anchor
  of source 0 at 0 m as before; verify tests for "Anchor where no terrain is baked" and
  "Anchor over the sea".

## 7. Bakes, comparison and measurements

- [x] 7.1 For the five test areas and Kobe run `bake`, `bake-terrain` and `join` with the new
  code; verify the terrain fetch asks for nothing new.
- [x] 7.2 Bake the grid strips the same way; verify with `tools/compare_bakes.py` that every
  city tile, terrain tile, joined file and strip without a cut end that needs an anchor
  equals its copy in `data/baked-before/39-deck-anchors/` byte for byte, in both tile modes,
  and that every other one differs only by the new header fields and the heights of points
  the cut adds where their edge leaves the ground; record both results in `acceptance.md`.
- [x] 7.3 Record per area in `acceptance.md` the city tiles, the terrain tiles, the whole set
  and the joined files before and after (bytes and percent), beside the proposal's table.
- [x] 7.4 Bake Tokyo and Kobe with the new code, two runs each; record each report's total,
  cut step and the seams' time in `acceptance.md` against task 1.3.
- [x] 7.5 Run `pytest` on the new data; verify the conformance check of every file, the seam
  checks, `tests/test_viewer_sets.py` and "Anchors of baked sets" pass; verify that Tokyo
  baked in one chunk gives the bytes of its four-chunk set; and verify on every test area and
  Kobe with `viewer/tools/dump.mjs --bases` that each tile read alone with its terrain tile
  gives every road and rail vertex the base of the joined file within 1 cm.
- [x] 7.6 Shoot every named view with terrain on the new joined files and sets with
  `--compare` against the runs of task 1.4, and one tile of Tokyo holding a deck cut off the
  ground opened alone with its terrain tile against the same view of the set; open every PNG,
  judge them against the `visual-acceptance` spec, and fill one row per view in
  `acceptance.md`, naming every view not taken and every view that differs.
- [x] 7.7 After tasks 5.7, 5.8 and 6.4, bake the five test areas, Kobe and the grid strips
  again; verify every city tile, terrain tile, joined file, notice and index equals its copy
  from before those tasks byte for byte, count the anchors not baked and those of source 0,
  run `viewer/tools/dump.mjs --bases` on every area, shoot every named
  view with terrain on the joined files and the sets against the runs of task 7.6, and
  record the results in `acceptance.md`.

## 8. Verification

- [x] 8.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`, `pyright`,
  `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the
  results in `acceptance.md`.
- [x] 8.2 Verify `openspec validate 39-deck-anchors --strict --no-interactive` passes.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; any machine other than
  this one; the 100 × 100 km Bangkok area; a set drawn tile by tile; an area whose tiles lie in
  two strips; an anchor where the provider has no data).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/39-deck-anchors/` is removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/39-deck-anchors` into `lean-bake`.
