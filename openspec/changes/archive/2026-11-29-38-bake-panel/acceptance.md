# Acceptance: 38 bake panel

Measured on this machine (Windows 11, Python 3.14, Edge, the build of this change) on
2026-11-28.

## Base map fetch (task 2.4)

`citybake fetch-basemap` with the shipped `basemap.toml` (Natural Earth 5.1.2) and
`fetch.toml`, no base map before: exit code 0, 7.1 s for the whole command, 10 requests, no
retry. `data/basemap/natural-earth-5.1.2/` holds the ten files and `manifest.json`; every
size equals the manifest's bytes, and every file passed the checks (feature collection,
longitude and latitude in range, geometry types of its kind, a name for every place).
`git status` lists nothing new under `data/`.

| Scale | Kind | File | Bytes | Features |
|---|---|---|---:|---:|
| 50m | land | ne_50m_land.geojson | 1 636 166 | 1 420 |
| 50m | lakes | ne_50m_lakes.geojson | 876 018 | 412 |
| 50m | rivers | ne_50m_rivers_lake_centerlines.geojson | 827 318 | 462 |
| 50m | borders | ne_50m_admin_0_boundary_lines_land.geojson | 760 189 | 390 |
| 50m | places | ne_50m_populated_places_simple.geojson | 850 767 | 1 251 |
| 10m | land | ne_10m_land.geojson | 10 157 965 | 11 |
| 10m | lakes | ne_10m_lakes.geojson | 5 043 554 | 1 355 |
| 10m | rivers | ne_10m_rivers_lake_centerlines.geojson | 7 307 743 | 1 455 |
| 10m | borders | ne_10m_admin_0_boundary_lines_land.geojson | 2 284 669 | 515 |
| 10m | places | ne_10m_populated_places_simple.geojson | 4 932 147 | 7 342 |
| | | all ten | 34 676 536 | |

1:50 million: 4 950 458 bytes; 1:10 million: 29 726 078 bytes.

## Scenarios in the browser (tasks 4.1 to 4.5)

Under `citybake serve` on port 8000 and `python -m http.server` on port 8001, in the
desktop app's browser pane (1600 × 1000) and in headless Edge through the project's
DevTools helper for the pictures. Pictures in `data/screens/38/panel/` (not in git); each
was opened and judged.

| Scenario | How | Result |
|---|---|---|
| Served by the standard server | folder list and `?bake=1` on port 8001 | no bake button (`list-standard-server.png`); `?bake=1` fails with "Baking from the page needs the bake server: run `citybake serve` …" (`panel-standard-server.png`) |
| Served by the bake server | folder list on port 8000 | "Bake an area…" above the folder field (`list-bake-server.png`) |
| Map under the bake server | Tokyo's joined file, `palace-moats`, no `?still=1` | back button (8–72 px), counters (79–456 px), switches (1481–1592 px) at the top, "New area here" at the bottom left (8–109 × 964–992 px): none covers another (`map-bake-server.png`) |
| Map under the standard server | the same on port 8001 | no "New area here"; the picture equals the bake server's apart from the button (`map-standard-server.png`) |
| New area here | the button on the map above | address `?bake=1&anchor=139.750832,35.683856`, the view's own target to the last digit; the panel shows the point and its 100 tiles (`new-area-here.png`) |
| Boston typed | 42.36 and −71.06 typed, saved as `boston-typed` | `data/areas-extra/boston-typed.toml`: `anchor = [-71.06, 42.36]`, `size_m = [10000, 10000]` |
| Default rectangle | the same area | 10 000 × 10 000 m, 100 tiles in 4 chunks |
| GeoJSON polygon pasted | a polygon of four corners in Lisbon, point −9.14, 38.71 | outline drawn, 16 tiles, the point its anchor |
| Test area copied | `areas/tokyo` chosen (read only), "Copy as a new area", saved as `tokyo-wide`, "Tokyo wide", in `data/areas-extra/` | the file holds Tokyo's box, anchor and size under the new name; `areas/tokyo.toml` unchanged (`git status`) |
| Click near the palace | the map at 22.5 km across, a click at a pixel near the palace | the fields hold 35.685766, 139.7516149: the clicked pixel's point within 0.003 m, one pixel being 20.87 m |
| Larger tiles | `bake.tiles.size_m` 1000 → 2000, 10 × 10 km area in point mode | 36 tiles drawn instead of 100 and a wider fetch region; the scenario first said 25, but the outline, 5 km to each side of the anchor, meets six 2 km tiles counted from the anchor each way, as the server's check gives them; the scenario is corrected |
| No base map | `data/basemap/` moved aside; panel on port 8000 (and on a server with an empty data folder, `no-basemap.png`) | "No base map yet" with "Fetch the base map"; the run `fetch-basemap` (11.6 s, exit 0) wrote the ten files, equal by SHA-256 to the first fetch, and the map was drawn right after |
| Margin below twice the reach | `margin_m` 2000 | the check's message on `margin_m` and on `reach_m` (its `[heights]` group opened and marked refused), Start off with "the check refused the run" (`form-changed-refusal.png`) |
| Preset applied and changed | preset `grid`, `chunk` 4, saved as `grid-small` | `mode` marked as the preset's, `chunk` as the form's own; `data/presets/grid-small.toml` holds `mode = "grid"` and `chunk = 4`; removed again from the panel |
| Fetch to be forced | Tokyo with `margin_m` 12 000 | "the newest fetch (2026-11-18.0) does not cover the area" beside the fetch step with a `force` box |
| Set replaced | Tokyo, all steps, output `data/baked` | the check lists `data/baked/tokyo/`, `tokyo.city.parquet` and `tokyo.terrain.parquet`; Start off ("confirm the replacement first") until "replace them" is ticked (`check-replaces.png`); no run of Tokyo was started |
| Run stopped | a bake of Osaka into `data/baked-panel/`, stopped after confirming | "stopped in bake of osaka", the step `stopped`, the steps after it `skipped` (`running-run.png`, `stop-asked.png`, `stopped-run.png`) |
| Joined Kamikōchi with terrain | `bake`, `bake-terrain`, `join` into `data/baked-panel/` (run `20261128-054156-1`: 1.9 s, 35.8 s, 5.7 s, every exit 0) | the panel links `?file=/data/baked-panel/kamikochi.city.parquet&terrain=1`, which draws it on its terrain; the set's index is linked with terrain too |
| Commands of a run | that run reopened | its three commands as `commands.txt` holds them, with a copy button (`finished-run.png`) |
| Run reopened | `?bake=1&run=20261128-054156-1` in a new page | the run with its steps, seconds, exit codes and log |

Found and fixed while checking: a DELETE (a preset's removal) went without
`Content-Type: application/json`, which the server refuses for any change; a run could be
started on the last check during the 300 ms before the next one; the check said a terrain
fetch "is fetched again" when the fetch-terrain step was not chosen.

## Named views under both servers (task 5.3)

`node viewer/tools/shoot.mjs --all` with `--compare` against the newest accepted pictures,
change 28's (`data/screens/accepted/28/plain/` without terrain, `data/screens/accepted/28/`
with terrain on the joined files), headless Edge, 1600 × 1000:

| Run | Server | Terrain | Views | Differing pixels |
|---|---|---|---:|---|
| `38/standard-plain` | `http.server`, port 8001 | no | 49 | 0 in every view |
| `38/bake-plain` | `citybake serve`, port 8000 | no | 49 | 0 in every view |
| `38/standard-terrain` | `http.server`, port 8001 | yes | 49 | 0 in every view |
| `38/bake-terrain` | `citybake serve`, port 8000 | yes | 49 | 0 in every view |

Every view was taken; none failed, no console error. With `?still=1` the page asks no
`/api/info`, so nothing of the panel or its buttons appears under either server.

## Pictures of the panel's states (task 5.4)

`data/screens/38/panel/`, 1600 × 1000, headless Edge; every picture opened and judged.

| Picture | State | Judged |
|---|---|---|
| `no-basemap.png` | a server whose data folder holds no base map | "No base map yet" with the fetch button over an empty map; the form complete, "No area folder of this server is writable" (its only folder is `areas/`) |
| `world.png` | `?bake=1`, no area | the world at 1:50 million: land, lakes, rivers, dashed borders, about 50 places labelled without overlap; "40075 km across · 1:50 million" |
| `city-area-tiles.png` | `areas/tokyo` | the 10 × 10 km outline in red, its 100 tiles, the dashed fetch region 16 × 16 km, Tokyo Bay at 1:10 million; the area read only with "Copy as a new area" |
| `form-changed-refusal.png` | `chunk` 4 and `margin_m` 2000 | `margin_m` and `chunk` marked "changed" with their reset buttons, `margin_m` framed red with the check's message, `[heights]` marked "refused" and opened; the drawing keeps the point and the other area's box |
| `check-replaces.png` | Tokyo, all steps, `data/baked` | the check's figures, the warning line, the fetch covering, the terrain fetch not covering with `force`, the three outputs replaced and "replace them" unticked, Start off ("confirm the replacement first") |
| `running-run.png` | a bake of Osaka into `data/baked-panel` | the run "running" with Stop, the step running, the command and the warning in the log |
| `stop-asked.png` | Stop pressed | "stop the run? Yes, stop / No" |
| `stopped-run.png` | after "Yes, stop" | "stopped in bake of osaka", the step stopped with exit 1 after 1.6 s, `[exit 1 after 1.6 s]` in the log |
| `finished-run.png` | `?bake=1&run=20261128-054156-1` | Kamikōchi's run done (1.9, 35.8, 5.7 s), the joined file and the set each linked plain and "with terrain", the commands open, the log |
| `list-bake-server.png` | folder list under `citybake serve` | "Bake an area…" above the folder field, the list as before |
| `list-standard-server.png` | folder list under `http.server` | no bake row; the list as before |
| `panel-standard-server.png` | `?bake=1` under `http.server` | the error box naming `citybake serve` |
| `map-bake-server.png` | Tokyo `palace-moats`, bake server | "New area here" bottom left, nothing covered |
| `map-standard-server.png` | the same under `http.server` | no button; otherwise the same picture |
| `new-area-here.png` | after "New area here" | the point 35.683856, 139.750832 in the fields, its 100 tiles drawn, the boxes of the other areas |

## Lisbon through the panel alone (task 5.1)

Base map fetched from the panel (run `20261128-054851-1`, 11.6 s). The point pasted as
`https://www.openstreetmap.org/#map=16/38.7110/-9.1390` (read as 38.711, −9.139), the
rectangle set to 2 000 × 2 000 m, saved as `data/areas-extra/lisbon-centre.toml` ("Lisbon, the
centre"), checked (4 km², 4 tiles in 1 chunk), all five steps started:

| Run | Step | Seconds | Exit |
|---|---|---:|---:|
| `20261128-055002-1` | fetch (release 2026-11-18.0) | 126.8 | 0 |
| | fetch-terrain (Mapterhorn, sources `glo30` and `pt`) | 5.3 | 0 |
| | bake | 2.8 | 0 |
| | bake-terrain | 0.6 | 1 |
| | join | skipped | |
| `20261128-055405-1` | join (city only) | 1.1 | 0 |
| `20261128-060233-1` | bake-terrain | 2.3 | 0 |
| | join | 1.1 | 0 |

The first bake-terrain stopped on the elevation source `pt` (Direção-Geral do Território,
Portugal's LiDAR models at 0.5 m), which the table of elevation credits did not hold. On the
owner's word this rule was changed in this change: a source or dataset the credit tables
lack never stops a bake and none of its data is dropped; it is credited from the
provider's own listing (terrain) or by its name (city), and the notice says the table has no
entry for it. `pt` was added to the table with what CC BY 4.0 itself asks (the creator, the
licence with its link, and that the heights were changed); Mapterhorn's listing gives no
wording, kind or datum, and DGT's own pages could not be read: the kind is taken as bare
earth and the datum written as not stated. The run of bake-terrain and join after it ended
with code 0; the panel's link `?file=/data/baked/lisbon-centre.city.parquet&terrain=1` drew
the joined file on its terrain (`glo30` 0 points, `pt` 160 801 points, both credited). The
conformance of the files is part of the final `pytest`.

## Time to the base map (task 5.2)

Headless Edge at 1600 × 1000, three openings each, from the start of the panel (after
`/api/info` answered) until the drawing is asked for (one animation frame before it shows):
the world at 1:50 million 84, 89 and 93 ms; Tokyo's area, whose view needs 1:10 million,
294, 303 and 304 ms, of which loading and preparing the five fine files took 211 to 220 ms.
Far below 2 s: the threshold of 2 000 km stays.

A mistake of the picture script started a run of Osaka with `fetch-terrain` (the step boxes
were clicked while the section was drawn again): its terrain fetch of 2026-11-28 (6 780 099
bytes) was removed again, so Osaka's newest terrain fetch was that of 2026-11-24 as before
(change 39 then fetched it anew on 2026-11-28 for its anchors).

## Checks (tasks 6.1 and 6.2)

Run once on 2026-11-28 after changes 38 and 39 were both applied in this tree (the two
were not committed apart: nothing is committed until the owner asks):

| Check | Exit | Result |
|---|---:|---|
| `ruff format --check` | 0 | 505 files already formatted |
| `ruff check` | 0 | all checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 3 168 passed, 6 skipped |
| `node --test "viewer/**/*.test.mjs"` | 0 | 398 passed |
| `openspec validate 38-bake-panel --strict --no-interactive` | 0 | valid |

A first run, before change 39 was revised, gave six failures, none in this change's code;
after the revision the steps keep their order (`fetch`, `fetch-terrain`, `bake`,
`bake-terrain`, `join`), `testdata/viewer/settings.json` holds it again, and all five checks
exit 0. This change's own tests (`test_basemap`, `test_bake_panel`, `test_viewer_fixture`,
`test_settings_description`, `test_serve`, `test_runs`, and the viewer's area, basemap,
form, point, params and projection tests) all pass.

## Not tested (task 6.3)

- Linux, and any machine other than this one.
- Any browser other than Edge (headless and the desktop app's pane); a phone or any screen
  narrower than 1 000 px.
- The base map of another source or version than Natural Earth 5.1.2.
- A run stopped from the panel while a set is being moved into place.
- Two pages driving the same server at once; a server reached from another machine (it
  listens on 127.0.0.1 only).
- An area crossing the antimeridian or near a pole drawn on the base map.
