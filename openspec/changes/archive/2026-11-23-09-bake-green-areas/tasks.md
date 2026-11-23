# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/09-bake-green-areas` from `main` after
  `change/08-bake-water` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Green rules

- [x] 2.1 Add the green settings to `bake.toml` from the owner's decision after change
  02 (forest source, land cover level, single trees on or off); verify the bake rejects
  an unknown source.
- [x] 2.2 Implement the sources by kind, the finest-level filter and the per-kind merge
  with the shared polygon path; verify each scenario of the spec with tests.
- [x] 2.3 Implement the single-tree layer or its counted drop; verify both settings.
- [x] 2.4 Add ESA WorldCover with its wording to the attribution table if missing;
  verify that an area with land cover forest carries the credit in its file and notice.

## 3. Format and report

- [x] 3.1 Add `green_areas`, the optional `trees` layer and the tree spacing to writer,
  Python reader, `reader.js` and both dumps; add golden files with a forest clearing and
  a tree layer; verify both readers print their hand-written dumps.
- [x] 3.2 Add the green figures to the report; verify counts add up on every area.

## 4. Viewer

- [x] 4.1 Draw green areas in the drawing order; verify with `node --test` that a golden
  clearing stays open.
- [x] 4.2 Implement the tree rule in the viewer and the Python test implementation;
  verify that both give identical positions and sizes for 100 × 100 cells.
- [x] 4.3 Place trees in forest with the ribbon clearance and draw them instanced; verify
  that two loads give identical positions, and that no tree lies on a golden trail.

## 5. Visual acceptance, green areas

- [x] 5.1 Bake all five areas, run the conformance check, and verify both readers agree.
- [x] 5.2 Shoot every view with all layers, and the views of changes 06 to 08 with their
  layers; verify automatic checks pass and earlier images are unchanged or every
  difference is explained.
- [x] 5.3 Look at every screenshot and judge it against the general checks and all items
  of its area; verify by one row per view in `acceptance.md`.
- [x] 5.4 Fix failures, re-bake and re-shoot until every view passes or is a recorded
  known issue; copy the accepted images to `data/screens/accepted/09/`; verify one image
  per view.
- [x] 5.5 Update `docs/ARCHITECTURE.md` (green layer, tree rule); verify it links only to
  files in git.

## 6. Verification and acceptance

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0.
- [x] 6.2 Complete `acceptance.md`: check results; per area green read, written, dropped,
  areas per kind, overlap, forest source; tree counts drawn per area; conformance and
  regression results; the view table.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; the forest source
  not chosen; tree placement in a reader other than the viewer and the test
  implementation).

## Workflow follow-up

- The owner looks at the same screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-09-bake-green-areas`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/09-bake-green-areas` into `main`.
