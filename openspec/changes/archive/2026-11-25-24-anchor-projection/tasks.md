# Tasks

## 1. Branch

- [x] 1.1 After `23-trees-from-data` is merged into `tile-map`, create the branch
  `change/24-anchor-projection` from the tip of `tile-map`; verify `git log -1` shows that
  merge and `git status` lists nothing changed besides the OpenSpec changes not yet
  committed.
- [x] 1.2 Check this change's deltas against the main specs as change 23 left them
  (`openspec validate 24-anchor-projection --strict`), and the golden dumps as 23 left
  them; revise the deltas if 23 touched a requirement this change modifies; verify the
  validation passes.

## 2. Our own math

- [x] 2.1 Write `citybake.ieeemath` (`sin`, `cos`, `tan`, `atan`, `atan2`, `asin`, `exp`,
  `log`, `sinh`, `cosh`, `tanh`, `asinh`, `atanh`, `norm`) from the five operations,
  `floor`, `abs`, `where`, `frexp` and `ldexp` only, one path for arrays and single
  numbers; verify "Close to the system's own" with pytest on seeded inputs over each
  function's range.
- [x] 2.2 Record the SHA-256 of the result bits of every function on 100 000 seeded inputs
  in a test; verify the first half of "Pinned bits" (the Linux half is task 11.3).
- [x] 2.3 Describe the module and its rules in the components and geometry parts of
  `docs/ARCHITECTURE.md`; verify the docs name only files in git.

## 3. The projection

- [x] 3.1 Read the worked example of EPSG Guidance Note 7-2 for method 9807 and copy its
  input and output numbers into a test, naming the note; write the forward and inverse
  transverse Mercator in `citybake.projection` on `citybake.ieeemath` (fourth-order
  series, eight iterations for the latitude, ellipsoid, scale and false origin as
  arguments, WGS84, 1 and 0 for the bake), replacing `LocalProjection`; verify the example
  within 1 mm, "Anchor at zero", "Along the central meridian" and "Round trip".
- [x] 3.2 Verify "Distances agree with the ellipsoid" on every test area and "Wide area"
  against `geographiclib`, and add the projection to the pinned bits of task 2.2.
- [x] 3.3 Describe the projection in the geometry part of `docs/ARCHITECTURE.md` with its
  decisions in the table, and in the stack and the facts of `AGENTS.md` (`geographiclib`
  stays as the reference only); verify the docs name only files in git.

## 4. Areas

- [x] 4.1 Read `anchor` and `size_m` in `src/citybake_cli/areas.py`, with the defaults
  from the box and the refusals (size not above 0 or over 50 km, anchor outside the box);
  verify "Defaults from the box", "Anchor outside the box", "Unknown area" and "Inverted
  box" with pytest.
- [x] 4.2 Add `anchor` (the box's centre as its comment names it) and
  `size_m = [10000, 10000]` to the five files in `areas/` and to Kobe's local area file
  (`AGENTS.md`, Commands); verify "Test areas".
- [x] 4.3 Describe the area files in the data part of `docs/ARCHITECTURE.md` and in
  `AGENTS.md`; verify the docs name only files in git.

## 5. Bake

- [x] 5.1 Densify edges over 1 000 m in degrees after decoding (one helper in
  `citybake.geometry`, used by every layer); verify "Edge of 2.5 km", "Short edges
  untouched" and "Densified before projecting" with pytest.
- [x] 5.2 Clip every layer to the area's extent instead of the box; verify "Building on
  the edge", "Line leaving the area" and "Extent past the fetched box" with pytest, and
  that every layer's counts still add up.
- [x] 5.3 Count blocks from the origin with `block_min` in `citybake.blocks` and the
  pipeline; verify "Blocks of a 10 km area" and the order of row groups with pytest.
- [x] 5.4 Put span lengths on our math, replace every `np.hypot` and `math.dist` of the
  bake path by `norm`, and sum the report's water areas with `math.fsum`; verify the span
  tests and the height tests still pass.
- [x] 5.5 Add the area figures to the report and the anchor, size and box to the notice,
  and take the square kilometres of the size figures (report and `citybake stats`) from
  `extent_m`; verify "Area of Tokyo" and "Area inside its box" on synthetic bakes, and
  "Stats agree with the report".
- [x] 5.6 Update the bake part of `docs/ARCHITECTURE.md` (order of steps, clipping, blocks,
  densifying, the report and notice) and its decisions table; verify the docs name only
  files in git.

## 6. City file format

- [x] 6.1 Write `system`, `extent_m`, `box`, `block_min` and `blocks_x` in the header and
  drop `origin` and `m_per_degree` (`src/citymap/schema.py`, `writer.py`, `reader.py`,
  `dump.py`); verify "Header read", "Conversion to degrees", "Extent of a test area",
  "Vertex at the anchor", "Vertex south-west of the anchor", "Point on the central
  meridian" and "Same system twice" with pytest.
- [x] 6.2 Rewrite the golden city files from `tests/golden_cities.py` and
  `tests/handmade_parquet.py` with the new header and negative coordinates in at least one
  file, and their dumps by hand; verify the golden, damaged-file and conformance tests
  under pytest and `node --test`.
- [x] 6.3 Check the new header fields in `viewer/reader.js`; verify the reader tests with
  `node --test`.
- [x] 6.4 Update the format part of `docs/ARCHITECTURE.md`; verify it names only files in
  git.

## 7. Terrain

- [x] 7.1 Write `system`, `extent_m`, `first_point`, `block_min` and the blocks from the
  origin in `src/citymap/terrain.py` and `viewer/terrain.js`, rewrite the golden terrain
  files and their dumps by hand; verify "Grid over a 10 km box", "Last block narrower",
  "Files of one area" and "Files of two areas", and the terrain conformance tests.
- [x] 7.2 Build the grid over the extent and sample it through the inverse projection and
  our Web Mercator in `citybake.terrain`; put `tile_xy` and `tile_range` on our math;
  verify "Point at the anchor", "Pixel position checked" and the existing sampling tests.
- [x] 7.3 Stop the terrain bake when a point needs a tile the fetch did not ask for;
  verify "Area larger than its fetch" on a synthetic manifest.
- [x] 7.4 Add the test that reads the modules of `citybake`, `citybake_cli.areas`,
  `citybake_cli.bake`, `citybake_cli.terrain_bake` and `citybake_cli.terrain_fetch` with
  `ast` and fails on a call of `math`'s or NumPy's transcendental functions, `hypot`,
  `dist`, `pow`, `np.power`, `np.dot`, `np.polyval` or a `**` with an exponent other than
  an integer literal; verify "No library function in the bake path" passes, and fails on a
  planted call naming its module and line.
- [x] 7.5 Update the terrain part of `docs/ARCHITECTURE.md`; verify it names only files in
  git.

## 8. Viewer

- [x] 8.1 Write `viewer/projection.js` (the forward projection for the camera) and use it
  in `cameraPose`; compare terrain files by `system` and `extent_m`; draw the ground over
  `extent_m`; aim the default camera at its centre; refuse a file without `system`;
  verify with `node --test` "Camera at the anchor", "Same place as the bake" (numbers
  printed by the Python projection), "Terrain of another area" and "File baked before the
  anchored system".
- [x] 8.2 Build the terrain mesh from `first_point` in `viewer/drape.js`; verify the drape
  tests with `node --test` on a grid that starts at negative indices.
- [x] 8.3 Update the viewer part of `docs/ARCHITECTURE.md`; verify it names only files in
  git.

## 9. Inspection, views and the measurement tool

- [x] 9.1 Measure in the area's projection in `src/citybake_cli/inspect_data.py`; verify
  "Castle walls found" and "Forest area of the mountain area" with pytest on the synthetic
  release, and run `citybake inspect --all`.
- [x] 9.2 Measure in the area's projection in `tools/find_views.py`, take the overview's
  distance from `size_m`, run it; verify `pytest tests/test_views.py` passes.
- [x] 9.3 Move `experiments/format-bench/` to the new projection and header; verify its
  tests pass.

## 10. New bake

- [x] 10.1 Move the city and terrain files of the five test areas and Kobe, with their
  reports, notices and id files, from `data/baked/` into
  `data/baked-before/24-anchor-projection/`; verify `data/baked/` holds none of them.
- [x] 10.2 Run `citybake bake --all`, `citybake bake-terrain --all` and both for Kobe;
  record per area in `acceptance.md` the file sizes against change 23's files, the bake
  and terrain bake times against them, the row groups, and how far the area reaches past
  its fetched box; verify the conformance check passes on every file in `data/baked/` and
  the terrain bakes pass their coverage check.

## 11. Windows and Linux

- [ ] 11.1 (postponed by the owner on 2026-11-25, see acceptance.md) Explain to the owner what a Linux system for the check needs (WSL is not
  installed on this machine: WSL 2 with a distribution and Python 3.14, a few GB,
  system-wide; or another Linux machine the owner names) and stop until the answer;
  verify the answer and its date are recorded in `acceptance.md`.
- [x] 11.2 Write `tools/compare_bakes.py` (SHA-256 per file; reports compared without
  `steps_seconds`, `total_seconds`, `memory` and `placement_error_m`; the first differing
  dump line); verify with pytest on two synthetic folders that differ in one byte.
- [ ] 11.3 (postponed by the owner on 2026-11-25, see acceptance.md) On the system the owner approved, install the packages of
  `requirements-lock.txt` into a fresh environment, copy Tokyo's raw and terrain fetches,
  run `pytest` and bake Tokyo's city file and terrain; verify the pinned bits there and
  "Baked on Windows and on Linux", "Terrain baked on Windows and on Linux" and "Water areas
  on two systems" with `tools/compare_bakes.py`, and record the result in `acceptance.md`.
  If a file differs, find the first differing feature, record it, and stop for the owner.
- [x] 11.4 Describe the check in the testing part of `docs/ARCHITECTURE.md` and the
  command in `AGENTS.md`; verify the docs name only files in git.

## 12. Pictures

- [x] 12.1 Serve the repository and shoot every view, with
  `--compare data/screens/accepted/21/plain`, with `--terrain --compare
  data/screens/accepted/21`, and with `--markings --compare
  data/screens/accepted/21/markings`; look at every picture and judge it against the
  general checks and the area's items; record one row per view in `acceptance.md` with
  what moved and why ("Ground under the whole area" among them).
- [x] 12.2 Change nothing but what pictures ask for, shoot again until every view passes
  or is a recorded known issue, and copy the accepted images to
  `data/screens/accepted/24/`; verify one image per view.

## 13. Verification

- [x] 13.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 13.2 List in `acceptance.md` what was not tested (at least: Linux, if the owner did
  not approve it; systems other than the two; CPUs other than this machine's; areas wider
  than 50 km, which are still refused; areas far from the equator beyond Boston's
  latitude in real data; features lying wholly in the strip past a fetched box; local
  areas other than Kobe).

## Workflow follow-up

- The owner looks at the screenshots and the record of the Linux check before the commit.
- When the owner accepts the change, the files in `data/baked-before/24-anchor-projection/`
  are removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/24-anchor-projection` into `tile-map`,
  not `main`.
