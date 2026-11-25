# Tasks

## 1. Branch

- [x] 1.1 After `27-tile-viewer` is merged into `tile-map`, create the branch
  `change/28-terrain-tiles` from the tip of `tile-map`; verify `git log -1` shows that
  merge and `git status` lists nothing changed besides the OpenSpec changes not yet
  committed.
- [x] 1.2 Read `openspec/specs/terrain-file-format`, `bake-terrain`, `terrain-fetch`,
  `licensing`, `format-conformance`, `viewer` and `visual-acceptance` as changes 24 to 27
  left them, and reconcile this change's deltas with them: every MODIFIED requirement
  copied again from the current text ("Blocks of points" as change 24 wrote it, "Terrain
  only on request", "Screenshots with terrain", "Terrain in the record", "Readers agree on
  every terrain file", the two terrain licensing requirements, the five fetch
  requirements), and the names change 26 gave the `[tiles]` and `[output]` settings, the
  chunk size, the set folders, `index.json`'s fields and `citybake join`, and change 27 the
  set's address, the scene translation, the chain of cut pieces (if any) and the views on
  tile corners; drop "Views on tile corners with terrain" where 27's corner views already
  cover a slope in Kamikōchi and Beacon Hill in Boston; verify
  `openspec validate 28-terrain-tiles --strict --no-interactive` passes.

## 2. Terrain tile format

- [x] 2.1 In `src/citymap/terrain.py` write and read terrain tile files: the `tile` object
  (`mode`, `strip`, `size_m`, `i`, `j`), `extent_m` of the tile's square, the grid of the
  closed square, one block holding every point, and the checks of "Terrain tile header
  checked"; read and check a joined file's `tile_grid`; verify with pytest "Header read", "Tile
  file named", "Tile header read", "Grid tile header read", "Tile of 1 km at 5 m", "Border
  held twice", "Whole tile in one block", "Tile file not split", "Last block narrower",
  "First point that disagrees" and "Joined file read".
- [x] 2.2 Do the same in `viewer/terrain.js` from the spec, and add the comparison of a
  terrain tile with a city tile by `system` and the five `tile` fields; verify with
  `node --test` the same scenarios, "Tile of the same place" and "Neighbouring tile", and
  that `node viewer/tools/dump.mjs` prints a terrain tile's dump.
- [x] 2.3 Add the golden terrain tiles to `tests/golden_terrains.py` and `testdata/golden/`
  with hand-written dumps: a point-mode tile with negative i and j, a grid-mode tile south
  of the equator, two tiles sharing a border, one of them assembled by
  `tests/handmade_parquet.py` without the writer; derive the damaged variants (a first
  point that disagrees, n / cell points across, a grid tile without `strip`, and the usual
  ones); verify "Golden terrain tile reads as written", "Terrain tile variants rejected",
  "Golden neighbours", and that a change of the writer's bytes for a golden tile fails a
  test.
- [x] 2.4 Describe terrain tile files in the Data and formats section of
  `docs/ARCHITECTURE.md`; verify the docs name only files in git.

## 3. Sampling and fetch

- [x] 3.1 In `src/citybake/terrain.py` build a tile's grid from whole indices from the
  system's origin, sample it from levels given per chunk, and give each tile its sources
  (GSI levels that gave a point; Mapterhorn sources listed for the zoom-12 tiles of its
  points); verify with pytest on synthetic levels "One point in two tiles", "Two sources
  over a tile", "Tile inside one zoom-12 tile" and "Tile covered by the finest level".
- [x] 3.2 In `src/citybake_cli/terrain_fetch.py` compute the fetched region from the
  area's tiles (`[tiles]` of `bake.toml`, border points at the grid spacing through the
  inverse projection, widened by the sampling margin), choose the provider by its box, and
  write the tile list into the manifest; verify with pytest and the local tile server of
  `tests/terrain_fixture.py` "Area smaller than its tiles", "Test area", "Tiles named in
  the manifest", "Area in Japan", "Area outside Japan", "No provider covers the box",
  "Level absent over the box", "Only a coarse source over the area", "Sources over Boston",
  "Manifest matches the files" and "Area grown after a fetch".
- [x] 3.3 Update the comments of `terrain.toml` (spacing from the system's origin, a
  divisor of the tile edge; `block_m` for joined files) and the fetch part of the Terrain
  section of `docs/ARCHITECTURE.md`; verify the docs name only files in git.

## 4. Terrain bake of sets

- [x] 4.1 In `src/citybake_cli/terrain_bake.py` bake the area's tiles in chunks of the city
  bake's size, loading per chunk and level only the elevation tiles it needs, refuse a
  cell that does not divide the tile edge, and write the tiles, `terrain.NOTICE.txt` and
  `terrain.report.json` into the set's folder; verify with pytest on synthetic elevation
  tiles "Test area in 1 km tiles", "Spacing that does not divide the tile", "Other chunk
  size", "Point set" (with a synthetic area; on Kamikōchi in task 7.2), "Terrain notice
  complete", "Notice of a grid strip", "Counts add up", "Tile changed after the fetch" and
  "No terrain fetched".
- [x] 4.2 Compare every shared border as the tiles are written and stop before the index
  on a difference; verify "Every border of a set" on a synthetic set (on Kamikōchi in task
  7.2) and "Difference found" with a planted difference.
- [x] 4.3 Write the terrain part of `index.json` with the common fields checked, keep it
  and the terrain tiles, notice and report in the city bake of change 26 (which moves only
  its own files into place), and apply the grid strip rule; verify "Index matches the
  files", "Terrain baked first", "Set baked with another tile edge", "Same grid tile from
  two areas" and "Another fetch date".
- [x] 4.4 Join terrain tiles in `citybake join` and in the bake with `[output] join` and
  `keep_tiles`; verify "Joined grid equals the tiles" on a synthetic set (on Kamikōchi in
  task 7.2), "Point no tile holds", "Tiles of two strips" and "Block edge across tiles".
- [x] 4.5 Extend the conformance tests to every terrain file under `data/baked/`, set
  folders included, and add the seam check of baked sets (skipped without real data, like
  the other tests that need it); verify "Baked terrain files checked", "Terrain tiles
  checked" and "Baked set checked" once the sets of group 7 exist.
- [x] 4.6 Update `DATA-LICENSE.md` for terrain tiles, the bake and outputs parts of the
  Terrain section of `docs/ARCHITECTURE.md` and its decisions table, and the terrain
  commands in `AGENTS.md` (set outputs, join); verify "Statement covers terrain" and that
  the docs name only files in git.

## 5. Viewer

- [x] 5.1 In `viewer/drape.js` give a tile set one ground mesh per terrain tile, node
  positions from their index from the origin under the scene translation of change 27, and
  heights, surface and shade looked up across the loaded tiles (the nearest tile beyond
  them); refuse a step that does not divide the tile edge in `viewer/params.js`; verify
  with `node --test` "No crack at a tile edge", "Shade across a tile edge" (against the grid
  joined in the test), "Flat layer past its tile", "Building reaching downhill into the
  next tile" and "Step that does not divide the tile", and that the drape tests of single
  files still pass.
- [x] 5.2 Chain the loaded pieces of a cut line by key and distance for `segmentBases` and
  `levelLine`, and their users in `viewer/segments.js` and `viewer/markings.js`; verify with
  `node --test` "Deck across a tile edge", "Road level across a tile edge" and "Piece
  without its neighbour", and that the tests of changes 18, 19 and 21 still pass.
- [x] 5.3 In `viewer/main.js` load the terrain tiles of a set from its index's terrain
  part, check each against its city tile and every shared border, build the credit and the
  page's state from the loaded tiles, and draw the borders of `?tiles=1` on the ground; in
  `viewer/folders.js` add the terrain link of a set; verify with `node --test` "Set without
  terrain", "Terrain tile missing", "Terrain tile of another set", "Neighbours that
  disagree", "Two levels over the loaded tiles" and "Set with terrain listed" on synthetic
  sets, and in a browser, once group 7 has baked the sets, that Kamikōchi's set opens with
  and without terrain without console errors, "State of a set with terrain" and "Border
  over a ridge".
- [x] 5.4 Record a set's `index.json`, its SHA-256 and the terrain tiles loaded in
  `viewer/tools/shoot.mjs`; verify "Set with terrain shot" in `viewer/tools/shoot.test.mjs`
  without a browser.
- [x] 5.5 Describe the drape of tile sets in the viewer part of `docs/ARCHITECTURE.md` with
  its decisions; verify the docs name only files in git.

## 6. Views

- [x] 6.1 Add `slope-corner` (Kamikōchi) and `hill-corner` (Boston) to
  `tools/find_views.py` and run it; verify "Corner views exist" with
  `pytest tests/test_views.py`.

## 7. New terrain bake

- [x] 7.1 Move the terrain files of change 24 (terrain files, notices and reports of the
  five test areas and Kobe) from `data/baked/` into `data/baked-before/28-terrain-tiles/`;
  verify `data/baked/` holds none of them.
- [x] 7.2 Bake the terrain of the five test areas and of Kobe (`--areas-dir
  data/areas-extra kobe`) as sets beside their city tiles with the joined files kept; where
  the coverage check finds a fetch too small, fetch that area again with `--force` and
  record it; record per area in `acceptance.md` the tiles, their bytes against change 24's
  terrain file and the joined file, the time against change 24's terrain bake, the most
  elevation tiles held at once, the points per source and the shared borders compared;
  verify the conformance and seam tests pass on every set, and "Point set", "Every border
  of a set" and "Joined grid equals the tiles" on Kamikōchi.

## 8. Check across systems

- [x] 8.1 Make `tools/compare_bakes.py`, as change 26 left it, compare terrain sets:
  every terrain tile, the joined terrain file and notice by SHA-256, the index's terrain
  part as JSON, the terrain reports without their step times; verify with pytest on two
  synthetic sets that differ in one height.
- [ ] 8.2 (postponed by the owner's decision of 2026-11-25: no Linux system is installed
  for it) Find the Linux system change 24 used, with the owner's approval recorded in its
  `acceptance.md`; if there is none, explain to the owner what it needs and stop until the
  answer; verify the system and the answer's date are recorded in this change's
  `acceptance.md`.

## 9. Pictures

- [x] 9.1 Serve the repository and shoot every view with `--terrain` on the sets
  (`--run 28/terrain`); open every picture and judge it against the general checks, the
  terrain items, the road items on slopes and the seam items; record one row per view in
  `acceptance.md` with triangles and time to the ready mark.
- [x] 9.2 Shoot every view with `--terrain` on the joined files, the way change 27 shoots a
  set's joined file (`--run 28/terrain-joined`); look at every view whose two pictures
  differ; verify "Same ground both ways" and record each difference and its reason.
- [x] 9.3 Shoot every view without terrain with `--compare` against change 27's accepted
  images; verify "No terrain asked for" for every view.
- [x] 9.4 Look at Kobe (a local area) with terrain and `&tiles=1` at the tile corners
  nearest Omote-Rokko, Shin-Kobe and Kitano in a browser you can drive; judge against the
  seam items and record the addresses and verdicts in `acceptance.md`.
- [x] 9.5 Change nothing but what pictures ask for, shoot again until every view passes or
  is a recorded known issue, and copy the accepted images to `data/screens/accepted/28/`;
  verify one image per view.

## 10. Verification

- [x] 10.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [ ] 10.2 (postponed by the owner's decision of 2026-11-25, with 8.2) Run the Windows/Linux
  byte check on the final code on the system of task 8.2:
  install from `requirements-lock.txt`, copy the terrain fetches and area files of
  Kamikōchi and Boston, run `pytest`, bake both terrain sets and their joined files, and
  compare with `tools/compare_bakes.py`; verify "Kamikōchi and Boston on two systems" and
  record the result in `acceptance.md`; on a difference, record the first differing point
  and its elevation tile and stop for the owner.
- [x] 10.3 Check the picture yourself as `AGENTS.md` asks, on the final code: serve the
  repository, run `node viewer/tools/shoot.mjs --all` and `--all --terrain` on the sets,
  open every PNG and judge it against the general checks, the `visual-acceptance` items of
  its area and the seam items; verify `acceptance.md` has one row per view and names every
  view that could not be taken.
- [x] 10.4 List in `acceptance.md` what was not tested (at least: grid mode and strip
  borders on real terrain; terrain of the 100 × 100 km Bangkok set; tile edges other than
  1 km on real terrain; memory and time of chunks over a large area, which are estimates;
  sets of thousands of terrain tiles in the viewer; frame rates; systems other than this
  machine and the Linux system used; areas whose fetched region crosses the edge of GSI's
  box; areas across the 180th meridian; Kobe being a local area, not a test area; Rust).

## Workflow follow-up

- The owner looks at the screenshots and the record of the check across systems before
  the commit.
- When the owner accepts the change, the files in `data/baked-before/28-terrain-tiles/`
  are removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/28-terrain-tiles` into `tile-map`, not
  `main`.
