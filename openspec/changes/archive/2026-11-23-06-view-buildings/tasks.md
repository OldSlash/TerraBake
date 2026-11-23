# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/06-view-buildings` from `main` after
  `change/05-bake-buildings` is merged; verify `git log -1` shows the `main` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.

## 2. Page and loading

- [x] 2.1 Copy three.js 0.187.0 (`three.module.js`, `MapControls.js`) into
  `viewer/vendor/three/` with its licence and `source.json`; verify the vendored licence
  test passes.
- [x] 2.2 Write `viewer/index.html` and `viewer/main.js` with the import map, file
  loading by `?file=` and by drop, and errors shown on the page; verify with a damaged
  golden file that the page shows the reader's error.
- [x] 2.3 Add the overlay: credit line, licence link, SHA-256 of the file, frame rate,
  draw calls, triangles, uploaded bytes; verify on a golden file that the hash shown
  equals `sha256sum` of the file.

## 3. Drawing buildings

- [x] 3.1 Build the meshes per block: walls, roofs with holes, ground plane, one indexed
  geometry per block, flat shading; verify with `node --test` that a golden building with
  a hole gives the expected triangle count and an open hole.
- [x] 3.2 Add the default colouring and `?colour=height-source` with a legend; verify on
  the height-source golden file that each source gets its colour.
- [x] 3.3 Add the drawing order for flat layers and near and far planes from camera
  distance; verify by looking at the ground from 10 km and 100 m on Tokyo that nothing
  flickers.

## 4. Moving and addressing

- [x] 4.1 Add `MapControls` and keyboard flight; verify by hand in a browser window
  that pan, zoom, tilt and W, A, S, D, Q, E work.
- [x] 4.2 Add `?view=`, `?cam=`, `?layers=` and the ready mark; verify with
  `node --test` on the parameter parsing and by opening an unknown view.
- [x] 4.3 Find every landmark in the fetched data with DuckDB, by name, and write
  `viewer/views.json`; add the test that every target lies in its box and names a found
  landmark; verify it passes and record every replaced landmark.

## 5. Screenshot tool

- [x] 5.1 Write the PNG decoder and the blank, credit-strip and pixel-diff checks, with
  tests on stored small PNG files; verify with `node --test "viewer/**/*.test.mjs"`.
- [x] 5.2 Write `viewer/tools/shoot.mjs`: browser discovery, headless start, DevTools
  connection, viewport, navigation, ready wait, screenshot, console capture, renderer
  record, the software-renderer retry, `--all`, `--area`, `--view`, `--layers`; verify by
  shooting one Tokyo view twice and getting identical pixels.
- [x] 5.3 Add the regression mode that compares against a folder of accepted images;
  verify it reports zero differences for the same run and a count for an altered image.

## 6. Visual acceptance, buildings

- [x] 6.1 Bake all five areas and run the conformance check; verify both readers agree.
- [x] 6.2 Serve the repository and run `node viewer/tools/shoot.mjs --all` with
  buildings only, and again with `?colour=height-source`; verify every view is shot,
  passes the automatic checks, and that `shots.json` lists no console errors.
- [x] 6.3 Look at every screenshot and judge it against the general checks and the
  building items of its area; verify by filling one row per view in `acceptance.md`.
- [x] 6.4 Fix every failure found, re-bake and re-shoot until every view passes or is
  recorded as a known issue for the owner; verify the final table.
- [x] 6.5 Copy the accepted screenshots into `data/screens/accepted/06/` for later
  regression; verify the folder holds one image per view.

## 7. Documents

- [x] 7.1 Update `docs/ARCHITECTURE.md` (the viewer as a separate part, its parameters,
  the screenshot tool, the visual acceptance) and the commands in `AGENTS.md`; verify the
  commands run as written and the text links only to files in git.

## 8. Verification and acceptance

- [x] 8.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0.
- [x] 8.2 Complete `acceptance.md`: check results, conformance results, the renderer
  used, the table of every view, the counters of the heaviest area.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; Firefox; a
  windowed browser for every view; other screen sizes and pixel ratios).

## Workflow follow-up

- The owner looks at the same screenshots before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-06-view-buildings`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/06-view-buildings` into `main`.
