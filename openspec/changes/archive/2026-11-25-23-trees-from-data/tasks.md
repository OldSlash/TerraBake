# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/23-trees-from-data` from the tip of `tile-map`. This is
  the first change of the tile map line, so no earlier change of the line has to be merged
  first. Verify `git log -1` shows the tip of `tile-map` and `git status` lists nothing
  changed besides the OpenSpec changes not yet committed.

## 2. Bake

- [x] 2.1 Remove `single_trees` and `tree_spacing_m` from `GreenSettings`, its checks and
  `as_dict` in `src/citybake/settings.py` and from `[green]` in `bake.toml`, and refuse any
  key of `[green]` but `forest_source` and `land_cover_level`; verify with pytest "Old
  settings file" (also for `tree_spacing_m` and an invented key) and "Settings in the
  header" on a synthetic bake.
- [x] 2.2 Bake the `trees` layer whenever it is wanted: remove `enabled` from
  `src/citybake/layers/trees.py`, the hook `is_enabled` from `src/citybake/layers/__init__.py`
  and its calls in `src/citybake/pipeline.py` and `src/citybake_cli/bake.py`; make
  `green_areas` skip tree points without counting them and drop the reason "single tree"
  and the figure `single_trees`; verify with pytest in `tests/test_green.py` "Mapped trees
  baked", "Layer left out" and "Area without mapped trees" on synthetic rows, and that every
  layer's counts add up.
- [x] 2.3 Stop writing `tree_spacing` into the header in `src/citybake/pipeline.py`;
  verify "Header without tree spacing" on a synthetic bake with pytest.
- [x] 2.4 Check that the tree layer's figures give the tree points found, the points
  written and the drops by reason; verify "Trees accounted for" on a synthetic bake.
- [x] 2.5 Update the bake parts of `docs/ARCHITECTURE.md` (the layer registry without
  switches, the green paragraph, the tree layer, the report, `[green]` under
  Configuration) and the bake command in `AGENTS.md` (`--layers` takes `trees` like any
  other layer); verify the docs name only files in git.

## 3. Format

- [x] 3.1 Remove `tree_spacing` from the green and land use cities in
  `tests/golden_cities.py`, write the golden files again with `write_golden_files`, and
  delete the line `header tree_spacing ...` from `testdata/golden/green.dump` and
  `testdata/golden/land_use.dump` by hand; verify the golden and conformance tests pass
  and `git status` shows only those four files changed under `testdata/`.
- [x] 3.2 Update the green read-back test in `tests/test_citymap.py`; verify "Trees read
  back", "Tree in the dump" and "Layer absent" with pytest and the viewer's reader tests
  with `node --test`.
- [x] 3.3 Update the format part of `docs/ARCHITECTURE.md` (no `tree_spacing` in the
  header; layer 6 holds the data's mapped trees); verify it names only files in git.

## 4. Viewer

- [x] 4.1 Print the candidates of cells (0, 0), (3, 5), (−1, 0), (−1, −1), (−7, 12) and
  (100, −100) at S = 200 and at S = 37 from `tests/tree_rule.py`, write them into
  `viewer/green.test.mjs` as literal numbers, then delete `tests/tree_rule.py` and
  `tests/test_trees.py`; verify "Pinned candidates" and "Cell west of the origin" with
  `node --test`, and that pytest still collects and passes.
- [x] 4.2 Parse `?treestep=` in `viewer/params.js` (a default of 20 m) and add a pure
  function there that gives the grid in units from the parsed step and the file's header
  (the step checked as a whole number of the header's `unit_m`); verify with `node --test`
  the default, `40`, the refusal of `0`, `-5`, `abc` and `0.25` at a unit of 0.1 m, and
  "File that still holds a tree spacing" (a header with `tree_spacing` 100 gives 200).
- [x] 4.3 Take the grid from that function in `viewer/main.js`, not from the header; pass
  the steps explicitly in `viewer/green.test.mjs` and `viewer/landuse.test.mjs`; verify
  with `node --test`, and in the browser that a file from
  `data/baked-before/23-trees-from-data/` draws its trees and that `?treestep=0.25` fails
  the page naming `treestep`.
- [x] 4.4 Update the comments of `viewer/green.js` and `viewer/params.js`, the viewer part
  of `docs/ARCHITECTURE.md` (`green.js`, `params.js`, no Python copy of the rule), a
  decision row of 2026-11-25 in its table (the rows of 2026-11-23 on single trees and on
  template trees stay as the record, each marked as replaced), and `AGENTS.md` (the
  "Forest is drawn schematically" bullet: template trees are never stored, mapped trees
  are the `trees` layer; `&treestep=` among the viewer's address options); verify the docs
  name only files in git.

## 5. New bake and pictures

- [x] 5.1 Move the city files of the five test areas and Kobe, with their reports, notices
  and id files, from `data/baked/` into `data/baked-before/23-trees-from-data/`, leaving
  the terrain files; verify `data/baked/` holds no city file of those six areas.
- [x] 5.2 Run `citybake bake --all` and the bake of Kobe; record per area in
  `acceptance.md` the tree points read, written and dropped, the stored bytes of the
  `trees` layer (`citybake stats`) and the file size against the moved file; verify the
  conformance check passes on every file in `data/baked/`, "Trees accounted for" on every
  report, and that the sizes agree with the measurement of the proposal within 1 %.
- [x] 5.3 Serve the repository and shoot every view with
  `--compare data/screens/accepted/21/plain` and with
  `--terrain --compare data/screens/accepted/21`; look at every picture; verify "Default
  grid": every view passes the automatic checks and `--compare`, with one row per view in
  `acceptance.md`.
- [x] 5.4 Open `kamikochi-forest-trails` in the browser with `&treestep=10` and
  `&treestep=40`; record in `acceptance.md`, as text only, the tree counts
  (`window.viewerState.trees`) and what the forest looks like, and verify "Coarser grid".

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; readers other than
  the two in this repository; drawing the mapped trees, which the viewer does not do; tree
  points on the box's edge in real data; frame rates with steps finer than 10 m; local
  areas other than Kobe).

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner accepts the change, the files in `data/baked-before/23-trees-from-data/`
  are removed.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/23-trees-from-data` into `tile-map`, not
  `main`.
