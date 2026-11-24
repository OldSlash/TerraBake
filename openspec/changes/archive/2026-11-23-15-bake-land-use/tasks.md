# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/15-bake-land-use` from `main` after
  `change/14-bake-walls` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Format

- [x] 2.1 Add the layer code 8 `land_use` and its kind table to the schema, the writer, the
  Python reader, `reader.js` and both dumps; verify with tests in Python and under Node the
  scenarios "Cemetery read back" and "Land use in the dump".
- [x] 2.2 Add land use polygons of several kinds, one with a hole and one of kind 0, to the
  golden files and write their dumps by hand; verify both readers print the hand-written
  dumps.

## 3. Bake

- [x] 3.1 Add a land use tolerance to `bake.toml` with its check; verify a test refuses a
  negative tolerance.
- [x] 3.2 Write the layer module reading `land_use`, `land` and `infrastructure` with the kind
  tables; register it; verify the scenarios "Pitch in a school", "Unknown subtype", "Park
  skipped" and "Parking lot" on synthetic raw rows.
- [x] 3.3 Repair, clip, merge, split and simplify per kind with credits to every input;
  verify "Two touching schools" and "Merge fails" (with a forced geometry error).
- [x] 3.4 Add the land use figures to the report; verify "Land use accounted for" on a
  fixture.
- [x] 3.5 Describe the layer in the bake and format sections of `docs/ARCHITECTURE.md` and add
  the decisions to its table; verify it links only to files in git.

## 4. Viewer

- [x] 4.1 Draw land use in two meshes by the kind colour table and the drawing order; verify
  with `node --test` on golden polygons that the scenarios "Pitch in a park" and "School
  under a park" give the stated order.
- [x] 4.2 Leave template trees off surface kinds; verify with `node --test` "Playground in
  forest" on a golden forest with a playground.
- [x] 4.3 Update the viewer section of `docs/ARCHITECTURE.md`; verify it links only to files
  in git.

## 5. Views and pictures

- [x] 5.1 Add the view `aoyama` (Tokyo, landmark Aoyama Cemetery) to `tools/find_views.py`;
  run it; verify `pytest tests/test_views.py` passes.
- [x] 5.2 Bake all five areas; verify the conformance check on every file, and record per area
  the land use written per kind, its area per kind and the file size against change 14.
- [x] 5.3 Shoot every view, and every view with `?layers=` naming every layer but
  `land_use`; verify the automatic checks pass and that the second set differs from
  `data/screens/accepted/14/` only where trees left surface kinds, each difference
  explained in `acceptance.md`.
- [x] 5.4 Look at every screenshot and judge it against the general checks, the existing items
  and the land use items; verify one row per view in `acceptance.md`.
- [x] 5.5 Change colours or the drawing order only where pictures ask for it, re-shoot until
  every view passes or is a recorded known issue; copy the accepted images to
  `data/screens/accepted/15/`; verify one image per view; record the draw calls of the
  Tokyo and Osaka overviews against change 14.

## 6. Verification

- [x] 6.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 6.2 List in `acceptance.md` what was not tested (at least: Linux; the land use subtypes
  absent from the five areas; Bangkok, Kamikōchi and Boston judged only by the general
  checks).

## Workflow follow-up

- The owner looks at the screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/15-bake-land-use` into `main`.
