# Acceptance: 22 viewer folder browser

Checked on 2026-11-24 on the owner's Windows 11 machine, branch
`change/22-viewer-folder-browser` from `main` at `4f067a8`, in the desktop app's
browser pane (Chromium, 800 × 600) on `python -m http.server 8000 --bind 127.0.0.1` at
the repository root, with the city files of release `2026-11-18.0` in `data/baked/`.

## Folder listing and links (tasks 2.1 to 2.3)

`viewer/folders.test.mjs` (15 tests) and the new `?dir=` test in
`viewer/params.test.mjs` pass under `node --test "viewer/**/*.test.mjs"`: listing text in
the form Python 3.14.4's `http.server` writes, names with spaces, links that are dropped
(full, protocol-relative, query, anchor, `../`, `./`, from the server's root, in a
subfolder, `mailto:`, non-`<a>` tags), single-quoted, escaped, upper-case and repeated
links, the parent and folder of every form of link, the addresses read back through
`URLSearchParams`, and every case of `viewer/settings.json`.

## List page (task 3.1)

| Scenario | Seen |
|---|---|
| Default folder | `viewer/index.html` without parameters: field `../data/baked/`, up link `?dir=../data/`, the eight maps of `data/baked/` (bangkok, bay-coast, boston, danang, kamikochi, kobe, osaka, tokyo) with sizes 4.1, 9.5, 3.1, 2.0, 0.3, 2.0, 6.0 and 5.4 MiB, "with terrain" on the six with a terrain file (not bay-coast, danang); counters, legend, class panel and "ⓘ" hidden; mark `list` |
| Default folder changed | `{"default_dir": "../data/raw"}`: the page lists `../data/raw/` (field and list) |
| No settings file | file removed: the page lists `../data/baked/` with its eight maps |
| Broken settings file | `{"default_dir": 5}`: error "default_dir in viewer/settings.json must be a folder link, a string that is not empty (got 5)", mark `failed`; the file was restored after |
| Another folder | `?dir=../data/`: nine folders, links `?dir=../data/<name>/`, up link `?dir=../` |
| Link to another folder | `../data/raw` typed into the field and Enter: address `?dir=../data/raw` as typed, field `../data/raw/`, its nine folders listed |
| Choosing a map | click on `tokyo`: address `?file=../data/baked/tokyo.city.parquet`, Tokyo drawn, mark `ready`; the browser's back button returned to the list |
| Choosing a map with terrain | "with terrain" of `boston`: address `?file=../data/baked/boston.city.parquet&terrain=1`, drawn on `../data/baked/boston.terrain.parquet` |
| Missing folder | `?dir=../no-such-folder/`: error "cannot read the folder ../no-such-folder/: HTTP 404", mark `failed`, the field still shown |
| Folder without maps | an empty folder `data/empty-check/` (removed after): "No city files in this folder. Bake one with citybake bake <area>.", up link only, mark `list` |
| File dropped onto the list | a drop event carrying `kamikochi.city.parquet` (built in the page from the served file, since a real drag cannot be driven here): list hidden, file drawn, mark `ready` |
| No host in links | no link on the lists of `../data/baked/` and `../data/` holds `//`, a host or a port |

Console: only the errors the checks provoked (the 404 of the missing folder, the 404 of
the removed settings file, the broken setting).

## Repository served under a path (task 3.2)

`python -m http.server 8001 --bind 127.0.0.1 --directory ..` (the folder holding the
repository): `http://localhost:8001/3DMap/viewer/index.html` listed the same eight maps
with relative links; "with terrain" of `kamikochi` opened and drew it on its terrain file.
Server stopped after.

## Another server (task 3.3)

A second server on port 8002 serving `data/`: Python's `SimpleHTTPRequestHandler` with
`Access-Control-Allow-Origin: *` added (a script outside the repository), then plain
`python -m http.server`, then nothing. The viewer page stayed on `localhost:8000`.

| Scenario | Seen |
|---|---|
| Server that lets the page read | `?dir=http://127.0.0.1:8002/baked/`: the eight maps with full links and their sizes; up link `?dir=http://127.0.0.1:8002/` |
| Map on another server | `boston` drawn from `http://127.0.0.1:8002/baked/boston.city.parquet`; "with terrain" of `kamikochi` drawn on `http://127.0.0.1:8002/baked/kamikochi.terrain.parquet` |
| Back from a map on another server | "← Maps" from Boston: `?dir=http://127.0.0.1:8002/baked/`, the list shown |
| Server that refuses | plain `http.server`: "cannot read the folder http://127.0.0.1:8002/baked/: the server refused the read or could not be reached", mark `failed` |
| Server that cannot be reached | no server on 8002: the same error, mark `failed` |

The sizes were readable across servers: the `HEAD` answers' `Content-Length` reached the
page with no header beyond `Access-Control-Allow-Origin`.

A map opened in a tab that was not in front stayed `loading` until the tab was fronted:
the browser does not run animation frames for background tabs, and the ready mark waits
for the first frame. This is the viewer's behaviour before this change too.

## Back to the list (task 4.1)

| Scenario | Seen |
|---|---|
| Back by the button | Tokyo from `?file=../data/baked/tokyo.city.parquet&terrain=1&markings=1`, "← Maps": address `?dir=../data/baked/` only, the list shown |
| Back by the Escape key | Boston with terrain, Escape: `?dir=../data/baked/` |
| Back from a dropped file | the dropped Kamikōchi file, "← Maps": `viewer/index.html` without parameters, the default folder listed |
| Button beside the counters | button box x 8 to 72, y 8 to 36; counters x 79 to 449, y 8 to 34; no overlap; the legend's place (top 40 px) below both |
| `?still=1` | Tokyo `palace-moats`: no button (`display: none`), counters at x 8, y 8, no inline `left`, as on `main` |

## The list page and the button as seen

The list is a white panel at the top left (at most 760 px wide) on the map's blue-grey
background: a "Folder" field with the link and an "Open" button, then one row per entry
with thin rules between them, blue links, the size in grey after each map and a small
"with terrain" link, and a grey line "Or drop a city file onto the page." at the bottom.
On a map the "← Maps" button sits in the top-left corner in the counters' white style,
the counters to its right, the "Roads and rail" panel and "ⓘ" where they were.

## Screenshots (task 5.1)

`node viewer/tools/shoot.mjs --all --run 22/plain --compare data/screens/accepted/19/plain`
(headless Edge or Chrome, 1600 × 1000, `?still=1`): 41 views, every one `ready` with
the automatic checks passed (not blank, credit strip filled, no difference on a repeated
shot). 40 views equal their accepted image above the credit strip. The 41st,
`kamikochi-slope-road`, failed only because `19/plain` has no image of it (the view came
with change 21, which accepted it with terrain only); it was shot once with `main`'s
viewer files (`viewer/index.html`, `main.js`, `params.js` put back for the shot and
restored after) and once with this change, and `--compare` found no differing pixel.

| Area | Views | Equal to the accepted image |
|---|---|---|
| Bangkok | overview, river-bridges, rama8-bridge, elevated-rail, markings, expressway, canals, old-town | all 8 |
| Tokyo | overview, palace-moats, tokyo-station, shuto-expressway, marunouchi-towers, chidorigafuchi-portal, hama-rikyu-expressway, palace-walls, aoyama, dense-houses, markings | all 11 |
| Osaka | overview, nakanoshima, castle-moats, dotonbori, castle-walls, minatomachi, yodogawa-portal, nakanoshima-line, west-waterfront, markings | all 10 |
| Kamikōchi | overview, kappa-bridge, taisho-pond, forest-trails, streams, slope-road | all 6 (slope-road against `main`'s shot) |
| Boston | overview, financial-district, boston-common, charles-river, back-bay, markings | all 6 |

Looked at `tokyo-palace-moats` and `kamikochi-slope-road`: no button, the counters in
the top-left corner and the credit strip at the bottom as before. The other pictures were
judged by the pixel comparison alone, since this change draws nothing new in them.

## Checks (task 5.2)

| Check | Result |
|---|---|
| `ruff format --check` | exit 0, 277 files already formatted |
| `ruff check` | exit 0, all checks passed |
| `pyright` | exit 0, 0 errors, 0 warnings |
| `pytest` | exit 0, 654 passed in 65 s (conformance on every file in `data/baked/` included) |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 166 passed |

## Not tested

- Linux; only Windows 11.
- Static servers other than Python's `http.server` (nginx, Apache, object stores and
  their own listing pages); the listing reader was tested on other link forms only in
  unit tests.
- A server on another machine: the second server ran on this one, on another port.
- Browsers other than the desktop app's Chromium pane and the installed Edge or Chrome
  of the screenshot tool.
- A real drag of a file from the desktop: the drop was a drop event built in the page.
- Folder and file names with characters other than spaces that need quoting, apart from
  the unit tests (`&`, `+`, `%`, `?`, `#`).
- Shots with `--terrain` and `--markings`: the button is never drawn in screenshot mode,
  and the plain views were the check.
- A folder holding thousands of maps (one `HEAD` request each).
