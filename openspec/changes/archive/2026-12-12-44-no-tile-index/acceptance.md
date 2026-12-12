# Acceptance: 44 no tile index

Measured on this machine (Windows 11, Python 3.14, Node 24, Edge, 8 workers), Overture
release 2026-11-18.0, terrain fetched 2026-11-28 (GSI) and Mapterhorn for Boston and Bangkok.

## Branch and the files before (tasks 1.1 and 1.2)

`change/44-no-tile-index` was created from `main` (668315d). Before the code changed, the
point sets of the five test areas and Kobe with their terrain, their joined files, and the
grid strips of the grid test (`data/grid-test/bake-grid.toml`, areas in
`data/grid-test/areas`) were baked into `data/baked-before/44-no-tile-index/`.

## Both tile modes compared (task 5.1)

The same sequence was baked with the code of this change into
`data/baked-after/44-no-tile-index/`: `bake --all --ids --workers 8`, Kobe likewise,
`bake-terrain --all`, `join --all --ids`, then the grid bake and grid terrain bake of the
grid test. `tools/compare_bakes.py data/baked-before/44-no-tile-index
data/baked-after/44-no-tile-index` lists 53 differences; every other file has the same
SHA-256: all 600 point-set city tiles, side files, id files and terrain tiles, the 19 city and
19 terrain tiles with their side files in strips 135 and 139, and the six joined city files,
id files and joined terrain files. The 53 differences, each read:

| Files | What differs |
|---|---|
| `<area>/index.json` (6), `grid/135/index.json`, `grid/139/index.json` | only before |
| `<area>/set.json` (6), `grid/set.json` | only after |
| `grid/<strip>/NOTICE.txt`, `grid/<strip>/terrain.NOTICE.txt` (4) | only before: the strips hold no notice |
| `grid/NOTICE.txt`, `grid/terrain.NOTICE.txt` | only after: one notice each for the grid |
| `<area>/NOTICE.txt` (6) | the sentence naming `index.json` now names `set.json` |
| `<area>.NOTICE.txt` (6) | "listed in `<area>/index.json` (SHA-256 …)" is now "in `<area>/`" |
| `<area>.report.json` (6) | `joined_from.index` and `index_sha256` gone, `joined_from.folder` added |
| `<area>.terrain.report.json` (6) | `from.index_sha256` gone |
| `<area>/terrain.report.json` (6) | `tiles_in_folder` gone |
| `grid/<strip>/terrain.report.json` (2) | `tiles_in_folder` gone; strip 135's point counts now cover the tiles of the area baked last (201 001 points) instead of every terrain tile of the strip (361 802), as `docs/terrain.md` says |

The point sets' `report.json` and the grid's `<area>.report.json` are equal without the run's
figures. Result: only the set files, the notices and the named report fields differ.

## Sizes (task 5.2)

Bytes on disk, every file of the set folder (tiles, side and id files, terrain tiles,
notices, reports, and `index.json` before or `set.json` after):

| Area | Set folder before | `index.json` | Set folder after | `set.json` | `set.json` of the folder |
|---|---:|---:|---:|---:|---:|
| Bangkok | 23 892 738 | 147 871 | 23 748 598 | 3 802 | 0.016 % |
| Tokyo | 30 292 226 | 167 171 | 30 129 890 | 4 898 | 0.016 % |
| Osaka | 32 297 875 | 164 202 | 32 137 948 | 4 342 | 0.014 % |
| Kamikōchi | 6 397 331 | 132 155 | 6 269 973 | 4 861 | 0.078 % |
| Boston | 18 075 786 | 161 289 | 17 918 939 | 4 510 | 0.025 % |
| The five | 110 955 956 | 772 688 | 110 205 348 | 22 413 | 0.020 % |
| Kobe (not a test area) | 13 202 632 | 159 241 | 13 048 783 | 5 454 | 0.042 % |

The proposal's figures (folder bytes and `index.json`) are those of the before column, give
or take 6 bytes of a notice. `set.json` is 3.8 to 5.5 KB, under the proposal's estimate of at
most about 6.4 KB; its size depends on the datasets and terrain sources named, not on the 100
tiles. Each set folder is 0.50 to 1.99 % smaller (the five: −750 608 B, −0.68 %), the index's
bytes less those of `set.json`. City and terrain files: 0 bytes.

Grid folder (strips 135 and 139, 19 tiles): 2 284 448 → 2 235 648 B. Before, two indexes
(40 444 B) and four strip notices (15 687 B); after, one `set.json` (2 442 B), one
`NOTICE.txt` (2 297 B) and one `terrain.NOTICE.txt` (2 668 B).

## Viewer, runs and tools (tasks 4.1 and 4.2)

The new bake was copied into `data/baked/` (the Kobe set left there from an older bake was
moved to `data/baked-before/44-no-tile-index/stale-data-baked/`). In a headless Edge, each of
these opened with the ready mark, no console error, from `python -m http.server` and from
`citybake serve`:

| URL (`viewer/index.html?…`) | Tiles loaded | Both servers |
|---|---|---|
| `file=/data/baked/tokyo/set.json&view=palace-moats` | 100 | ready |
| `file=/data/baked/grid/set.json&strip=139&cam=139.76,35.688,2500,315,45&tiles=1` | 10 | ready |
| `file=/data/baked/grid/set.json&strip=135&cam=135.526,34.686,2500,315,45&terrain=1` | 5 city, 5 terrain | ready |

The strip 139 picture is pixel-identical to the viewer of `main` opening
`grid/139/index.json` of the bake before. A run started through `citybake serve`
(`POST /api/runs`, Kamikōchi, step bake, output folder `data/baked-44-panel`) ended done in
2.2 s with the output `data/baked-44-panel/kamikochi/set.json`; the panel (`?bake=1&run=…`)
showed the link `?file=/data/baked-44-panel/kamikochi/set.json`, which drew the set's 100
tiles. The folder was removed afterwards.

## Views (task 5.3)

Every named view of the five test areas was shot on the tile sets (`--set`), without and with
terrain (`--set --terrain`): with the viewer of `main` on the sets before (served from a copy
of `main`'s `viewer/` beside `data/baked-before/44-no-tile-index/`, runs `44-before-set` and
`44-before-set-terrain`) and with this change's viewer on the sets after
(`data/screens/44-after-set/` and `44-after-set-terrain/`, `--compare` against the before
runs). All 104 shots are ready, not blank, the same after a reload, without console errors,
and every PNG has the same bytes as its picture from before (0 pixels differ).
`shots.json` names each view's `/data/baked/<area>/set.json` with its SHA-256 and 100 tiles
loaded, and with terrain 100 terrain tiles. Every picture was opened and judged against the
`visual-acceptance` general checks (something drawn, no text over the map besides the
counters, buildings standing, lines continuous across tile borders, terrain draped and
continuous at the seam and corner views, no gaps at tile borders): nothing differs from the
pictures accepted for the changes before, and nothing is wrong. Cameras are those of
`viewer/views.json`.

| View | Without terrain | With terrain | Verdict |
|---|---|---|---|
| bangkok-overview | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-river-bridges | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-rama8-bridge | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-elevated-rail | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-markings | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass; a tall building fills the right third, as before |
| bangkok-expressway | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-canals | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-viaduct-edge | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-old-town | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| bangkok-seam-river | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-overview | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-palace-moats | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-tokyo-station | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-shuto-expressway | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-marunouchi-towers | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-chidorigafuchi-portal | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-hama-rikyu-expressway | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-palace-walls | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-aoyama | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-dense-houses | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-markings | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-viaduct-edge | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| tokyo-seam-expressway | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-overview | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-nakanoshima | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-castle-moats | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-dotonbori | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-castle-walls | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-minatomachi | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-yodogawa-portal | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-nakanoshima-line | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-west-waterfront | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-markings | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-viaduct-edge | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| osaka-seam-river | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-overview | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-kappa-bridge | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-taisho-pond | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-forest-trails | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-streams | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-slope-road | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-seam-switchback | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| kamikochi-slope-corner | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-overview | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-financial-district | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-boston-common | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-charles-river | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-back-bay | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-markings | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-seam-river | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-seam-harbour | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |
| boston-hill-corner | 100 tiles, 0 px | 100 + 100 tiles, 0 px | pass |

Views not taken: the joined files (their bytes did not change, but `viewer/main.js` did, so
drawing a joined file with this viewer was not looked at; the Node tests cover it); Kobe (not a test area, it has no views); named views
on grid strips (`viewer/views.json` names point sets only; the strips were opened as listed
above); `--colour`, `--markings` and `--tiles` variants of the named views.

## Checks (task 6.1)

Run once on the final code.

| Check | Result |
|---|---|
| `ruff format --check` | exit 0 |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |
| `pytest` | exit 0, 3 012 passed, 1 skipped (`tests/test_graph.py:556`: no set in `data/baked/` is baked with the road graph), 930 s; the run before it ended 1 failed (see below), 3 011 passed |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 436 passed, 0 failed |

## Not tested (task 6.2)

- Linux, and any machine other than this one: the same bytes on every system, `set.json` and
  the grid's notices included, were checked here only.
- A grid bake from a real newer release beside tiles of an older one: no newer release than
  2026-11-18.0 was fetched; tiles replaced by a newer release and kept beside older ones
  were tested on synthetic releases only.
- A point set's move into place stopped halfway on real data: tested on a synthetic set (a
  `set.json` without its city part refused by the join); the viewer's refusal of such a set
  was not opened in the browser.
- A grid folder of many strips or thousands of tiles: the grid test holds 2 strips and 19
  tiles; the viewer's folder listing of a large strip was not timed.
- A run from the panel in grid mode (its strip link): the panel run was a point set; strip
  links were opened by hand from both servers.
- The joined files drawn by this change's viewer (their bytes are unchanged).
- Sets baked before this change that are still in `data/baked/` (`bangkok-100km`,
  `lisbon-centre`, `london-centre`, `providence-centre`, `yerevan` hold an `index.json` and
  no `set.json`): the join and the viewer refuse them until they are baked again; they were
  not baked again.
- `tests/test_serve.py::test_another_site_posts_a_run` failed once in the first full run
  (the server's 403 answer was cut by a closed connection, WinError 10053) and passed when run
  again; the test and the server are not touched by this change, and the cause was not
  investigated further.
