# Acceptance, 64-interim-release-check

Measured on this machine (Windows 11 Home, PowerShell 5.1). Raw outputs in `data/64/`.

## 1.1 Branch

| Check | Result |
|---|---|
| `git log -1` | bd85cbf (Merge change/65-world-plan-exclusions) |
| `git status --short` | `?? openspec/changes/64-interim-release-check/` only; then `git stash pop` restored this change's `docs/interim-release.md` section |

The first run of this check, on 7c80ad7 before `65-world-plan-exclusions`, found the
world-plan fault (the default plan lost 8 and gained 11,285 cells around excluded countries);
65 fixed it, and 2.1, 3.1 to 3.3, 4.1, 4.2 and 4.4 below are the runs on the new build. The
first archives are kept in `data/64/releases-before-65/`.

## 2.1 Packages

Builds (exit 0): client 17 s, launcher (rustc) under 1 s, workspace 23 s, reader 0 s
(incremental). Staging (exit 0): baker 1 s, reader 1 s, desktop 7 s; ZIPs: baker 4 s, reader 1 s.

| Archive | Bytes | Entries | SHA-256 |
|---|---:|---:|---|
| `citybake-Windows-x64.zip` | 33,390,658 | 488 | `ea5c06f0235bcd2514a0ce70648e66fcf05daedf22625fee43417cda0d88ba07` |
| `worldmaps-reader-Windows-x64.zip` | 2,246,896 | 118 | `e96856942658b16225313d0bcc4861257f40a62b47a4d38af63cc8f5b6437ba3` |
| `WorldMaps-Windows-x64.zip` | 37,828,957 | 562 | `564ffcdc22c1edba7390cdff540db2bfa214e53619de6700b59060c5276571ba` |

| Check | Result |
|---|---|
| `releases/SHA256SUMS.txt` digests vs `Get-FileHash` | 3 of 3 equal |
| `geos*.dll`, `arrow.dll`, `parquet.dll`, Microsoft runtime files | 0 in each package |
| `licenses/duckdb/` | baker 34 files, desktop `runtime/` 34 files |
| DuckDB library in the reader package | 0 |
| ZIP entry names with a backslash | 0 in each archive |
| `dumpbin /dependents`, 7 binaries (`citybake.exe`, `citybake_native.dll`, `duckdb.dll` x2, `worldmaps_reader.dll`, `WorldMaps.exe`, `worldmaps_client.dll`) | 59 imports: `duckdb.dll` of the same package or Windows libraries, 0 other (`data/64/imports-2.1.tsv`, `data/64/verify-2.1-65.txt`) |

## 3.1 Node tests on the staged program

`CITYBAKE_EXE` = `D:\SideProjects\3DMap\releases\citybake-Windows-x64\citybake.exe`,
`CITYBAKE_DEV` = `target\release\citybake-dev.exe` (`data/64/node-3.1-65.txt`):

| Check | Result |
|---|---|
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | exit 0, 2 tests, 2 pass, 0 fail, 1.93 s |
| `target/observations-*`, `target/verification-*`, `%TEMP%\citybake-*`, `.partial`/`.lock` in `target/` after the run | 0 (0 before) |

## 3.2 The C# programs on the staged packages

`csc` 4.0.30319 `/nologo /platform:x64 /optimize`, each program compiled into a copy of its
staged package with that package's wrapper (`CityBake.cs` or `MapReader.cs`); each started with
.NET `ProcessStartInfo`, `PATH` = `C:\Windows\System32;C:\Windows`
(`data/64/logs/3.2-65-*.txt`). Package copies of the build after 65; the inputs of the first
run reused.

| Program | Folder (copy) | Inputs | Exit | Last line | Time |
|---|---|---|---:|---|---:|
| `ManagedSmoke.exe` | `data/64/pkg-smoke-65` (baker), started in the repository root | `kamikochi` from `data/raw` (read only) into `data/64/managed-smoke-65` | 0 | `C# bake, publish, load, cancellation and error checks passed` | 0.6 s |
| `ManagedWorkflow.exe` | `data/64/pkg-workflow-65` (baker), started inside it | `citybake-dev release rich data/64/rich` | 0 | `Managed fetch, bake, join, dump, stats, load and world jobs passed` | 1.4 s |
| `GameReaderSmoke.exe` | `data/64/pkg-reader-65` (reader only, started inside it) | `inputs/cases` (copy of `target/reader-cases`), companion `inputs/companion/0_0`, snapshot root `inputs/snapshots` with `trial1` | 0 | `Pinned snapshot OK` | 0.7 s |
| `DomainReload.exe` | `data/64/pkg-reader-65` | `inputs/bangkok.city.parquet` (copy of `data/baked/bangkok.city.parquet`) | 0 | `Domain reload OK` (3 reads pending, 32 of 32 handles free, 265,283 features from a new domain) | 0.9 s |

`GameReaderSmoke` printed all seven parts, ending `Header facts through the pinned snapshot
equal the files': 16 tiles, 4 cut anchors` and `Pinned snapshot OK`. In the first run (before
65) its first start exited -532462766 (file not found): the program also reads
`testdata/golden/full.city.parquet` and `testdata/golden/tile_anchors.city.parquet` by
relative paths, so both are copied into the reader folder's `testdata/golden/`.

The reader folder holds no `citybake*` or `duckdb*` file. Inputs made by the staged baker:
the demo area 4 km wide (`data/47/game-inputs/areas/demo.toml`) fetched from
`citybake-dev release demo`, baked with every `[extras]` key on and `keep_tiles = true`
(16 tiles) and published as `trial1`; the companion is tile `0_0` of a second bake of the same
fetch with the five fields the program expects (street names, places, roof shape, facade
material, floors), since it checks that exactly those are available.

Finding for the owner: `reader/README.md` (also in the reader package) says the managed example
reads "the fixtures that `citybake-dev fixtures target/reader-cases` writes"; that command
writes the `testdata/` layout, not `anchors`, `mixed`, `graph`, `empty` and `damaged`
`.city.parquet`, which the removed Python script wrote. No tool in the repository writes them
now; this check used the copy kept in `target/reader-cases` (19 December).

## 3.3 Desktop client

`releases/WorldMaps-Windows-x64.zip` (after 65) unpacked with `Expand-Archive` into the empty
`data/64/unpacked-65/` (562 files); Tokyo's `data/baked/tokyo/tiles/3_3.city.parquet` (130,963
bytes) copied to `runtime/data/baked/__worldmaps_check.city.parquet`; `WorldMaps.exe
--self-test` started from `data/64/elsewhere-65/` with `PATH` = `C:\Windows\System32;C:\Windows`
(`data/64/hidden-3.3-65.txt`):

| Check | Result |
|---|---|
| Exit code | 0, after 2.2 s |
| Standard error | empty (0 bytes) |
| `WorldMaps` processes before / after | 0 / 0 |
| Report | `tested: {"origin":"https://worldmaps.localhost","tiles":12,"ready":true,"point":100,"land":267179,"painted":21908,"detail":210,"edge":8000,"stableCamera":true,"triangles":66995}`, the same figures as in `61-desktop-client-build` |

The window, by hand (done by the orchestrator after the first attempt's access request got no
answer): the unpacked `WorldMaps.exe` started from `data/64/elsewhere-window/`; in **Point**
mode the point 35.684° N, 139.754° E entered under "Coordinates & map link" and the size set
to 1000 × 1000 m under "Size & outline" (1 × 1 km, 4 tiles, 5 steps); **Bake area** pressed;
then **View joined map · with terrain**. Screenshots kept in `data/64/window/`.

| Step | Result |
|---|---|
| Run `20261221-103606-1` | done: fetch 206.3 s (network, Overture release over the area and its margin), fetch-terrain 5.0 s, bake 1.0 s, bake-terrain 0.4 s, join 0.4 s, every exit 0 |
| Files written under `runtime/data/baked/` | 4 tiles (city 49,670 to 62,011 bytes, their source tables and terrain tiles) and the joined `map-mxx53dr9-32ea5b7d.city.parquet` (199,014 bytes) and `.terrain.parquet` (104,388 bytes) |
| The panel after the run (`panel-run-done.jpg`) | the run marked done, its five steps listed with times and exit 0, the outputs offered (joined map, tile set, each with terrain) |
| The viewer (`viewer-joined-terrain.jpg`) | 14 draw calls, 373,807 triangles: the Imperial Palace's moats drawn as continuous water around the palace grounds, green and trees inside, the Marunouchi towers to the east standing at their heights, roads and rail along the moats; no hole, no stray polygon, no floating building seen |
| After closing the window | 0 `WorldMaps` processes |

## 4.1 Point sets with terrain, staged baker

`releases/citybake-Windows-x64/citybake.exe` from the repository root (no native-env), the
point steps of `data/63/final.ps1` into `data/64/final-point-65`, then the join of the other
four areas. `citybake-dev compare` against `data/baked/` (`data/64/cmp/65-4.1-*.txt`). The
first run, before 65, gave the same result.

| Compared | Files | Bytes | Result |
|---|---:|---:|---|
| `bangkok/` vs `data/baked/bangkok/` | 405 | 23,374,251 | equal |
| `boston/` | 405 | 17,579,612 | equal |
| `kamikochi/` | 405 | 6,068,862 | equal |
| `osaka/` | 405 | 31,735,998 | equal |
| `tokyo/` | 405 | 29,778,919 | equal |
| joined `<area>.*` (city, terrain, ids, notices, reports) vs `data/baked/<area>.*` | 35 | 92,059,435 | equal |

| Step | 64, staged | 63, build folder |
|---|---:|---:|
| `bake` five areas `--ids --workers 8` | 13.8 s | 13.5 s |
| `bake-terrain` five areas | 44.5 s | 44.2 s |
| `join kamikochi --ids` | 3.3 s | 3.2 s |
| `join bangkok boston osaka tokyo --ids` | 35.0 s | not run in 63 |

## 4.3 Inspections, staged baker

The four files of 25 November (the removed Python baker) copied to
`data/64/inspection-before/`; `citybake inspect bangkok boston osaka tokyo` exit 0, 18 s;
every leaf compared with `data/64/diff-json.mjs` (`data/64/inspect-diff-<area>.txt`):

| Area | Leaves equal | Differing | Only before / after |
|---|---:|---:|---|
| Bangkok | 1,440 | 7 | 0 / 0 |
| Boston | 1,552 | 11 | 0 / 0 |
| Osaka | 1,512 | 10 | 0 / 0 |
| Tokyo | 1,629 | 7 | 0 / 0 |

| Difference | Areas | Before → after | Cause |
|---|---|---|---|
| `tool.name` | all four | `citybake` → `citybake-native` | the program that wrote the file |
| `range_measure.*` (geodesic, planar, area projection, geodesic and local-plane differences: median and max) | all four (5 to 9 leaves each) | relative changes of 1e-3 to 1e-13 in values of 1e-10 m to 333 m, e.g. Bangkok local-plane max 333.5535593928361 → 333.55355939295157 | the projection and geodesic error measures computed by the native baker's math instead of the Python baker's libraries; last digits only |
| `geometry.land_cover_forest_area_per_level_km2[0][3]` | Boston | 242.8374 → 242.8375 km² | the union of the forest polygons on the unit grid (`i_overlay`) instead of GEOS, rounded to 4 decimals: 100 m² in 243 km² |
| `geometry.water_polygon_area_km2_without_physical` | Osaka | 61.2505 → 62.2355 km² (+0.985 km², +1.6 %) | not proven by a probe. Most likely the polygon repair of `60-rust-geometry` (non-zero shells less holes instead of GEOS's `make_valid`) on an invalid non-physical water polygon of the fetch outside the baked tiles. Evidence: in the same file `physical_water_area_km2` (48.227) and `physical_overlapping_other_water_km2` (35.7872) are unchanged, so the added area lies outside the physical water; the bake's water figures for Osaka's tiles (`area_km2_inputs` 12.5431, 571 polygons, 0 repaired, 0 dropped as invalid) are the same before and after `60-rust-geometry` (`data/baked-before/60-rust-geometry/osaka/report.json`); Kamikōchi's inspection was equal in water when 60 compared it with GEOS. No inspection of Osaka by the GEOS build of the native baker is kept, so the old and new figures cannot be compared one polygon at a time without new code |

No difference is in a count, a class table, a name list or a figure the bake writes. The Osaka
water figure is the only geometry figure that moves by more than rounding; it is left to the
owner whether it needs a probe of its own (it reads no file the release writes).

## 5.1 Corner views on the tile sets with terrain

Shot in the first run (before 65; 65 changed no map file, and 4.1 shows the same bytes).
`releases/citybake-Windows-x64/citybake.exe serve --port 8000` from the repository root
(`curl` 200), `node viewer/tools/shoot.mjs --area <area> --view <view> --set --terrain --run
64-seams` from PowerShell, Edge on an RTX 5090 Laptop GPU (hardware), 1600 × 1000; pictures in
`data/screens/64-seams/` (each run rewrites `shots.json`, so it holds the last view only; each
view's log is `data/64/logs/5.1-<area>-<view>.txt`). Every PNG opened and judged against the
`visual-acceptance` seam items and terrain seam items and the general checks G1, G4-G12;
compared by eye with the same view of `data/screens/44-after-set-terrain/` where a shape
needed a second look.

| View | Exit | Ready | Draw calls | Triangles | Judgement |
|---|---:|---:|---:|---:|---|
| `bangkok/seam-river` | 0 | 4,305 ms | 14 | 242,981 | pass: the Chao Phraya one water surface with no line across it; parks, roads and the bridge continuous; no tile border visible |
| `tokyo/seam-expressway` | 0 | 4,751 ms | 14 | 219,349 | pass: the Inner Circular Route's decks straight and level across the frame, piers under them; river and roads continuous; no step or line |
| `osaka/seam-river` | 0 | 4,489 ms | 13 | 230,982 | pass: the Dojima and its branches continuous; decks and the loop ramp whole; the ramp ending north of the tower ends at the same place in the 44 picture (data) |
| `kamikochi/seam-switchback` | 0 | 2,027 ms | 12 | 108,848 | pass: the switchback road follows the slope with no step; no lighter or darker line in the ground's shade; trees on the ground; the stream ending at the bottom is the same in the 44 picture |
| `boston/seam-river` | 0 | 4,029 ms | 15 | 255,093 | pass: the Charles one water surface; the embankment's paths continuous; the lighter green bands are grass beside park, with the same outline in the 44 picture (kinds, not a seam) |
| `boston/seam-harbour` | 0 | 4,037 ms | 15 | 124,132 | pass: harbour water without lines; piers, wharves and the park on the shore whole; 100 tiles and 100 terrain tiles loaded (us1lb, usgs3dep13, glo30) |

The server was stopped after the shots.

## 4.4 World plans

`citybake world plan <name> <choice> --release 2026-11-18.0 --data-dir data/64/world-65
--world data/64/world-recorded.toml` with the staged program after 65; the plans are in
`data/64/world-65/world/plans/`. The kept plans recorded `exclude = ["ATA", "SYR", "IRQ"]`,
but `world.toml` now has `IRN` where they had `IRQ`. So `data/64/world-recorded.toml` is
`world.toml` with `IRQ`, as the plans recorded it. Natural Earth 5.1.2 and the footers cache
of the first run were copied in, so nothing was downloaded: `transfer` of Svalbard
`footer_bytes` 0, `footer_hits` 961. A plan stores its cells as a count only (no list of
cells). So each plan is compared by that count and by the full set of tiles in its
`areas/*.toml`, tile by tile (`data/64/cmp-plans.mjs`, `data/64/cmp-plans-65-*.txt`).

Not remade (the choice is only a tiles file): `japan-bridges`, `japan-deleted`,
`boston-redo`, `seam-c1`.

| Plan | Exit, time | Cells kept → new | Tiles kept → new | Tiles vanished / appeared |
|---|---|---:|---:|---:|
| `svalbard` (box) | 0, 6 s | 6 → 6 | 75 → 75 | 0 / 0 |
| `dateline` (two boxes) | 0, 5 s | 4 → 4 | 240 → 240 | 0 / 0 |
| `boston-c2`, `-c4`, `-c8s1`, `-stop` (box) | 0, 5-6 s each | 6 → 6 | 255 → 255 | 0 / 0 |
| `japan` (country JPN) | 0, 5 s | 1,082 → 1,082 | 45,436 → 45,436 | 0 / 0 |
| `world` (default rule) | 0, 37 s | 269,025 → 269,025 | 9,622,086 → 9,622,086 | 0 / 0 |

Every plan equals the kept plan: no cell appears or vanishes, and no tile. The Boston plans'
pieces differ (4 → 1) because they were made with `download_gb = 0.9`. Pieces are not cells or
tiles and were not compared further.

### The first run, before 65 (kept as a record)

On 7c80ad7 the default world plan differed: 269,025 → 275,667 cells, 9,622,086 → 9,715,547
tiles, 82 tiles vanished, 93,543 appeared. This stopped the check for the owner, and
`65-world-plan-exclusions` fixed it. The listing below groups the differing tiles by the cell
holding each tile's centre (`data/64/cmp-plans-world.txt`), not by the plan's own cells:

| | Cells | Tiles | Where |
|---|---:|---:|---|
| Vanished | 8 | 82 | Antarctica at the prime meridian: cells with south-west corners at lon -0.5 to 0.0, lat -71.75 to -71.25 |
| Appeared | 11,285 | 93,543 | 11,266 cells south of 60° S (Antarctica: along the coast, e.g. lon -100, lat -72 to -75, and 2,904 cells in the two rows at the South Pole, lat -90 and -89.75); 19 cells at lon 35.5 to 36.25, lat 34.5 to 35.75 (the coast of Syria) |

Points tested on Natural Earth 5.1.2 (`data/64/ne-points.mjs`, even-odd test on the GeoJSON,
`data/64/ne-points-4.4.txt`): the centres of two vanished cells (0.125, -71.625) and
(-0.125, -71.625) lie on `ne_10m_land` inside `ATA`; the centre of an appeared pole cell
(-0.125, -89.875) lies on land inside `ATA`.

The cause, found by 65: the planner built the mask of the excluded countries with
`planar::union`, whose grid moved their edges off the pole and the coasts. 65 passes the
countries as read, and the plans above are equal again.

## 6.1 Document

`docs/interim-release.md` gained the section "The archives": the three archive names, what
each holds, the file to read first, Windows x64 and the WebView2 Runtime, `SHA256SUMS.txt`.
Every name it gives looked up among the ZIP entries (`data/64/verify-6.1.ps1`), on the first
archives (`data/64/verify-6.1.txt`) and again on the archives after 65
(`data/64/verify-6.1-65.txt`): 32 of 32 present each time, 0 missing.

| Archive | Names checked | Present |
|---|---:|---:|
| `WorldMaps-Windows-x64.zip` | 9 (`WorldMaps.exe`, `START.md`, `runtime/` client DLL, DuckDB, viewer, overview map, `LICENSE`, `DATA-LICENSE.md`, `licenses/`) | 9 |
| `citybake-Windows-x64.zip` | 16 (`citybake.exe`, `citybake_native.dll`, `citybake.h`, `CityBake.cs`, `duckdb.dll`, five settings files, `areas/`, `viewer/`, `USAGE.md`, `LICENSE`, `DATA-LICENSE.md`, `licenses/`) | 16 |
| `worldmaps-reader-Windows-x64.zip` | 7 (`worldmaps_reader.dll`, `.h`, `MapReader.cs`, `README.md`, `LICENSE`, `DATA-LICENSE.md`, `licenses/`); DuckDB entries 0 | 7 |

## 7.1 The reader's tests

Not run again. `cargo test --locked --release --manifest-path reader/Cargo.toml` passed in
`63-rust-parquet-writer` (`data/63/check-7.1-4.txt`: 9, 3, 2 and 0 tests, all ok). Since
that change (e2e0d5a) no file under `reader/` has changed: `git diff e2e0d5a HEAD -- reader`
is empty. The 13 files 65 changed are the world planner, devkit, docs, specs and the new
`testdata/expected/plan-exclusions.json`, none of which the reader's tests read. `AGENTS.md`
says a passed check is not run again until its code changes. The other checks are not run:
this change edits a document only.

## 4.2 Grid strips, staged baker

The staged program after 65 writes into `data/64/final-grid-65` (`data/64/cmp/65-4.2-*.txt`).
The first run, before 65, gave the same result.

| Check | Result |
|---|---|
| `bake` grid, five areas (`data/46/settings/bake-grid.toml`) | exit 0, 16.4 s (63: 15.7 s) |
| `bake-terrain` grid | exit 1, 14.9 s (63: exit 1, 14.9 s), the same cause as in 60 and 63: Boston's terrain fetch lacks tile 15/9921/12119 |
| `citybake-dev compare data/64/final-grid-65 data/63/final-grid` | equal, 1,945 files |
| `citybake-dev seams data/64/final-grid-65/grid` | 5 strips, 605 tiles, 1,100 borders checked, 0 failing; 53,678 cut ends, 7,973 off the ground, anchors equal 7,973; failures 0 |

## 7.2 Not tested

- Linux: postponed by the project's rules.
- Another machine or another Windows version than this Windows 11 Home.
- A machine without the WebView2 Runtime.
- A built Unity player: the C# programs ran under .NET Framework 4 (`csc` 4.0.30319), outside
  Unity.
- A world run: plans only.
- A fresh network fetch of the test areas: the fetches in `data/raw` were reused.
- Signed executables: none is signed.
- Named views not shot: every view but the six corner views. The corner views were not shot in
  other modes: plain joined files, `&tiles=1`, markings, height-source colouring, or the
  joined files with terrain. They were also not compared pixel by pixel with an accepted image.
  The views were shot on the first run (before 65); 65 changed no file they draw, and 4.1 shows
  the same bytes.
- The desktop client's other panel modes by hand (World grid, painting, saved areas, run
  history), its other sizes and outlines, and a bake of a point outside the test areas.
- The cause of Osaka's inspection water figure (4.3), not probed.
- The world plans whose choice is only a tiles file: `japan-bridges`, `japan-deleted`,
  `boston-redo`, `seam-c1`.
- The grid terrain of Boston (the fetch lacks a z15 tile, as in 60 and 63), so the grid
  terrain of the five areas is not complete.
- The reader's test fixtures `target/reader-cases` were not made again: no Rust tool writes them.
