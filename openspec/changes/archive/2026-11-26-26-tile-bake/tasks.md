# Tasks

## 1. Branch

- [x] 1.1 After `25-tile-grid` is merged into `tile-map`, create the branch
  `change/26-tile-bake` from the tip of `tile-map`; verify `git log -1` shows that merge and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 Read `openspec/specs/` as changes 23, 24 and 25 left them and reconcile this
  change's deltas with them: every MODIFIED requirement copied again from the current text
  with all its scenarios ("Areas are defined in files", "Fixed order of steps",
  "Reproducible output" among them), the REMOVED "Clipping to the area" present, and the
  names of 24's and 25's fields, functions and settings as applied; check the shared
  `index.json`, the set paths and the tile `extent_m` against `28-terrain-tiles` as it then
  stands; verify `openspec validate 26-tile-bake --strict --no-interactive` passes.

## 2. Areas and settings

- [x] 2.1 Read `polygon` in `src/citybake_cli/areas.py` with its checks, require `anchor` in
  point mode, derive `Area.box` from the outline when the file has none, and remove
  `MAX_SIDE_M` and the 50 km refusal; verify with pytest "Polygon area", "Polygon without
  an anchor in point mode", "Large area accepted", "Polygon crossing itself", and that
  change 24's area scenarios still pass.
- [x] 2.2 Add `[tiles]` and `[output]` to `src/citybake/settings.py` and to `bake.toml` with
  comments, unknown keys refused, the block edge checked against the tile edge when
  joining, and a header form of the settings without the two tables; verify "Defaults",
  "Unknown key", "Chunk not whole", "Tiles by default" and "Block edge not a whole number
  of tiles" with pytest.
- [x] 2.3 Describe area files and both tables in the Configuration and Data and formats
  parts of `docs/ARCHITECTURE.md` and in `AGENTS.md`; verify the docs name only files in
  git.

## 3. Size warning

- [x] 3.1 Write the warning in `citybake_cli` (tiles and chunks from `citybake.tiles`, km²,
  the two estimates with their constants and where they were measured, the distortion at
  the farthest tile corner with the note above half the unit per kilometre) and print it
  to standard error; verify "Warning for Tokyo", "Large area goes on", "Estimate of a
  chunk" and "Wide point area" with pytest on area files alone, without data.
- [x] 3.2 Describe the warning in the Errors and reports part of `docs/ARCHITECTURE.md`;
  verify the docs name only files in git.

## 4. Fetch

- [x] 4.1 Compute the fetch region in `src/citybake_cli/fetch.py` from the area and
  `[tiles]` of `--bake-settings` (default `bake.toml`), with `--margin`, its outline at
  points at most 100 m apart through the inverse projection; use its box in the remote
  filter and the SQL; record the region, outline, tile settings, margin and Arrow peak in
  the manifest; print the warning before the first request; verify "Tokyo with the
  defaults", "Wider margin", "Region recorded", "Feature crossing the edge" and "Feature
  outside" on synthetic releases.
- [x] 4.2 Take an existing fetch as done only when its box holds the new region; verify
  "Margin widened" and "Release already fetched" with pytest.
- [x] 4.3 Stream the remote read to the work file in batches; verify on a synthetic release
  of many row groups that the work file's rows equal those of the read into one table and
  that the recorded Arrow peak stays below the type's Arrow size.
- [x] 4.4 Order every `src/citybake_cli/sql/fetch_<type>.sql` by the Morton code of the box
  centre on the world grid of 2^24 × 2^24 cells, then id, and write row groups of 16 384
  rows; verify with pytest on a synthetic release of more than 16 384 rows "Building file
  of Tokyo" in its synthetic form: key order, group size, bbox statistics.
- [x] 4.5 Update the Fetch part of `docs/ARCHITECTURE.md` and the fetch commands in
  `AGENTS.md` (`--margin`, `--bake-settings`, the cover rule); verify the docs name only
  files in git.

## 5. Tile bake

- [x] 5.1 Make every module in `src/citybake/layers/` give whole features as change 25's
  library takes them (no clipping to the area, the merge left to the tiles, segment heights
  unchanged); verify the layer tests, adapted, and that each layer's counts add up.
- [x] 5.2 Split the area's tiles into balanced chunks; read each chunk's rows (segments over
  the tiles widened by the margin, other types over the tiles; row groups by statistics,
  then each row's box) and sort them by id; verify "Chunks of a test area", "Chunks of a
  large area" and "Raw rows shuffled" with pytest.
- [x] 5.3 Set heights per chunk on the network widened by the margin, before any cut;
  verify "Ramp from outside the area", "Segment in two chunks" and "Chunks of 2 and 8
  tiles" on synthetic fetches.
- [x] 5.4 Rewrite `src/citybake/pipeline.py` to bake one chunk through `citybake.tiles` into
  tiles with their headers (`tile`, `extent_m` the tile's square, settings without
  `[tiles]` and `[output]`, attribution from the tile's own features) and write each tile,
  its `.sources.parquet` and with `--ids` its `.ids.tsv`; verify "Test area in 1 km tiles",
  "Road leaving a polygon area", "Grid area", "Header settings of a tile", "Extent of a
  tile", "Credit of one tile", "Side file agrees with the header", "Side file matches",
  "Filter after projection", "Heights before clipping", "Densified before projecting" and
  "Lines simplified before cutting".
- [x] 5.5 Write a point set through its partial folder: replace only the city files, write
  the common fields and the `city` part of `index.json` through a temporary file and a
  rename, keep every other part and file, write `NOTICE.txt` and `report.json`, and check
  the fetch's cover before reading; verify "Tokyo baked" in a synthetic form, "Terrain tiles
  kept", "Terrain baked first", "Another tile edge beside terrain", "Failure in a chunk",
  "Index read", "Largest overhang", "Bake twice", "Notice complete", "Bake after fetch",
  "No fetch" and "Fetch smaller than the tiles".
- [x] 5.6 Write grid tiles into strip folders with one index and notice per strip and the
  run's report beside them, refusing mixed releases, settings, layers, edges and tool
  versions and stopping on a tile whose bytes differ; verify "Two areas in one strip",
  "Another release refused", "Notice of a strip" and, on synthetic data, "Same tiles from
  two areas".
- [x] 5.7 Build the set's report: accounting by key over chunks, written features once,
  figures of whole segments from the first chunk that writes them, distributions over the
  set, sizes per set and per tile, each chunk's tiles, rows read, time and peak, and the
  warning's estimates beside the measurements; verify "Counts add up", "Road in two
  chunks", "Ramps listed once", "Sizes add up", "Steps timed", "Chunks timed", "Stats of a
  tile", "Areas consistent" and "Estimate checked" on synthetic bakes.
- [x] 5.8 Extend `tools/compare_bakes.py` to compare two folders recursively (every file by
  SHA-256, reports without their times, memory peaks and `placement_error_m`); verify with
  pytest on two synthetic set folders that differ in one byte of one tile.
- [x] 5.9 Describe the tile bake in the Components, Bake, Data and formats (set folders,
  `index.json`, side files, strip folders), Errors and reports and Decisions parts of
  `docs/ARCHITECTURE.md`, tiles and sets in `DATA-LICENSE.md` ("Statement covers tiles"),
  the one-line description in `README.md`, and the bake command, outputs and the line on
  the 50 km refusal in `AGENTS.md`; verify the docs name only files in git.

## 6. Join and the joined file

- [x] 6.1 Add `tile_grid` and its checks, and the check of a tile file's `extent_m`, to
  `src/citymap/schema.py`, `writer.py`, `reader.py` and `dump.py`; verify "Joined header
  read", "Both objects", "Blocks across tiles", "Extent that disagrees", "Forest at the
  set's border" (the reader's rule), "Line cut at the set's border" and "Line joined at
  every cut" with pytest.
- [x] 6.2 Do the same in `viewer/reader.js` from the spec; verify the same scenarios with
  `node --test` and that `node viewer/tools/dump.mjs` prints a joined file's dump.
- [x] 6.3 Add the golden joined file to `tests/golden_cities.py` and `testdata/golden/` with
  its dump written by hand, and its damaged variants; verify "Golden joined file reads as
  written", "Joined variants rejected" and that a change of the writer's bytes for it fails
  a test.
- [x] 6.4 Write the join in `citybake_cli` (lines by key and distance, parts, polygons
  merged by shared border edges on the unit grid, buildings and points copied, credits from
  the side files, blocks, extent, the join report, ids); verify on synthetic sets "Road
  across three tiles", "Bridge starting on a border", "Line leaving the set", "Water line
  of two parts", "Lake across four tiles", "Forest at the set's border", "Buildings of a
  set", "Counts of a joined file", "Joined test area", "Pieces accounted for" and "Joined
  ids".
- [x] 6.5 Add `citybake join` to `src/citybake_cli/commands.py` and the join to the bake
  with `[output] join` and `keep_tiles`; verify "Join after a bake", "No set", "Joined file
  with the tiles kept", "Tiles not kept", "Terrain tiles stay", "Area across a strip
  border", "Tile changed since baking" and "Stats agree with the report" with pytest.
- [x] 6.6 Describe the join and the joined file in the Components, Data and formats and
  Decisions parts of `docs/ARCHITECTURE.md` and the command in `AGENTS.md`; verify the docs
  name only files in git.

## 7. Conformance and seam checks

- [x] 7.1 Extend `tests/test_conformance.py` to the tiles of every set in `data/baked/` (all
  of a set up to 100 tiles, 100 drawn with a fixed seed otherwise) and to joined files;
  verify "Tile sets checked" on a temporary folder and "Disagreement found".
- [x] 7.2 Write `tests/test_seams.py`: on every set in `data/baked/`, "Every border of a test
  area" and "Buildings counted once"; per fetched area (marked `realdata`), "Margins of 3
  and 6 km", "Three tile sizes on real data" with "Polygons against the unsimplified ones",
  and "Same tiles from two areas"; verify on synthetic sets that each check fails on a set
  broken on purpose (a moved cut point, a building in two tiles, a changed tile).
- [x] 7.3 Describe both in the Testing part of `docs/ARCHITECTURE.md` and the seam tests'
  time in `AGENTS.md`; verify the docs name only files in git.

## 8. Real data, in the owner's order

- [x] 8.1 Move the raw folders of the five test areas and Kobe to
  `data/raw-before/26-tile-bake/`, and their city files, reports, notices and id files from
  `data/baked/` to `data/baked-before/26-tile-bake/`, leaving the terrain files; verify
  `data/raw/<area>/` and `data/baked/` hold none of them.
- [x] 8.2 Run `citybake fetch --all --margin 6000` and Kobe's fetch; record in this change's
  `acceptance.md` the release (and, if it is not `2026-11-18.0`, that comparisons with
  earlier files cross releases), the warning, rows, bytes read, file sizes, time and Arrow
  peak per area; run `citybake inspect --all` and `tools/find_views.py`; verify
  `pytest tests/test_views.py` passes.
- [x] 8.3 Tokyo: bake the 1 km point set, join it, run `pytest tests/test_seams.py
  tests/test_conformance.py -m realdata -k tokyo`; record tiles, bytes of the set, the
  joined file and change 24's file (in `data/baked-before/`), features per layer against
  24's, time, chunk peaks against the warning's estimates, and the seam results; verify
  every check passes, and on a difference record the tile, layer and point or segment and
  stop for the owner.
- [x] 8.4 Kamikōchi and Kobe: the same; verify the same.
- [x] 8.5 Boston, Bangkok and Osaka: the same; verify the same, and record the measured time
  of the seam tests per area.

## 9. Pictures

- [x] 9.1 Serve the repository and shoot every view from the joined files with
  `--compare data/screens/accepted/24` and with `--terrain` against change 24's terrain
  set; look at every picture and judge it against the general checks and the area's items;
  record one row per view in `acceptance.md`, explaining every difference (heights at the
  areas' edges from the network beyond, the release if it changed).
- [x] 9.2 Change nothing but what the pictures ask for, shoot again until every view passes
  or is a recorded known issue, and copy the accepted images to
  `data/screens/accepted/26/`; verify one image per view.

## 10. Bangkok 100 × 100 km

- [x] 10.1 Write `data/areas-extra/bangkok-100km.toml` (anchor 100.52, 13.745; `size_m`
  [100000, 100000]) and fetch it with `--areas-dir data/areas-extra`; record the warning,
  time, bytes read, raw sizes and Arrow peak; verify the manifest lists every type.
- [x] 10.2 Bake it as a point set with the shipped settings and the machine otherwise idle;
  record the total time, each chunk's time, rows read against rows used and peaks, the
  tiles, the empty tiles, bytes per layer and in total, the largest overhang, and the
  estimates against the measurements; verify the report's counts add up and the bake did
  not run out of memory.
- [x] 10.3 Run `pytest tests/test_seams.py tests/test_conformance.py -k bangkok-100km`;
  record the results and their time; verify every check passes.

## 11. Verification

- [x] 11.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results and
  `pytest`'s duration in `acceptance.md`.
- [ ] 11.2 (postponed by the owner's decision of 2026-11-25: no Linux system) Run the Windows/Linux byte check on the Linux system the owner approved for
  change 24 (WSL is not installed on this machine; if no system was approved, explain to the
  owner what one needs, as change 24's task 11.1 does, and stop until the answer): bake
  Tokyo's 1 km set and join it on both from the same fetch, area file and settings, run
  `pytest` there, and compare with `tools/compare_bakes.py`; verify "Baked on Windows and
  on Linux", record where Linux ran and the result in `acceptance.md`, and on a difference
  name the first differing file and dump line and stop for the owner.
- [x] 11.3 List in `acceptance.md` what was not tested (at least: Linux, if the owner did
  not approve it; grid mode on areas across a strip border and the band both strips hold;
  areas across the 180th meridian; joining the 100 km set and inspecting it; polygon areas
  on real data beyond the diamond of the seam checks; margins other than 3 and 6 km and
  chunk sizes other than 2 and 8 on real data; tile edges other than 500 m, 1 km and 2 km on
  real data; areas far from the test areas' latitudes; a fetch interrupted in its streamed
  read; drawing tile sets (change 27); terrain tiles (change 28); Rust).

## 12. Fixes after the first run on real data (the owner's decisions of 2026-11-25)

- [x] 12.1 Measure the heights at Bangkok's 100 km chunk borders: for each cut point whose
  two sides differ, the segment, the stretch raised and the crossing that raised it with
  its distance from the cut point; record the result in `acceptance.md`.
- [x] 12.2 Raise decks around crossings in `src/citybake/heights.py` (the crossing point a
  vertex of the upper line, its node valued at the height the crossing needs, footway decks
  taking the humps along their line, the lower line's humps in its height at the point),
  bound `_active` and `_bound` by `[heights] reach_m`, and refuse a margin below twice the
  reach in `src/citybake/settings.py`; add `reach_m` to `bake.toml`; verify "Road over
  rail", "Long viaduct over one railway", "Three levels stacked", "Network beyond the
  reach" and "Margin below twice the reach" with pytest, and that the other height tests
  pass or change only where a deck was raised as a whole.
- [x] 12.3 Bake Bangkok's 100 km set again and run its shared-border check; if heights still
  differ at chunk borders, build the stitching of the design and verify it the same way;
  otherwise record that it was not needed.
- [x] 12.4 Carry each vertex's position along the unsimplified line from the segment, water
  line and wall layers through `FlatGeometry` and `AreaLayer` into `cut_lines`, and take a
  piece's distance from it; verify "Distances in order", "Distance of a simplified line"
  and "Far end simplified otherwise" with pytest.
- [x] 12.5 In the join take pieces of equal distance in the order that continues the row and
  apply the new part rule; in `tests/seam_checks.py` ask the distance not to fall across a
  border and the three tile sizes to give equal distances; rewrite the golden files whose
  distances change and their dumps by hand; verify "Water line of two parts", "Road across
  three tiles" and the golden tests.
- [x] 12.6 Reproduce the two polygons beyond the bound (Bangkok's commercial land use,
  Boston's grass at 1 km), measure outlines and filled shapes, and fix the step or the
  measure as the design says (found: the measure; `tests/seam_checks.py` measures filled
  shapes, unioned exactly); verify with synthetic tests of a closed gap and of a hole the
  other shape fills, and with "Polygons against the unsimplified ones".
- [x] 12.7 Remove `KNOWN_DIFFERENCES` and `mark_known` from `tests/test_seams.py`.
- [x] 12.8 Bake the six areas and Bangkok's 100 km set again and join the six; run the seam
  and conformance checks; verify every check passes, and record the results, times and the
  report's height counts against the first run in `acceptance.md`.
- [x] 12.9 Describe the hump, the reach and the distance in `docs/ARCHITECTURE.md` and
  `AGENTS.md`; verify the docs name only files in git.

## Workflow follow-up

- The owner reads `acceptance.md` (the seam results, the Bangkok figures, the Linux check)
  and looks at the screenshots before the commit.
- When the owner accepts the change, `data/raw-before/26-tile-bake/` and
  `data/baked-before/26-tile-bake/` are removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/26-tile-bake` into `tile-map`, not `main`.
