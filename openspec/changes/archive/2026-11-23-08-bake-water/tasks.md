# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/08-bake-water` from `main` after
  `change/07-bake-roads-and-rail` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Water rules

- [x] 2.1 Implement the drops (label only, point) with counts; verify with tests.
- [x] 2.2 Implement clip, repair, merge and split for polygons, with the failure path;
  verify with tests: tiled sea becomes one polygon, a moat keeps its island, a forced
  GEOS error keeps the polygons and counts one failure.
- [x] 2.3 Implement lines with kinds and the kind table; verify every water class
  counted by change 02 maps to a code.
- [x] 2.4 Implement the whole-map block for large polygons; verify with a river fixture.

## 3. Format and report

- [x] 3.1 Add `water_areas` and `water_lines` to writer, Python reader, `reader.js` and
  both dumps; add golden files with an island and every line kind; verify both readers
  print their hand-written dumps.
- [x] 3.2 Add the water figures to the report; verify counts add up and the area
  conditions hold on every area.

## 4. Viewer

- [x] 4.1 Draw water polygons and lines in the drawing order; verify with `node --test`
  that a golden moat keeps its island open, and by looking at one Tokyo moat view.

## 5. Visual acceptance, water

- [x] 5.1 Bake all five areas, run the conformance check, and verify both readers agree.
- [x] 5.2 Shoot every view with all layers so far, and the views of changes 06 and 07
  with their layers; verify automatic checks pass and earlier images are unchanged or
  every difference is explained.
- [x] 5.3 Look at every screenshot and judge it against the general checks (flicker,
  seams, holes and drawing order above all) and the items of its area; verify by one row
  per view in `acceptance.md`.
- [x] 5.4 Fix failures, re-bake and re-shoot until every view passes or is a recorded
  known issue; copy the accepted images to `data/screens/accepted/08/`; verify one image
  per view.
- [x] 5.5 Update `docs/ARCHITECTURE.md` (water layers and their order); verify it links
  only to files in git.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0.
- [x] 6.2 Complete `acceptance.md`: check results; per area water read, written, dropped
  by reason, merges and failures, areas; conformance and regression results; the view
  table.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; tidal or
  seasonal water; water layers of areas other than the five).

## Workflow follow-up

- The owner looks at the same screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-08-bake-water`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/08-bake-water` into `main`.
