# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/40-terrain-spacing` from the base branch `AGENTS.md`
  names; verify `git log -1` shows the base's tip and `git status` lists nothing changed
  besides the OpenSpec changes not yet committed.
- [x] 1.2 Copy the sets, joined files and terrain files of the five test areas and Kobe from
  `data/baked/` to `data/baked-before/40-terrain-spacing/`, and move `data/baked/grid/` to
  `data/baked-before/40-terrain-spacing/grid/`; verify the copies with
  `tools/compare_bakes.py`.
- [x] 1.3 Record in `acceptance.md`, per area with a Mapterhorn terrain fetch, the zooms of
  its stored tiles and the finest resolution its coverage lists, from the newest manifest.

## 2. Settings

- [x] 2.1 In the Mapterhorn provider of `terrain.toml` replace `zoom = 15` by
  `max_zoom = 16`, keep `min_zoom = 12`, and say in comments what `max_zoom` is, that the
  fetch chooses the zoom when `zoom` is left out, and that `zoom` sets it by hand.
- [x] 2.2 In `src/citybake_cli/terrain_settings.py` make `zoom` optional and add the optional
  `max_zoom` (each whole, from `min_zoom` to 22), refuse a provider with neither, naming
  both keys, and write the keys given in the provider's dictionary; tests for the shipped
  file, a file with `zoom` and no `max_zoom` (read as before), a file with both, neither,
  and `min_zoom` above either.
- [x] 2.3 Extend the help of `grid.cell_m` in the settings description to say that the
  terrain fetch gives a recommended spacing per area and that a finer spacing is warned
  about, never refused; test that the description still passes the bound checks.

## 3. Zoom and recommendation

- [x] 3.1 Add pure functions, with no file or network access, to the `citybake` library: the
  pixel of a zoom at a latitude for a tile size (cosine from `citybake.ieeemath`), the
  latitude of a box nearest the equator, the zoom chosen from `cell_m`, the finest
  resolution, `min_zoom` and `max_zoom`, and the recommended spacing for a data resolution
  and a tile edge; tests with the scenarios of the `terrain-fetch` delta (Boston 5 m → 15,
  1 m → 16; Bangkok 5 m → 13; Boston 1 m, Lisbon 1 m, Bangkok 40 m, Osaka 5 m) and a test
  that the zoom at an exact boundary does not depend on `math.cos`.
- [x] 3.2 In `src/citybake_cli/terrain_fetch.py`, when the provider gives no `zoom`, choose
  Mapterhorn's zoom after reading the coverage index, else take `zoom`; start the walk to
  coarser tiles there; write into the manifest and print the zoom asked for, whether it was
  set by hand, and the rule's zoom where `max_zoom` is given; tests with the synthetic
  coverage index and tile server of the existing fetch tests (Bangkok-like coverage: chosen
  13, stored 12; Boston-like with `zoom = 15` at 1 m: asked 15 by hand, rule 16).
- [x] 3.3 Work out the data resolution and the recommended spacing (Mapterhorn: sources of
  the coverage over the region, pixel of `max_zoom`; GSI: levels with a stored tile, pixel
  of the level's zoom, resolution from the table of elevation sources), write both with the
  source into the manifest, and print one line per area; tests for each scenario of
  "Recommended spacing".
- [x] 3.4 Fetch an area again when its same-day Mapterhorn fetch asked for a coarser zoom
  than the current settings give, taking the finest zoom of the stored tiles for a manifest
  without a recorded zoom; tests for "Spacing made finer after a fetch" and for an old
  manifest.

## 4. Terrain bake

- [x] 4.1 In the terrain bake, per source that gave grid points, keep its resolution and the
  coarsest pixel of the tiles its points were sampled from (at the latitude of the terrain
  tile nearest the equator), and per Mapterhorn area whether a fetch now with the current
  settings would ask for a finer zoom than its tiles hold, and whether `zoom` is set by
  hand with the rule's zoom.
- [x] 4.2 Print one warning line per source coarser than `cell_m` to standard error, naming
  `citybake fetch-terrain <area> --force` where a new fetch would help, or the hand zoom and
  the rule's zoom where `zoom` is set by hand, and write
  `finer_than_data` into the terrain report of an area, of a set and of a joined file; the
  report says the rule that gives a Mapterhorn point its source.
- [x] 4.3 Tests: the three scenarios of "Spacing finer than the data warned", "One metre
  after a fetch for five", "Zoom set by hand", the report entry read back, and a test that a bake with and
  without a warning writes the same terrain files, notices and index bytes.

## 5. Check and panel

- [x] 5.1 In the check of a run (`src/citybake_cli/serve.py`, `src/citybake_cli/runs.py`)
  give per area the recommended spacing for the run's tile edge, its source and resolution,
  whether `cell_m` is finer, or that there is no terrain fetch yet; per Mapterhorn area the
  zoom the run would fetch at, whether set by hand, and the rule's zoom; and say that the
  `fetch-terrain` step needs `force` when the fetch asked for a coarser zoom than the run's
  settings give; tests for the scenarios of the `bake-server` delta.
- [x] 5.2 In `viewer/form.js` and `viewer/panel.js` show the recommendation per area beside
  `terrain.grid.cell_m` with a control that takes it, mark the field when it is finer than
  an area's recommendation without holding back the start, and show beside the terrain
  fetch step the zoom of the run (a hand zoom with the rule's) and the forced fetch; node tests for the form's part and Python tests of the panel's
  answers for the scenarios of the `bake-panel` delta.
- [x] 5.3 In the browser, with `citybake serve`: check a run of Boston and Bangkok, take
  Boston's recommendation, see Bangkok's mark and the forced terrain fetch, then set
  `zoom = 15` in the providers' text and see the hand zoom beside the rule's; record what
  was seen in `acceptance.md`.

## 6. Documents

- [x] 6.1 Update `docs/terrain.md` (the terrain fetch's zoom choice and the hand `zoom`,
  what the manifest records, the recommendation, the warning and `finer_than_data`) and
  `docs/configuration.md` (`max_zoom` in the terrain settings).
- [x] 6.2 Update the command and data documents `AGENTS.md` lists for `zoom` and
  `max_zoom`, the zoom and recommendation lines of `fetch-terrain` and the warning of
  `bake-terrain`.

## 7. Real data

- [x] 7.1 With the existing terrain fetches, bake the terrain of the five test areas, Kobe
  and the grid strips again (point sets and grid strips, as before the change); verify with
  `tools/compare_bakes.py` that every terrain tile, joined terrain file, terrain notice and
  index equals its copy of task 1.2 byte for byte, and that the reports differ only in
  `finer_than_data` and the provider's settings; record both results in `acceptance.md`.
- [x] 7.2 Fetch the terrain of Boston and Bangkok again with the shipped settings and
  `--force`; verify the zooms asked for (15 and 13, chosen), the zooms of the stored tiles
  (15 and 12) and the recommendations (1 m from `us1lb`, 40 m from `glo30`), and compare
  each stored tile's SHA-256 with the fetch of task 1.3, naming Mapterhorn's version if it
  changed. Then fetch Boston once more with the provider settings from before this change
  (`zoom = 15`, no `max_zoom`) and verify that it asks for zoom 15 set by hand and stores
  the same tiles as the shipped fetch.
- [x] 7.3 Record in `acceptance.md` the warning lines of the shipped bake: Bangkok names
  `glo30`; Tokyo, Osaka and Kamikōchi name `gsi-dem10b`; Boston names none.
- [x] 7.4 Set `cell_m` to 1 m, fetch Boston's terrain (fetched again at zoom 16 without
  `--force`), bake its city and terrain into `--baked-dir data/baked-1m` and join; verify no
  warning, the recommendation met, and the conformance check and the seam checks on the set.
- [x] 7.5 Shoot Boston's named views with terrain on the 1 m set and joined file (with
  `&terrainstep=` where the full grid is too heavy for the viewer, and the step named) and on
  the shipped bake; open every PNG, judge it against the `visual-acceptance` spec, and fill
  one row per view in `acceptance.md`, naming every view not taken.

## 8. Verification

- [x] 8.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`, `pyright`,
  `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the
  results in `acceptance.md`.
- [x] 8.2 Verify `openspec validate 40-terrain-spacing --strict --no-interactive` passes.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; any machine other than
  this one; a spacing finer than 1 m; a spacing of 1 m in a GSI area; an area whose region
  crosses the equator; a Mapterhorn area whose finest source covers only part of a zoom-12
  tile; Mapterhorn at zoom 17).

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/40-terrain-spacing/` and
  `data/baked-1m/` are removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/40-terrain-spacing` into the base branch.
