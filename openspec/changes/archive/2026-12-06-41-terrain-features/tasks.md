# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/41-terrain-features` from the base branch `AGENTS.md`
  names; verify `git log -1` shows the base's tip and `git status` lists nothing changed
  besides the OpenSpec changes not yet committed.
- [x] 1.2 Move the sets, joined files and terrain files of the five test areas and the grid
  strips from `data/baked/` to `data/baked-before/41-terrain-features/`; verify the copies
  with `tools/compare_bakes.py`.

## 2. Format

- [x] 2.1 In `src/citymap/schema.py` add the layer `terrain_points` (code 10) with its kind
  table and `zs` as its list column, the land use kinds 21 rock, 22 scree, 23 glacier and the
  wall kind 4 cliff; tests that the tables match the spec.
- [x] 2.2 Make the Python reader and `viewer/reader.js` refuse a terrain point whose `zs`
  holds more than one value, naming the row group; tests in both.
- [x] 2.3 Make the writer put every terrain point of a file with a whole-map block into it;
  test with points in several blocks.
- [x] 2.4 Add the golden file with terrain features and its hand-written dump, and the
  damaged variant, to `testdata/`; verify both readers' dumps equal it and both refuse the
  variant.
- [x] 2.5 Update "Data and formats" in `docs/ARCHITECTURE.md` (layers, codes, kinds, the
  meaning of `zs` per layer); verify it names code 10 and the new kinds.

## 3. Bake

- [x] 3.1 In `src/citybake/layers/land_use.py` map subtype rock by class to rock and scree
  and subtype glacier to glacier, and stop counting physical and rock points and lines as
  drops; tests per class.
- [x] 3.2 In `src/citybake/layers/walls.py` read `land` cliffs, lines as lines and polygons
  as outlines, kind 4, height 0, source 0; tests for a line, a polygon and a point (left to
  the terrain points, not counted).
- [x] 3.3 Add `src/citybake/layers/terrain_points.py`: the points of `land` subtypes physical
  and rock by the kind table, the stated elevation in `zs`, the report's figures; tests for
  each kind, an elevation, none, and a point outside the extent.
- [x] 3.4 Give terrain points to the tile that owns their vertex and copy them in the join;
  tests for a point on a tile corner and a joined set.
- [x] 3.5 Describe the layer in the settings description and `--layers`; verify
  `citybake bake --layers terrain_points` bakes it alone.
- [x] 3.6 Update `docs/ARCHITECTURE.md` (the bake of land use, walls and terrain points) and
  `.agents/docs/data-facts.md` with the classes confirmed on the fetches.

## 4. Viewer

- [x] 4.1 In `viewer/landuse.js` add the colours of rock, scree and glacier; test the table.
- [x] 4.2 In `viewer/walls.js` leave cliffs out of the wall bodies and draw them as bands on
  the ground in the drawing order of the spec; tests under Node for a cliff on flat ground
  and on terrain.
- [x] 4.3 Read `terrain_points` in `viewer/reader.js` and `viewer/tools/dump.mjs`; verify
  both readers' dumps agree on every baked file.

## 5. Bake and measure

- [x] 5.1 Bake the five test areas in point mode and in grid strips and join; verify the
  conformance check passes on every file and that `tools/compare_bakes.py` against
  `data/baked-before/41-terrain-features/` shows changes only in the land use, wall and
  terrain point layers and the headers.
- [x] 5.2 Record in `acceptance.md`, per area, the bytes and percent added to the city file
  and to the city and terrain files together, for the joined file, the point set and the
  grid strips, and per layer; the rock row counts only the change against the old sand.
- [x] 5.3 Record per area the terrain points per kind and with an elevation, the cliffs, and
  the land use features of kinds rock, scree and glacier, from the reports.

## 6. Pictures

- [x] 6.1 Shoot Kamikōchi's named views with terrain, and Tokyo's and Boston's named views;
  open every PNG, judge it against the `visual-acceptance` spec, and fill one row per view
  in `acceptance.md`, naming every view not taken.

## 7. Verification

- [x] 7.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`, `pyright`,
  `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the
  results in `acceptance.md`.
- [x] 7.2 Verify `openspec validate 41-terrain-features --strict --no-interactive` passes.
- [x] 7.3 List in `acceptance.md` what was not tested (at least: Linux; any machine other than
  this one; a summit above 6 553 m; a glacier larger than a block; an area outside the five
  and Kobe).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/41-terrain-features/` is removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/41-terrain-features` into the base branch.
