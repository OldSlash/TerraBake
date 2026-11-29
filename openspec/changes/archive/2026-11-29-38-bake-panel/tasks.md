# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/38-bake-panel` from `lean-bake` after change 37 is merged
  into it; verify `git log -1` shows the tip of `lean-bake`, that `citybake serve --help`
  runs, and that `git status` lists nothing changed besides the OpenSpec change not yet
  committed.

## 2. Base map

- [x] 2.1 Add `basemap.toml` and its checks (`basemap` delta, "Base map settings"); verify
  tests that the shipped file is accepted and that a missing key, an unknown key and an
  unknown scale are refused before any request.
- [x] 2.2 Add `citybake fetch-basemap`: the files into a partial folder, the checks of every
  file, the manifest, the rename, the retries of `fetch.toml` and the User-Agent; verify
  tests against a local HTTP server of the test serving small GeoJSON files, for the
  scenarios "First fetch", "Network error on the last file", "Second run", "Manifest of a
  fetch" and "Wrong file".
- [x] 2.3 Add `/api/basemap` and the run of the single step `fetch-basemap` to the server;
  verify a test for the scenario "No base map yet" against the local test server.
- [x] 2.4 Fetch the base map from the network with the shipped settings; verify the folder
  holds the ten files with the sizes the manifest gives, that `git status` lists nothing
  new, and record the bytes and seconds in `acceptance.md`; describe the base map, its
  command and its settings in `docs/ARCHITECTURE.md`.

## 3. Pure modules of the viewer

- [x] 3.1 Add the point parser and formatter (design decision 6); verify Node tests for
  every scenario of "Point by latitude and longitude", "Point pasted", "Pasted text that is
  not a point" and "Point shown back", and for both hemisphere letters in either order.
- [x] 3.2 Add the inverse transverse Mercator to `viewer/projection.js`; verify Node tests
  that it agrees with the bake's inverse within 1 mm at the corners of Tokyo's box (fixed
  numbers from `citybake.projection`) and that forward then inverse returns the point.
- [x] 3.3 Add the form model (design decision 5); verify Node tests on the description and
  values of the shipped files for the scenarios "Class heights", "Margin changed and reset",
  "Every road class" and "Preset applied and changed", and that an untouched form asks for
  no change at all.
- [x] 3.4 Add the base map module (design decision 3): Web Mercator both ways, the scale
  for a view, culling, the click's point and the labels kept; verify Node tests that a click
  returns its point within one pixel at three zooms, that the scale switches at the
  threshold, and that no two kept labels overlap on a fixed set of places.
- [x] 3.5 Add `bake`, `area`, `anchor` and `run` to `viewer/params.js`; verify Node tests
  that each address of "Addresses of the panel" parses and is written back unchanged.

## 4. The panel on the page

- [x] 4.1 Add the panel mode, the check of `/api/info`, the bake button on the folder list,
  "New area here" on a map, and nothing of them with `?still=1` or under another server;
  verify in the browser under both servers the scenarios "Served by the standard server",
  "Served by the bake server", "Map under the bake server" and "Map under the standard
  server", with a picture of each opened and judged.
- [x] 4.2 Add the area section: point fields, paste field, shown point and check link, the
  outline forms, saving and copying areas; verify in the browser "Boston typed", "Default
  rectangle", "GeoJSON polygon pasted" and "Test area copied", reading the area files
  written.
- [x] 4.3 Add the base map drawing with the area, its tiles, its fetch region and the other
  areas from the check (design decision 8); verify in the browser "Click near the palace",
  "Larger tiles" and "No base map", with a picture of each opened and judged.
- [x] 4.4 Add the settings form and the presets; verify in the browser "Margin below twice
  the reach" and "Preset applied and changed", reading the preset file written.
- [x] 4.5 Add the check, the run, its following, the stop, the outputs and the list of runs;
  verify in the browser "Fetch to be forced", "Set replaced", "Run stopped", "Joined
  Kamikōchi with terrain", "Commands of a run" and "Run reopened"; describe the panel and its
  modules in `docs/ARCHITECTURE.md`.

## 5. Use on real data

- [x] 5.1 Through the panel alone: fetch the base map; make an area of 2 × 2 km in central
  Lisbon by pasting a link of openstreetmap.org; check it; run all five steps; open the
  joined file with its terrain from the panel's link; verify every step ended with code 0,
  the files pass the conformance tests, and record the seconds of every step in
  `acceptance.md`.
- [x] 5.2 Measure on this machine the time from opening the panel to the base map drawn,
  with the coarse files and with the fine ones; record both in `acceptance.md`, and move the
  threshold of design decision 2 if the fine files take more than 2 s.
- [x] 5.3 Shoot every named view with `--compare` against the newest accepted pictures, once
  with the page served by `http.server` and once by `citybake serve`; verify no pixel
  differs in either, and record the results and every view not taken in `acceptance.md`.
- [x] 5.4 Take a picture of each state of the panel (no base map, the world, a city with an
  area and its tiles, the form with changed values and a refusal, a check with outputs to
  replace, a running run, a finished run with its links) into `data/screens/38/panel/`; open
  every picture and judge it, one row per picture in `acceptance.md`.
- [x] 5.5 Add `citybake fetch-basemap` and the panel to the commands that `AGENTS.md` points
  to; verify the commands run as written.

## 6. Verification

- [x] 6.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 6.2 Verify `openspec validate 38-bake-panel --strict --no-interactive` passes.
- [x] 6.3 List in `acceptance.md` what was not tested (at least: Linux; any browser other
  than the one used; a phone; the base map of another source or version; a run stopped from
  the panel during the move of a set into place).

## Workflow follow-up

- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/38-bake-panel` into `lean-bake`.
