# Acceptance: 48-terrain-on-real-data

Measured on this machine (Windows 11, 24 logical processors) on 2026-12-19; reference
`citybake` from `.venv`, native `citybake-rs` from `dist/citybake` (packaged in 47; the
native join of 3.2 after its fix from the release build of this change, packaged again); grid
settings `data/46/settings/bake-grid.toml` (grid mode, 1 km tiles, `cell_m` 5 m); Overture
release 2026-11-18.0. Raw outputs and logs in `data/48/` (run log `data/48/run-log.md`).

## 1.1 Branch

| Check | Result |
|---|---|
| Branch | `change/48-terrain-on-real-data` from `feature/python-to-rust` |
| `git log -1` | `9d600b0` (merge of 47), the base's tip |
| `git status` | only the untracked folders of changes 48 to 54 |

## 2.1 Terrain fetches of the five test areas over their grid tiles

Data folders `data/48/py` and `data/48/rs`, fetch date 2026-12-19; `compare_bakes.py` on the
two `raw/<area>/terrain/2026-12-19/` folders.

| Area | Provider | Stored tiles by zoom | Bytes | Absent by zoom | Zoom asked (rule) | Tiles equal |
|---|---|---|---|---|---|---|
| Bangkok | Mapterhorn | z12 4 | 341 466 | z13 12 | 13 (13) | yes |
| Boston | Mapterhorn | z15 190 | 12 780 992 | none | 15 (15) | yes |
| Kamikōchi | GSI | z14 36, z15 141, z17 1 711 (1 888) | 155 381 620 | z15 291, z17 451 | levels | yes |
| Osaka | GSI | z14 36, z15 144 (180) | 7 647 438 | z15 288, z17 2 070 | levels | yes |
| Tokyo | GSI | z14 42, z15 144, z17 2 068 (2 254) | 87 510 026 | z15 288, z17 48 | levels | yes |

Every elevation tile is byte-identical between the bakers; the tile list, bytes and absent
tiles of the two manifests are equal. `manifest.json` differed (D1): `area_tiles` listed the
grid tiles by i then j in the reference and by j then i natively; beyond that only the run's
own fields (`fetched_at`, `run.seconds`, `tool.name`).

D1 fixed in `native/elevation.rs` (`region`): the native manifest sorts each grid's tiles by
i, then j, as the reference's `area_tiles` does. Checked with a native fetch of the edge-test
area of 4.1 with the fixed build into `data/48/edge-rs2` (13 s), compared with the
reference's fetch of 4.2 (`data/48/logs/manifest-diff-edge2.txt`):

| Field of `manifest.json` | Before the fix | After the fix |
|---|---|---|
| `area_tiles` | differs (order) | equal |
| tiles, bytes, absent tiles | equal | equal |
| `fetched_at`, `run.seconds`, `tool.name` | differ (run) | differ (run) |
| `tiles[].last_modified` | equal (both fetched in the same minute) | differs for 70 tiles: the server's `Last-Modified` header, given or not by its cache at the time of the request, not by the baker |

The five test areas were not fetched again for this: the fix changes only the order of a list
in the manifest, which both bakers check by membership (`covers`).

## 2.2 City and terrain of the five areas in grid mode

City bake `--ids --workers 8` of the five areas into `data/48/<py|rs>/baked` (reference 52 s,
native 19 s), then `bake-terrain --all`: both bakers baked Bangkok and Boston and stopped at
Kamikōchi, the reference with "the grid holds terrain tiles of one fetch, settings and tool
only" (provider version 0.0.13 in the grid, none for GSI), the native with "mixed terrain
provider or grid settings" (F1). So the three areas in Japan were baked again, city and
terrain, into a grid folder of their own, `data/48/<py|rs>/baked-gsi`.

| Area | Strip | Folder | City, sources, ids tiles compared | Terrain tiles compared | Terrain bytes | Equal |
|---|---|---|---|---|---|---|
| Bangkok | 100 | baked | 121 each | 121 | 1 928 147 | yes |
| Boston | −72 | baked | 121 each | 121 | 2 628 930 | yes |
| Kamikōchi | 137 | baked, baked-gsi | 121 each in both | 121 (baked-gsi) | 5 266 104 | yes |
| Osaka | 135 | baked, baked-gsi | 121 each in both | 121 (baked-gsi) | 2 167 689 | yes |
| Tokyo | 139 | baked, baked-gsi | 121 each in both | 121 (baked-gsi) | 3 146 638 | yes |

| Folder | `byte_parity.py` (exit 0), files equal | `compare_bakes.py` |
|---|---|---|
| baked | city 605, sources 605, ids 605, terrain 242, `set.json` 1, notices 2 | 2 067 files; 7 reports differ (D2) |
| baked-gsi | city 363, sources 363, ids 363, terrain 363, `set.json` 1, notices 2 | 1 461 files; 6 reports differ (D2) |

## 3.1 Two areas in one strip

The grid-test files of 46 (`data/grid-test/areas/osaka.toml` and `kobe.toml`) lie about
28 km apart in strip 135, so their tiles do not touch and no anchor can reach the other
area. Two strip-test areas whose tiles share a border were used instead
(`data/48/strip/areas/`): Kobe, east Kobe to the Osaka border, tiles i −20 to −8, j 3841 and
3842 (26 tiles), and Osaka, west Osaka, tiles i −7 to −3 (10 tiles); border at 135.4236° E.
Osaka from the existing Osaka fetch; Kobe from a new Overture fetch
(`data/48/strip-overture`, 159 s). Terrain fetched once per area per baker (GSI); both orders
bake city then terrain of the first area, then city then terrain of the second, into
`data/48/strip-<py|rs>/baked2-<order>`, with a copy of the folder after each bake
(`baked2-<order>-s1` to `-s4`).

Files of the two bakers after each bake (`compare_bakes.py`, `data/48/logs/cmp-strip-steps.log`):

| Order | After | Files | Equal | Different |
|---|---|---|---|---|
| Osaka, Kobe | 1 Osaka city | 33 | 32 | 1 report |
| Osaka, Kobe | 2 Osaka terrain | 45 | 43 | 2 reports |
| Osaka, Kobe | 3 Kobe city | 124 | 121 | 3 reports |
| Osaka, Kobe | 4 Kobe terrain | 150 | 147 | 3 reports |
| Kobe, Osaka | 1 Kobe city | 81 | 80 | 1 report |
| Kobe, Osaka | 2 Kobe terrain | 109 | 107 | 2 reports |
| Kobe, Osaka | 3 Osaka city | 140 | 137 | 3 reports |
| Kobe, Osaka | 4 Osaka terrain | 150 | 147 | 3 reports |

Every city, terrain and ids tile, `set.json` and notice is equal after every bake; the
reports are classified under D2.

Counters of the terrain reports, equal between the bakers (native `anchor_cells` and
reference `points.around_anchors` / 4 agree):

| Order | Terrain bake | Anchor cells | `anchor_cells_without_terrain` | `tiles_brought_up_to_date` |
|---|---|---|---|---|
| Osaka, Kobe | Osaka (first) | 152 | 0 | 0 |
| Osaka, Kobe | Kobe (second) | 85 | 0 | 3 |
| Kobe, Osaka | Kobe (first) | 82 | 0 | 0 |
| Kobe, Osaka | Osaka (second) | 161 | 0 | 3 |

Anchors that took their points from the other area's tile. The reports carry no counter of
their own for these (the reference counts the anchor points and the cells without terrain,
the native also `missing_anchor_cells`, the not-baked ones); they were counted on the tiles
of each copy with the reference's own rule, an anchor cell its area's fetch does not cover
(`sample_anchor_points` without a held tile), the same for both bakers
(`data/48/logs/copied-anchors.txt`):

| Order | After | Area | Anchor cells not covered by its fetch, in the other area's tiles | Copied from the other area's terrain tile | Not baked |
|---|---|---|---|---|---|
| Osaka, Kobe | 2 Osaka terrain | Osaka | 0 of 152 | 0 | 0 |
| Osaka, Kobe | 3 Kobe city (completes Osaka's seams) | Osaka | 7 of 161 | 0 | 7 |
| Osaka, Kobe | 4 Kobe terrain | Kobe | 5 of 85 | 5 | 0 |
| Osaka, Kobe | 4 Kobe terrain (3 Osaka tiles brought up to date) | Osaka | 7 of 161 | 7 | 0 |
| Kobe, Osaka | 2 Kobe terrain | Kobe | 0 of 82 | 0 | 0 |
| Kobe, Osaka | 3 Osaka city (completes Kobe's seams) | Kobe | 5 of 85 | 0 | 5 |
| Kobe, Osaka | 4 Osaka terrain | Osaka | 7 of 161 | 7 | 0 |
| Kobe, Osaka | 4 Osaka terrain (3 Kobe tiles brought up to date) | Kobe | 5 of 85 | 5 | 0 |

So in each order the second terrain bake took 5 (Kobe) or 7 (Osaka) anchors' points from the
other area's tile, and filled the first area's not-baked anchors (7 or 5) in the 3 tiles it
brought up to date.

## 3.2 Join of one area's terrain

`join osaka --ids` on the Kobe-then-Osaka folders (`data/48/strip-<py|rs>/baked-ko`).

The first native join differed (D3): `osaka.city.parquet` held none (−1) for 7 cut anchors at
the border with Kobe (`cut_anchors.153` 14801 in the reference), and `osaka.terrain.parquet`
lacked their anchor points (dump 327 lines against 257). Cause: the native join computed
the joined file's `cut_anchors` again from the joined rows alone, which cannot see the
anchor beyond a cut end in another area's tile; the reference keeps the integers of the
tile piece's own `cut_anchors`, which the city bake completed over the whole strip. Fixed
in `native/join.rs` and `native/lines.rs` (`cut_ends`): the join keeps each tile's
`cut_anchors` by line key, cut point and side, and a cut end left at the area's border takes
its tile's anchor. Native join again with the fixed build, then compared:

| File | Before the fix | After the fix |
|---|---|---|
| `osaka.city.parquet` | differs (7 cut anchors) | equal |
| `osaka.terrain.parquet` | differs (anchor points) | equal |
| `osaka.ids.tsv`, `osaka.NOTICE.txt`, `osaka.terrain.NOTICE.txt` | equal | equal |
| `osaka.report.json`, `osaka.terrain.report.json` | differ (D2) | differ (D2) |

## 4.1 An edge at the finest zoom

Found by scanning the z12 tiles of Mapterhorn's coverage index
(`data/raw/_probe/terrain/coverage-index.pmtiles`) along the US border at Tijuana for a tile
whose finest source is 1 m beside one with only Copernicus GLO-30: z12 715–717/1656 list
`us1da` (1 m), 715–717/1657 only `glo30`. Range requests on the tile server
(`data/48/probe/edge-tiles.txt`, at 117.02° W) put the served edge one z12 row further
south: z15 to z17 answer 200 down to 32.3985° N (z12 row 1657) and z14 to z17 answer 404 from
there (row 1658), where z13 is the finest.

| Item | Value |
|---|---|
| Area | `data/48/areas/tijuana.toml`, Tijuana, 10 × 10 km, outside the excluded country |
| Box | −117.0732, 32.3877, −116.9668, 32.4778 |
| Zoom asked (rule) | 15 (15), from us1da 1.00864 m; recommended spacing 2 m |
| Stored tiles | z15 84, z14 11, z13 12 (107, 8 683 724 bytes) |
| Absent tiles | z15 60, z14 22 |

## 4.2 Fetch and bake of the edge area

Data folders `data/48/edge-py` and `data/48/edge-rs`; Overture fetch shared
(`data/48/edge-overture`); city bake `--ids --workers 8`, then `bake-terrain`. The area
spans strips −118 and −117.

| Check | Result |
|---|---|
| Terrain fetches (`compare_bakes.py` on `raw/tijuana/terrain/2026-12-19`) | 107 elevation tiles equal (z15 84, z14 11, z13 12; 8 683 724 bytes); same absent tiles (z15 60, z14 22); `manifest.json` differs as in 2.1 (D1) |
| Baked folders (`compare_bakes.py` on `baked`) | 578 files, 575 equal: 143 city, sources and ids tiles, 143 terrain tiles (88 in −118, 55 in −117), `set.json`, notices; 3 reports differ (D2) |

Points of the terrain tiles, the same in both bakers' reports:

| Strip | Points | From z15 | From z14 | From z13 (coarser, beyond the edge) | Without data | Lowest, highest height |
|---|---|---|---|---|---|---|
| −118 | 3 523 801 | 2 838 905 | 0 | 686 497 | 0 | 15.8 m, 386.9 m |
| −117 | 2 203 201 | 992 557 | 0 | 1 211 645 | 0 | 126.2 m, 402.3 m |
| Both | 5 727 002 | 3 831 462 | 0 | 1 898 142 | 0 | |

The stored z14 tiles lie under stored z15 tiles beside absent ones and are read by no point:
where z15 is absent, z14 is absent too, and those points come from z13.

## 4.3 Terrain views across the edge

The area has no named views (`viewer/views.json` holds the five test areas and Kobe), so
the six views were shot with a camera each by `data/48/shoot-edge.mjs`, which opens the grid
strip with `&terrain=1&cam=` in Edge as `shoot.mjs` does (1600 × 1000), on the native bake
(`data/48/edge-rs/baked`, byte-equal to the reference's). Pictures in `data/screens/48-edge/`
with `shots.json`; every view reached `ready`, none blank, no page error. The edge lies at
32.3985° N: z15 north of it, z13 south of it. Every picture was opened and judged against
the general terrain items of the `visual-acceptance` spec and this task's item.

| View | Camera (lon, lat, distance m, heading, tilt) | Strip, terrain tiles loaded | Row at 0 m along the edge | General terrain items | Verdict |
|---|---|---|---|---|---|
| edge-overview | −117.02, 32.405, 6000, 0, 45 | −118, 64 | none: the ground runs on unbroken across the south part of the area | roads, water and green on the ground, no building floating | pass |
| edge-west-north | −117.05, 32.3985, 900, 0, 55 | −118, 49 | none | motorway with its interchange, streets and a stream on the ground; buildings stand on it | pass |
| edge-centre-north | −117.02, 32.3985, 700, 0, 60 | −118, 56 | none: no step, ditch or wall where the z13 ground (lower half) meets z15 (upper half) | as above | pass |
| edge-centre-along | −117.02, 32.3985, 500, 90, 70 | −118, 56 | none along the line of the edge | as above | pass |
| edge-centre-south | −117.03, 32.3985, 700, 180, 60 | −118, 56 | none: the smoother z13 ground beyond the edge joins the nearer z15 ground | stream, track and buildings on the ground | pass |
| edge-east-north | −116.985, 32.3985, 900, 0, 55 | −117, 35 | none | stream, roads, forest with its trees and buildings on the ground | pass |

No view of the area was left out; the reference's bake was not shot separately, its terrain
and city tiles being byte-equal to the native ones shot. Lowest point of the area's terrain:
15.8 m (strip −118) and 126.2 m (strip −117), so no point lies at 0 m anywhere (4.2).

## Reports (D2)

Every `report.json` and `terrain.report.json` that `compare_bakes.py` lists (2.2 baked and
baked-gsi, 3.1 both orders, 3.2 joined, 4.2) was diffed once, field by field
(`data/48/logs/reports-classified.txt`).

Terrain reports (`grid/<strip>/terrain.report.json`, `osaka.terrain.report.json`): the only
field at the same place with another value is `tool/name`. The rest is form: the two bakers
lay the report out differently (the reference repeats the grid settings and the providers'
boxes and levels, the native lists `sources[]` and `bytes`). Every count of points (total, by
zoom, by source, without data), the heights and the two anchor counters of 3.1 are equal
where both give them.

City reports (`grid/<area>.report.json`, `osaka.report.json`). Fields that only describe the
tool or the run: `tool/name`, `estimate/km2`, `estimate/source`, `chunks[]` (seconds, memory,
estimates), `settings/tool`, `sizes/side_files_bytes` (which files beside the tiles each
counts; the files are equal on disk). The joined `osaka.report.json` differs in `tool/name`
only. Counts of map content that differ (reference | native), in the grid reports of the
city bakes:

| Field | Values |
|---|---|
| `layers/land_use/read`, `dropped/wrong geometry type` | Bangkok 7 292 \| 7 198, 0 \| 11; Boston 6 849 \| 6 790, 0 \| 151; Osaka 14 187 \| 13 900, 0 \| 5; Tokyo 11 341 \| 10 739, 0 \| 28; strip Kobe 761 \| 754, 0 \| 2; strip Osaka 903 \| 901, 0 \| 1; Tijuana read equal, 0 \| 1 |
| `layers/buildings/dropped/outside the tiles` | Bangkok 1 618 \| 1 619; Osaka 1 879 \| 1 880; Tokyo 2 567 \| 2 571; Tijuana 2 120 \| 2 121 |
| `layers/segments/dropped/outside the tiles` | Bangkok 49 146 \| 49 147 |
| `figures/buildings/data_source` | Boston Esri 1 904 \| 35 047, Microsoft 971 \| 19 523 |
| `figures/buildings/vertices_before_simplification` | Tijuana median 6.0 \| 5.0, mean 6.175 \| 6.157 |
| `figures/segments/spans` | bridge: Bangkok 2 532 \| 2 522, Boston 1 462 \| 1 452, Osaka 3 085 \| 3 041, Tokyo 3 667 \| 3 633, strip Osaka 212 \| 210; tunnel: Boston 799 \| 789, Osaka 883 \| 879, Tokyo 4 763 \| 4 746; indoor: Bangkok 16 \| 14, Boston 522 \| 467, Tokyo 2 811 \| 2 799; covered: Bangkok 436 \| 432, Boston 608 \| 604, Osaka 694 \| 688, Tokyo 775 \| 771; width: Boston 16 789 \| 16 788 |
| `figures/segments/heights` | segments with heights by class, grade edges and p95 by class (Bangkok, Osaka, Tokyo, a few each); `ramps_steeper_than_allowed` Bangkok 1 929 \| 1 934, Osaka 2 022 \| 2 024, Tokyo 4 014 \| 4 017, and its sample list |
| `figures/walls/height_source` | every area, native higher: e.g. Bangkok class default 3 197 \| 3 761, Kamikōchi unknown 608 \| 697, Tijuana class default 36 \| 41 |

These come from the city bake alone (they are the same in the city-only copies of 3.1, step
1) and the city, ids and terrain tiles they describe are byte-equal. Two causes are seen in
the code: the reference counts walls' height sources and buildings' data sources once per
whole feature before tiling (`_wall_figures`, buildings' `first[owned]`), the native once per
piece in the tiles (`native/report.rs`, `feature`). The others were not traced. Making them
equal means computing the native report's figures per layer before tiling, as the reference
does, in buildings, walls, land use and segments: not a few lines in one place, so not fixed
here (5.2).

## 5.1 Checks

Code changed only in Rust (`native/join.rs`, `native/lines.rs`, `native/elevation.rs`) and
in `docs/native.md`; no Python file and nothing in `viewer/`. So the checks that cover it are
the native checks of `docs/native.md`, run after the last code change (the D1 fix):

| Check | Exit | Result |
|---|---|---|
| `cargo build --locked --release` (in `package.ps1`) | 0 | built |
| `cargo test --locked --release` | 0 | 38 passed, 1 ignored |
| `cargo fmt --check` | 0 | |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | |
| `tools/package-native.ps1` | 0 | `dist/citybake/citybake-rs.exe` equals the release build |

An earlier run of the Python and viewer checks (`data/48/checks.ps1`, after the join fix):
`ruff format --check`, `ruff check` and pyright exit 0; its `pytest` was stopped by the
orchestrator (no Python changed, `tests/` holds no native test) and `node --test` did not
run. Neither is a check of this change.

## 5.2 Not tested, and differences left

Not tested (no task asks for it):

- Linux: postponed, as for every change.
- Terrain in a world run (out of scope).
- The reference's bake of the edge-test area in pictures: its files are byte-equal to the
  native ones shot in 4.3.
- The five test areas' terrain fetched again after the D1 fix (checked on the edge-test
  area, 2.1).

Differences left, each for a change of its own:

| Id | Difference | Where | Why not here |
|---|---|---|---|
| D2 | Counts of the city reports' figures differ between the bakers (table under Reports): land use read and dropped, buildings and segments dropped outside the tiles, buildings' data sources and vertices, segments' spans and heights, walls' height sources; every baked file they describe is equal | `native/report.rs` against the reference's per-layer figures | the native counts per piece in the tiles, the reference per whole feature before tiling; equal counts need the native figures computed per layer, in four layers, not a few lines in one place. By their names `52-native-layer-differences` and `51-native-segment-differences` may hold it; they were not read |
| D2 | Form of the reports (fields laid out differently, tool and run fields) | both bakers' reports | not a difference of content; the counters 3.1 records and the terrain reports' counts are equal |

Fixed here: D1 (manifest tile order, 2.1) and D3 (the native join's cut anchors at the
area's border, 3.2).

Seen, the same in both bakers, not a difference: a grid folder holds the terrain of one
provider only, so `bake-terrain --all` of the five areas into one folder stops at the first
area in Japan in both (F1, 2.2); and the reports have no counter of anchors that took their
points from another area's tile, so 3.1 counts them on the tiles.
