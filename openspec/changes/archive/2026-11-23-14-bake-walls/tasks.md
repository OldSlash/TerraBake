# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/14-bake-walls` from `main` after
  `change/13-view-bridges-and-tunnels` is merged; verify `git log -1` shows the `main` tip
  and `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Format

- [x] 2.1 Add the layer code 7 `walls`, its kind table and its use of `height_dm` and
  `height_source` (with the existing height source codes) to the schema, the writer, the
  Python reader, `reader.js` and both dumps; verify with tests in Python and under Node the
  scenarios "Wall read back" and "Wall in the dump", and that no height source code 5
  exists.
- [x] 2.2 Add walls of each kind, with a measured height and with their class default, one
  with two parts, to the golden files and write their dumps by hand; verify both readers
  print the hand-written dumps.

## 3. Bake

- [x] 3.1 Add `[walls]` (tolerance and the heights by kind) to `bake.toml` with checked
  settings; verify a test refuses a negative height and an unknown key, and the scenario
  "Retaining wall height changed".
- [x] 3.2 Write the layer module: kept classes, points dropped, polygons as outlines, the line
  steps; register it; verify the scenarios "Fence skipped" and "Walled enclosure as a
  polygon" on synthetic raw rows.
- [x] 3.3 Set heights: data first, then the kind's default, reading `infrastructure` alone;
  verify "Garden wall with a height" and "Retaining wall without a height" (a retaining
  wall along a moat gets 1.0 m).
- [x] 3.4 Add the wall figures to the report; verify "Walls accounted for" on a fixture.
- [x] 3.5 Describe the layer in the bake and format sections of `docs/ARCHITECTURE.md` and add
  the decisions to its table; verify it links only to files in git.

## 4. Viewer

- [x] 4.1 Draw walls as bodies by the table of widths and colours by kind, in one geometry;
  verify with `node --test` the vertices of a golden wall with two parts, the scenario
  "City wall", and that `?layers=` without `walls` draws none.
- [x] 4.2 Update the viewer section of `docs/ARCHITECTURE.md`; verify it links only to files
  in git.

## 5. Views and pictures

- [x] 5.1 Add the views `palace-walls` (Tokyo, landmark the East Gardens of the Imperial
  Palace) and `castle-walls` (Osaka, landmark Osaka Castle Park with a reference point at
  the keep grounds, 34.6873 N 135.5259 E) to `tools/find_views.py`; run it; verify
  `pytest tests/test_views.py` passes.
- [x] 5.2 Bake all five areas; verify the conformance check on every file, and record per area
  the walls written by kind and source and the file size against change 13.
- [x] 5.3 Shoot every view, and every view with `?layers=` naming every layer but `walls`;
  verify the automatic checks pass and the second set equals `data/screens/accepted/13/`
  above the credit strip.
- [x] 5.4 Look at every screenshot and judge it against the general checks, the existing items
  and the wall items; verify one row per view in `acceptance.md`.
- [x] 5.5 Change a wall setting only where pictures ask for it, re-bake and re-shoot until
  every view passes or is a recorded known issue; copy the accepted images to
  `data/screens/accepted/14/`; verify one image per view.

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; real heights of
  walls without a height in the data; which side of a retaining wall is higher; Bangkok,
  Kamikōchi and Boston judged only by the general checks).

## Workflow follow-up

- The owner looks at the screenshots of the wall views before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/14-bake-walls` into `main`.
