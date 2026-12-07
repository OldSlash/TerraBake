# Acceptance: 40 terrain spacing

Measured on this machine (Windows 11, Python 3.14, Node 24, 8 workers), Overture release
2026-11-18.0.

## Branch and reference (tasks 1.1 to 1.3)

`change/40-terrain-spacing` was created from `main` (80615e8); `git log -1` showed that tip
and `git status` listed nothing but the OpenSpec change 40, not yet committed.

### The reference bake (task 1.2)

`data/baked/` held none of the five test areas, Kobe or the grid strips when the change
began (only other areas' sets), so there was nothing to copy. The reference was baked at the
tip of `main`, before any code change of this change, straight into
`data/baked-before/40-terrain-spacing/` with the commands of the later comparison:
`bake --all --ids --workers 8` (51 s), `bake --areas-dir data/areas-extra kobe --ids
--workers 8` (6 s), `bake-terrain --all` (220 s), `bake-terrain` for Kobe (43 s),
`join --all` (66 s), `join` for Kobe (10 s) and the grid strips' bake (`--settings
data/grid-test/bake-grid.toml --areas-dir data/grid-test/areas`, 13 s), all with
`--baked-dir data/baked-before/40-terrain-spacing`, all exit 0; logs in its `logs/`.

### Zooms and sources of the newest terrain fetches (task 1.3)

All newest fetches are those of 2026-11-28, `cell_m` 5 m, tiles of 1 000 m, point mode.
Mapterhorn areas (version 0.0.13, zoom 15 and `min_zoom` 12 as shipped before this change):

| Area | Tiles stored (zoom: count) | Tiles absent | Sources of the coverage (resolution) | Finest |
|---|---|---|---|---|
| Bangkok | z12: 11 | z15: 117, z14: 42, z13: 22 | `glo30` (30 m) | 30 m |
| Boston | z15: 157 | none | `glo30` (30 m), `usgs3dep13` (10 m), `us1lb` (1 m) | 1 m |

GSI areas, for completeness (levels with stored tiles; no coverage index):

| Area | Tiles stored (layer zoom: count) |
|---|---|
| Tokyo | dem1a z17: 1 795, dem5a z15: 168, dem10b z14: 64 |
| Osaka | dem5a z15: 171, dem10b z14: 61 (no DEM1A tile) |
| Kamikōchi | dem1a z17: 1 455, dem5a z15: 118, dem10b z14: 36 |
| Kobe | dem1a z17: 1 174, dem5a z15: 135, dem5b z15: 5, dem10b z14: 48 |

## Bake with the existing fetches (task 7.1)

The five areas, Kobe and the grid strips were baked again with the changed code and the
existing terrain fetches (all of 2026-11-28, written before this change), into
`data/baked-after-40/`, by the commands of the reference bake: all exit 0 (`bake --all`
49 s, Kobe 6 s, `bake-terrain` 206 s and 40 s, joins 68 s and 9 s, strips 12 s; logs in its
`logs/`). `tools/compare_bakes.py data/baked-before/40-terrain-spacing data/baked-after-40`
lists 19 differences and no more:

- the 7 logs (other folder name, other times);
- the 12 terrain reports (6 sets and 6 joined files: Bangkok, Boston, Kamikōchi, Kobe,
  Osaka, Tokyo). Compared by hand without run times, the new `finer_than_data` and the
  provider's settings, each pair is equal.

Every city tile, `sources.parquet`, `ids.tsv`, joined city file, terrain tile, joined
terrain file, terrain notice, notice, index and grid strip file equals its reference byte for
byte, in both tile modes (point sets and grid strips 135 and 139; the strips hold no terrain
tiles). The reports' `finer_than_data`:

| Area | Entries (source, points, pixel of its coarsest tile) |
|---|---|
| Bangkok | `glo30` (30 m), 4 004 001 points, 18.58 m (zoom 12) |
| Boston | none |
| Tokyo | `gsi-dem10b` (10 m), 187 440 points, 7.77 m |
| Osaka | `gsi-dem10b`, 325 995 points, 7.87 m |
| Kamikōchi | `gsi-dem10b`, 141 027 points, 7.71 m |
| Kobe | `gsi-dem10b`, 13 456 points, 7.86 m |

Each entry has a warning line on standard error (`citybake: warning: <area>: <n> points from
<source> (<resolution> m, tiles of <pixel> m) are coarser than grid.cell_m 5 m`). With these
older manifests (no recorded zoom) no entry says that a new fetch would help: Bangkok's 30 m
is the source's own resolution, and the other sources are GSI's.

## Fetching Boston and Bangkok again (tasks 7.2 and 7.3)

`citybake fetch-terrain boston bangkok --force` with the shipped settings (Mapterhorn version
0.0.13, the same as in the fetches of 2026-11-28; fetches into `data/raw/<area>/terrain/2026-12-07/`):

| Area | Zoom asked for | Rule's zoom | Tiles stored | Recommendation |
|---|---|---|---|---|
| Boston | 15, chosen | 15 | 156 at z15, 0 absent | 1 m from `us1lb` (1 m), tiles of 1 000 m |
| Bangkok | 13, chosen | 13 | 4 at z12 (z13: 9 absent) | 40 m from `glo30` (30 m), tiles of 1 000 m |

The stored tiles' SHA-256: every tile of the new fetches is in the fetch of 2026-11-28 with
the same hash (Boston 156 of 156, Bangkok 4 of 4). The older fetches hold tiles more: Boston
1, Bangkok 7 (Bangkok 11 at z12 against 4). Their regions were larger (Bangkok's 100.267 to
100.672° E against 100.473 to 100.567° E now), made by an earlier version of the fetched
region; the area's file and `fetched_region` are as they were before this change.

Boston once more with the provider settings from before this change (`zoom = 15`, no
`max_zoom`; the file is kept outside the repository): the fetch printed "zoom 15 set by hand",
the manifest holds `zoom: {asked: 15, set_by_hand: true, rule: null}`, and its 156 tiles have the
hashes of the shipped fetch. Its recommendation is 2 m from `us1lb` (the pixel of zoom 15,
1.77 m, as `max_zoom` is not given). The shipped fetch was then made again, and is the
newest.

The terrain of Boston and Bangkok baked again from these fetches (`bake-terrain` and `join`
into `data/baked-after-40/`): every terrain tile and joined terrain file equals the reference
in header, heights and sources apart from the header's `provider.fetched` date
(2026-11-28 → 2026-12-07), which is what a fetch of another day gives; so the files' bytes
differ by that date, and the notices and indexes by it too. No warning for Boston; for
Bangkok one line: 4 004 001 points from `glo30` (30 m, tiles of 18.57 m), no new fetch that
would help. With the fetches of task 7.1, Tokyo, Osaka and Kamikōchi name `gsi-dem10b`
(task 7.1 table); Boston names none.

## One metre in Boston (task 7.4)

`cell_m` 1.0 in a copy of `terrain.toml` kept outside the repository (the provider as shipped).

- `citybake fetch-terrain boston --settings <copy>` without `--force`: "the terrain of
  2026-12-07 asked for zoom 15, the settings give zoom 16; fetching again", then "Mapterhorn zoom
  16 chosen, the rule gives 16": 576 tiles of z16, none absent; recommended spacing 1 m from
  `us1lb` (1 m). 138 s.
- `bake boston --ids --workers 8`, `bake-terrain boston` and `join boston --terrain-settings
  <copy>`, all `--baked-dir data/baked-1m`, exit 0 (11 s, 1 218 s, 156 s). The terrain: 100
  tiles of 1 001 × 1 001 points, 100 020 001 points in all, every one from `us1lb`, 17 247 894 B
  in the tiles (the 5 m tiles of the shipped bake: 2 165 256 B), the joined file 16 763 027 B.
- No warning was printed and the report's `finer_than_data` is an empty list: the spacing meets
  the recommendation.
- The seam checks of `tests/test_terrain_seams.py` on the set (`seam_problems` on
  `data/baked-1m/boston`, with the joined file): no problem. The conformance check of
  `tests/test_conformance.py` (both readers' dumps, `compare`) on the 202 city and terrain
  files of `data/baked-1m/` (tiles and joined files): no difference, 75 s. Both checks
  were run by calling the test module's functions on `data/baked-1m`, as the tests themselves
  read only `data/baked/`.

The shipped fetch of Boston was then made again (`fetch-terrain boston --force`, zoom 15, 156
tiles) so that the newest fetch is the shipped one.

## The panel (task 5.3)

`citybake serve` (the `bake-server` entry of the launch file, port 8000) and the built-in
browser at `http://localhost:8000/viewer/index.html?bake=1&area=areas/<area>`; the terrain
fetches were those of 2026-12-07 (task 7.2), `Check` pressed, `terrain.toml` `[grid]` and
`[providers]` opened in the settings. Nothing was started.

| Step | What the page showed |
|---|---|
| Boston, shipped settings, Check | `terrain: fetch of 2026-12-07 covers the area`; `terrain: the run would fetch zoom 15 chosen by the rule`; no forced fetch asked for. Beside `terrain.grid.cell_m`: `Boston, centre: recommended 1 m from us1lb (1 m)` and a button `take 1 m`. |
| Boston, `take 1 m` pressed | `cell_m` = 1 (listed under "Changed"); the check showed `the run would fetch zoom 16 chosen by the rule` and `the fetch asked for zoom 15, the run's settings give zoom 16; the fetch-terrain step needs force` with a `force` box (the one beside the covers line and the new one stay in step: ticking one ticked the other). |
| Bangkok, shipped settings | `the run would fetch zoom 13 chosen by the rule`, no forced fetch asked for (the fetch asked for 13). Beside `cell_m`: `Bangkok, centre: recommended 40 m from glo30 (30 m); 5 m is finer than this data` with `take 40 m`, and the mark `finer than the data of Bangkok, centre (glo30, 30 m); the run can still start`. |
| Bangkok, `zoom = 15` added above `max_zoom` in the Mapterhorn provider's text, Check | `the run would fetch zoom 15 set by hand; the rule gives 13` and `the fetch asked for zoom 13, the run's settings give zoom 15; the fetch-terrain step needs force`. |

Not done in the page: pressing `Start`, ticking `force` and running the fetch (task 7.2 ran
the fetch from the command line).

## Boston's named views with terrain (task 7.5)

Machine as above; GPU renderer ANGLE (NVIDIA RTX 5090 Laptop, Direct3D11); viewport 1 600 ×
1 000. Three runs of the nine named views of Boston, each with `&terrain=1`, the city file
`boston.city.parquet` (SHA-256 `04c42af7…`, the same in both folders) and its joined terrain
file:

| Run | Terrain file (SHA-256) | Ground mesh | Command |
|---|---|---|---|
| `data/screens/spacing40-shipped/` | `data/baked-after-40/boston.terrain.parquet` (`db028d06…`, 5 m) | 20 m (viewer default) | `shoot.mjs --area boston --terrain --file /data/baked-after-40/boston.city.parquet` |
| `data/screens/spacing40-1m/` | `data/baked-1m/boston.terrain.parquet` (`700d903b…`, 1 m) | 20 m (viewer default) | the same with `/data/baked-1m/…` |
| `data/screens/spacing40-1m-step3*/` | the same 1 m file | `&terrainstep=3` (3 m) | a scratch script outside the repository opening the viewer with `&terrainstep=3` (the shoot tool has no such option); one folder per view, `spacing40-1m-step3-all` for the first three |

The full 1 m grid did not fit the viewer: `&terrainstep=1` and `&terrainstep=2` stop with
"Invalid array length" (view `boston-common`, 41 s and 27 s); 3 m draws (82.4 million
triangles, 2.2 GiB of geometry, 37 s a view), 4 m and 5 m too. 3 m is the finest step the
viewer drew. Two of the nine 3 m views timed out once (`charles-river`, `hill-corner`, no
picture within the limit) and drew at the second try (38 s, 37 s).

Checks in `shots.json` of the shipped and the 20 m run: all 18 views `ready`, not blank, a
second shot after a reload equal (`repeatDifference` 0), no console error. The 3 m views were
shot once each (state `ready`, no viewer error); the reload check was not run on them.
Credit, licence and hash are not drawn by the viewer by rule, so G2 is n/a; G3 is the city
and terrain hashes above in `shots.json`. Pixels differing between the shipped and the 20 m 1 m
run (of 1.6 million; the counters box differs in every view): overview 29 364, financial-district
85 122, boston-common 63 198, charles-river 129 703, back-bay 61 137, markings 73 113,
seam-river 118 811, seam-harbour 45 646, hill-corner 109 732.

Every PNG of the shipped run and of the 3 m runs was opened; of the 20 m 1 m run only
`charles-river` (the other eight were compared by the numbers above, not looked at).

| Area | View | Run | G-checks failed | Area item (must show) | Verdict | Screenshot SHA-256 | Note |
|---|---|---|---|---|---|---|---|
| Boston | overview | shipped | none | the river, the Common, the towers of the centre | pass | `d2e21f24…` | Flat ground, as Boston is nearly flat |
| Boston | financial-district | shipped | none | towers with varied heights | pass | `fe94fe77…` | |
| Boston | boston-common | shipped | none | the Common and the Garden green, the pond water | pass | `a25404b5…` | |
| Boston | charles-river | shipped | none | the river with its bridges above the water | pass | `6e1dc850…` | |
| Boston | back-bay | shipped | none | rows of attached houses, gaps and courtyards | pass | `95aaa2f7…` | |
| Boston | markings | shipped | none | (camera only; markings not drawn) | pass | `7696388d…` | |
| Boston | seam-river | shipped | none | no seam across water or green | pass | `1eeef325…` | |
| Boston | seam-harbour | shipped | none | no seam across the harbour | pass | `04d990b1…` | |
| Boston | hill-corner | shipped | none | the Common's ponds, hill at the tile corner | pass | `1ab6ba46…` | |
| Boston | overview | 1 m, 3 m mesh | none | as above | pass | `8e98034f…` | Looks as the shipped one at this distance |
| Boston | financial-district | 1 m, 3 m mesh | none | as above | pass | `c2ae7f36…` | The rail yard's bowls and ramps at the left are shaded, which the 5 m shot shows flatter; buildings stand on the ground |
| Boston | boston-common | 1 m, 3 m mesh | none | as above | pass | `22e7d03b…` | The Common's ground rolls slightly, as the data does |
| Boston | charles-river | 1 m, 3 m mesh | none | as above | pass | `17173c45…` | |
| Boston | back-bay | 1 m, 3 m mesh | none | as above | pass | `929d3b18…` | |
| Boston | markings | 1 m, 3 m mesh | none | camera only | pass | `02feb9a5…` | Faint grey and white smudges on the paving between the houses (the 1 m data's small relief); no hole, no stripe |
| Boston | seam-river | 1 m, 3 m mesh | none | as above | pass | `f6467293…` | |
| Boston | seam-harbour | 1 m, 3 m mesh | none | as above | pass | `a53e3f76…` | Soft light rims on the ground at the piers and the quay edges at the left and the right edge (a bump of the ground around the shore); no hole or seam. The owner may judge it |
| Boston | hill-corner | 1 m, 3 m mesh | none | as above | pass | `2a4027e0…` | The pond banks are shaded as shallow bowls |
| Boston | all nine | 1 m, 20 m mesh | not judged | | not judged | see `shots.json` | Only `charles-river` opened (pass, as the shipped one) |

Views not taken: every view of the 1 m file with a ground mesh finer than 3 m (the viewer
fails); the shipped and the 1 m file as a tile set (`--set`); the `markings` view with
`--markings` (road markings drawn); the 3 m views' reload check; Boston with terrain on its
tiles in the viewer at 1 m; every view of the other test areas, Kobe and the strips (the
change does not alter their drawing: their files are byte-equal to the reference, task 7.1).

## The five checks and the validation (tasks 8.1 and 8.2)

Run once with the code final (no code changed afterwards; only this file and `tasks.md`):

| Check | Result |
|---|---|
| `ruff format --check` | exit 0, 567 files already formatted |
| `ruff check` | exit 0, all checks passed |
| `pyright` | exit 0, 0 errors, 0 warnings |
| `pytest` | exit 0, 2 242 passed, 18 skipped, 934 s |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 427 tests, 427 passed |
| `openspec validate 40-terrain-spacing --strict --no-interactive` | valid |

The 18 skipped tests need the tile sets or joined files of the test areas in `data/baked/`
(`citybake bake <area>`), which that folder does not hold (the bakes of this change are in
`data/baked-after-40/` and `data/baked-1m/`); two more are an empty parameter set. They were
not run against the new bakes except the seam and conformance checks of task 7.4.

## What was not tested (task 8.3)

- Linux, and any machine other than this one: the zoom rule, the recommendation and the
  warning use the project's own `cos`, but no other system was run.
- A spacing finer than 1 m (Boston's finest source is 1 m), and a spacing of 1 m in a GSI area
  (the GSI levels are 1 m at best for DEM1A, where it exists).
- An area whose region crosses the equator (the rule takes the latitude nearest it; only
  unit tests cover that).
- A Mapterhorn area whose finest source covers only part of a zoom-12 tile; Boston's and
  Bangkok's coverage lists were read whole.
- Mapterhorn at zoom 17 (`max_zoom` is 16 as shipped; `min_zoom` and `zoom` up to 22 are
  accepted by the settings but were not fetched).
- Boston's 1 m file drawn with a ground mesh of 1 m or 2 m: the viewer stops with "Invalid
  array length"; 3 m was the finest drawn.
- The fetches of Boston and Bangkok of 2026-12-07 differ from those of 2026-11-28 in the
  header's `provider.fetched` date only (heights, sources and tiles equal), so their baked
  files differ from the reference by that date; the other areas' fetches are those of 2026-11-28.
- The panel's `Start` button and a fetch started from it; `fetch-terrain` of an area whose
  earlier fetch has a manifest without a recorded zoom was checked by tests only, with the
  held zoom taken as the finest stored tile's zoom.
- The reload check (`repeatDifference`) of the 3 m views, and the views listed under task 7.5.
