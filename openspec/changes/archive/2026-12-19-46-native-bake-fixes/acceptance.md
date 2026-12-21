# Acceptance

Measured on this machine (Windows 11), branch `change/46-native-bake-fixes`.

## 2.1 The reference baker and the native-only `[extras]` keys

`src/citybake/settings.py`: `EXTRAS` holds the nine keys, the four native-only ones with the
texts of `native/panel_schema.json` (compared key by key: equal); `check_reference_extras`
stops a bake with one of the four on, called by `run_bake`, `bake_area` and `run_plan` before
any data is read. A native-only key that is off is left out of the notice's settings, as the
native notice leaves it out.

- `citybake bake kamikochi` with the shipped `bake.toml`: 100 tiles; against the native bake
  of the same area the tiles, side files, set descriptor and notice are equal
  (`tools/compare_bakes.py`: only the report and the tile index, removed in 5.1, differ).
- The same command with `building_names = true`: exit 1, `citybake: error: bake settings:
  extras.building_names is on, and only the native baker (citybake-rs) bakes it; set it to
  false to bake with citybake`, and the output folder is not created.
- New tests in `tests/test_settings_tiles.py`, `tests/test_bake.py` and
  `tests/test_world_run.py` pass; `tests/test_serve.py` counts 58 bake settings.
- `tests/viewer_fixture.py` leaves `testdata/viewer/settings.json` unchanged (`git diff`
  empty).
- `docs/game-map-data.md` says which keys each baker bakes.

## 2.2 The nine `[extras]` keys in the native panel

`native/panel_schema.json` gains the five keys both bakers bake, with the texts of `EXTRAS`:
its bake settings go from 53 to 58, in the order of `testdata/viewer/settings.json`, and no
other entry of the file changed (compared with the file at the branch's base).

- `cargo test --locked --release`: the two new tests of `native/panel/config.rs` pass
  (`bake_settings_described_as_the_reference_describes_them`,
  `run_request_sets_an_extras_key_both_bakers_bake`).
- The native server before the change answered a run request that sets
  `bake.extras.street_names` with `400 unknown setting bake.extras.street_names`; after it,
  with 200, and the staged `bake.toml` holds `street_names = true`.

## 2.3 The reference server's refusal reaches its client

`BakeServer.shutdown_request` in `src/citybake_cli/serve.py` shuts the sending side of a
connection first and then reads and drops what the client still sends, until the client
closes or 2 s (`LINGER_S`) pass, before it closes the socket. A request body the handler
never read (a refused request, an unknown route, a body over the limit) no longer resets the
connection before the client has read the answer.

- `pytest -p repeat_plugin --times 50 -x tests/test_serve.py::test_another_site_posts_a_run`
  (a scratch plugin that parametrizes the test 50 times): `50 passed in 26.54s`.
- `pytest tests/test_serve.py`: `26 passed in 17.20s`.

## 2.4 Clippy and the reader's build folder

The loop at `native/lines.rs:140` walks both coordinates with `zip` and `enumerate` instead of
an index; `/reader/target/` is in `.gitignore`.

- `cargo clippy --locked --release --all-targets -- -D warnings`: exit 0.
- `cargo fmt --check`: exit 0.
- `cargo test --locked --release --manifest-path reader/Cargo.toml`: `5 passed`, `2 passed`,
  `0 passed` (three targets), exit 0; `git status --short` then lists no `reader/target/`.
- `cargo test --locked --release --lib`: `32 passed; 0 failed; 1 ignored`.

## 2.5

Removed from `tasks.md`; the checks run in 13.1.

## 3.1 Bytes before the fixes

Native release build of the branch after group 2 (lines.rs loop of 2.4), Python reference of
the same tree, Overture release `2026-11-18.0`, the newest terrain fetch of each area. Every
bake with `--ids --workers 8`; grid mode from a copy of `bake.toml` with `mode = "grid"`.
Folders under `data/baked-before/46-native-bake-fixes/`: `py-point`, `rs-point`, `py-grid`,
`rs-grid` (the five areas), and `py-grid-2`, `rs-grid-2` (Kamikōchi, Osaka and Tokyo again,
see below). Compared with `native/tests/byte_parity.py` and, since it stops at the first
difference, with a scratch script that applies its rule (paths, then SHA-256 of every file
but the reports) and lists every difference.

| Folder pair | Area | Files equal | Differences |
|---|---|---:|---|
| point | Bangkok | 403 (100 city, 100 sources, 100 ids, 100 terrain, 1 set.json, 2 notices) | `tiles/tile-index.json` only in native |
| point | Boston | 403 (same counts) | `tiles/tile-index.json` only in native |
| point | Kamikōchi | 408 (101 city, 100 sources, 101 ids, 101 terrain, 1 set.json, 4 notices; joins included) | `tiles/tile-index.json` only in native |
| point | Osaka | 403 (same counts as Bangkok) | `tiles/tile-index.json` only in native |
| point | Tokyo | 403 (same counts as Bangkok) | `tiles/tile-index.json` only in native |
| grid | strip 100 (Bangkok) | 484 (121 city, 121 sources, 121 ids, 121 terrain) | `tile-index.json` only in native |
| grid | strips -72, 135, 137, 139 | 363 each (121 city, 121 sources, 121 ids) | `tile-index.json` only in native, in each |
| grid | `grid/set.json`, `NOTICE.txt`, `terrain.NOTICE.txt` | 3 | none |
| grid | Kamikōchi join | 0 | reference joined the city alone (`kamikochi.city.parquet`, `.ids.tsv`, `.NOTICE.txt`); the native join stopped: `kamikochi: …\grid\137\7_4009.terrain.parquet: The system cannot find the file specified` |
| grid-2 | strips 135, 137, 139 | 363 each | `tile-index.json` only in native, in each |
| grid-2 | `grid/set.json`, `NOTICE.txt` | 2 | none |
| grid-2 | Kamikōchi join (city) | 3 (city, ids, notice) | none |

- `byte_parity.py py-point rs-point` exit 1: `ValueError: missing [], extra
  [WindowsPath('bangkok/tiles/tile-index.json'), …]` (one per area); the same for the grid
  folders.
- Terrain in grid mode: only Bangkok's fetch (`2026-12-07`) holds the grid tiles' elevation
  tiles. For Boston (`2026-12-07`), Kamikōchi, Osaka and Tokyo (`2026-11-28`) both bakers
  stop, e.g. Boston `the tiles reach past the terrain fetch … (level mapterhorn z15 needs
  tile 15/9921/12119, which the fetch did not ask for)` against native `boston: fetch does not
  cover z15 [9921, 12126]`; Kamikōchi `dem1a_png z17 needs tile 17/115626/51350` against
  `fetch does not cover z17 [115626, 51374]`. A grid also takes terrain of one fetch date only
  (both bakers refuse the `2026-11-28` areas beside Bangkok's `2026-12-07` tiles), so the
  three were baked again in `*-grid-2`, where their terrain stops the same way. No terrain
  fetch was made (network, `data/raw/`).
- Difference found beside the tile index: in a grid whose `set.json` has a terrain part (from
  Bangkok), the native join of an area without terrain tiles stops on the missing terrain
  file, where the reference joins the city alone. Not part of this change's fixes.
- Times on this machine (`data/46/logs/3.1/steps.txt`): reference point bake of the five
  areas 45.5 s, point terrain 207.0 s; native 15.6 s and 44.6 s; grid city bakes 52.4 s and
  17.3 s.

## 4.1 A wide chunk across a strip's meridian

`wide_chunk` in `native/tests/offline.py`: a grid set of one chunk of 8 x 8 tiles of 4 km
(32 km wide), i from -4 to 3 on the central meridian of strip 8 at 47° N, with a building
7 m across (`b-edge`), a tree (`t-edge`) and a crossing (`rp-edge`) 2 to 9 m south of the
middle of the chunk's north edge; both bakers bake it with ids, and the case compares the
identifiers in the id files. `offline.py` runs it after `verify`.

- Run of the case alone (scratch runner importing `offline.wide_chunk`), native build of the
  branch after group 2: `wide chunk: objects at the north edge held {'reference': ['b-edge',
  'rp-edge', 't-edge'], 'native': []}`.

## 4.2 The read box is the box of the border

`read_box` in `native/raw.rs` (the box of `acquire::border` of the chunk's rectangle widened
by the read margin, at steps of 100 m) gives the box a chunk's rows are read from; the fetch
check in `native/pipeline.rs` takes the same box. `Grid::bbox` stays for the header's `box`.
`wide_chunk` now asserts that both bakers hold the three objects and that the folders are
byte-equal (`compare_files`).

- `cargo test --locked --release --lib`: `test tests::read_box_reaches_the_north_edge_of_a_wide_chunk ... ok`,
  `32 passed; 0 failed; 1 ignored` (the build also held the code of 5.1 and 6.1 to 6.3).
- `wide_chunk` alone with that build: `wide chunk: objects at the north edge held
  {'reference': ['b-edge', 'rp-edge', 't-edge'], 'native': ['b-edge', 'rp-edge', 't-edge']}`,
  `wide chunk files equal: {'city.parquet': 64, 'ids.tsv': 64, 'sources.parquet': 64,
  'NOTICE.txt': 1, 'set.json': 1}`.
- Computed with the reference's projection (chunk 32 km wide on the meridian, read margin
  10 m): the corner box ends short of the middle of the north edge by 14.42 m at 35.7° N,
  20.06 m at 45°, 21.51 m at 47° and 34.72 m at 60°.

## 4.3 The read box in the documents

`docs/native.md` (the reader paragraph of "Implementation and operating limits") names the
read box: the border of the chunk's tiles widened by the read margin (`tiles.margin_m` for
segments, 10 m for every other type), taken at points at most 100 m apart, the shortfall of
the corner box (about 20 m at 45° N for 32 km, computed), the fetch check by the same box,
and the header's `box` as the corner box.

## 5.1 No tile index from the native bake

`write_tile_index`, `TILE_INDEX`, its call after the validation of a grid's tiles, its place
last in the publication order (`Stage::publish`), the removal of a leftover index when a join
drops the tiles, and the test `tile_index_tracks_published_city_files` are gone from
`native/pipeline.rs`; the rollback test is kept without the index as
`stage_rolls_back_when_set_metadata_cannot_be_installed`. New `native/tests/file_names.py`
bakes Kamikōchi from its fetch with both bakers in point and grid mode and compares the lists
of file names.

- `cargo test --locked --release --lib`: `stage_rolls_back_when_set_metadata_cannot_be_installed ... ok`.
- `python native/tests/file_names.py target/release/citybake-rs.exe data/46/names`: `point:
  303 reference files, 303 native`, `grid: 366 reference files, 366 native`, exit 0.

## 5.2 The viewer reads the folder's listing only

`discoverTiles` in `viewer/folders.js` reads the folder's listing alone; `tilesOfIndex` is
gone from `viewer/tiles.js`. The two index tests of `viewer/startup.test.mjs` are replaced by
one: a folder whose listing names ten tiles and a `tile-index.json` that names three of them
is opened with the ten, and the only request is the folder's (a refused listing still fails
with its status).

- `node --test "viewer/**/*.test.mjs"`: `tests 478`, `pass 478`, `fail 0`.

## 5.3 The index in the documents

`docs/data-layout.md` (point sets and grid strips: no file lists the tiles) and
`docs/viewer.md` (the tiles are those the folder's listing names) no longer name the index.

- `grep -n "tile-index" docs/data-layout.md docs/viewer.md`: no line, exit 1.

## 5.4 Native sets in the viewer

Served by `python -m http.server 8000` from the repository root, opened in the browser pane
(800 x 600), native bakes of 5.1 (`data/46/names/`, no `tile-index.json` in either folder),
`&tiles=1` drawing the tile borders. The page's state and its resource list were read after
loading.

| View | Tiles in the folder | Loaded | Requests for the tiles | Picture |
|---|---:|---:|---|---|
| point set `?file=/data/46/names/native-point/kamikochi/set.json&tiles=1` | 100 | 100 | `…/kamikochi/tiles/` only | 10 x 10 tiles with borders, every one drawn (forest, the river, the lake, the open ground around Kamikōchi); no blank square |
| grid strip `?file=/data/46/names/native-grid/grid/set.json&strip=137&tiles=1&window=20000` | 121 | 121 | `…/grid/137/` only | 11 x 11 tiles with borders, every one drawn; no blank square |

Views not taken: the named views of `views.json`, terrain, and any set of another area.

## 6.1 Header settings in the reference's form

`header_settings` in `native/pipeline.rs` builds the header's settings field by field as
`header_dict` does: `unit_m`, `block_m`, `zstd_level` of `[format]`, the five keys of
`[buildings]`, `road_classes` and `rail_classes` (`"all"` when left out) and `graph` only when
on, the closed tables `[tolerance_m]`, `[green]`, `[heights]` and `[walls]` as validated, and
`infrastructure` only with types, each type once in the type table's order. Case
`infrastructure_order` in `native/tests/offline.py`: the synthetic area of 4 x 4 tiles with a
power line and a tower added, `types = ["tower", "power", "tower"]`.

- `infrastructure types in another order, files equal: {'NOTICE.txt': 1, 'set.json': 1,
  'city.parquet': 16, 'ids.tsv': 16, 'sources.parquet': 16}`; the reference tile's header
  holds `["power", "tower"]`.

## 6.2 Coordinates beyond the cut's range

`check_range` in `native/grid.rs` refuses a coordinate at or beyond 2^29 units, rounded as
`quant` rounds it and checked before `quant` (which saturates at the range of `i32`): for a
point, for every part of a line before it is simplified and cut, for the outer ring of every
polygon after projection, and for every road before the height solver. Case
`coordinate_range`: a grid tile of 1 km in strip 8 at 47° N, unit 0.001 m, one building.

- Reference: `coordinates must lie within +-536870912 units to be cut`; native exit 1:
  `citybake-rs: far: …\building.parquet row 0: coordinates must lie within +-536870912
  units to be cut`; no `*.city.parquet` in either output folder.
- A first form of the check, on the quantized vertices, let the native bake write an empty
  tile: the saturated ring had no area and was dropped before the check. The check is now
  made in metres before quantizing.

## 6.3 Edges along one line

`crossings` in `native/network.rs` asks GEOS for the intersection of two edges whose cross
product is 0 and takes its first coordinate (`first_shared`), then the fraction along each
edge; parallel edges that do not meet are skipped. Case `edges_along_one_line`: a level-1
road drawn on a level-0 railway of one edge of 200 m (the same points in degrees), and a
level-1 road 5 m beside another railway of one edge.

- Heights in dm, both bakers: `'s-on': [75, 65, 65]` (7.5 m at the road's first vertex, an
  end of the stretch), `'s-beside': [65, 65]`; `files equal: {'NOTICE.txt': 1, 'set.json':
  1, 'city.parquet': 16, 'ids.tsv': 16, 'sources.parquet': 16}`.
- With the collinear branch disabled for one build (the pair skipped as before), the native
  gave `'s-on': [65, 65]` against the reference's `[75, 65, 65]` and the case failed; the
  branch was restored (file compared equal to the saved copy) and the build redone.

## 6.4 The three in the documents

`docs/native.md`, in the paragraph on what the native baker does as the reference does
("Implementation and operating limits"), names the crossing of edges along one line, the
header settings built as `header_dict` builds them, and the refusal of coordinates at or
beyond 2^29 units before cutting.

## Runs after the code of 4.2 to 6.3

- `cargo build --locked --release`, `cargo fmt --check`, `cargo clippy --locked --release
  --all-targets -- -D warnings`: exit 0 each, on the final code.
- `cargo test --locked --release --lib`: `32 passed; 0 failed; 1 ignored` (before the range
  check was moved before quantizing; the unit tests do not cover it).
- `python native/tests/offline.py target/release/citybake-rs.exe` (the whole script: the
  sizes 500, 1 000 and 2 000 m of `verify`, then the four new cases): exit 0; `verify`
  compares the folders with `compare_files`, which a `tile-index.json` made fail before 5.1.
- `ruff format --check` and `ruff check` on `native/tests/offline.py`,
  `native/tests/file_names.py` and `src/citybake_cli/serve.py`: exit 0.

## 8.1 Limits on native requests

`native/web.rs`: the client is built by `client(connect, wait)` with a connect limit and a
limit on the wait for the next data of a response (reqwest's `read_timeout`, per read). With
`s3_connect_s = 0` the connect limit is `CONNECT_S` (30 s), with `s3_request_s = 0` the wait
limit is `WAIT_S` (120 s); a positive setting is taken as given (for `s3_request_s` it stays
the limit on the whole request too, as before). Tests in `web::limits`, with a server on a
loopback port and limits of 0.4 s set by the test (`client_attempts = 2`, `type_retries = 1`):

- `cargo test --locked --release --lib web::limits -- --nocapture`: `3 passed`.
- A server that reads the range request and sends nothing:
  `stalled_peer_ends_each_attempt_at_the_limit`, four connections accepted, the error
  `Parquet range: error sending request for url (…): operation timed out` after 1.84 s
  (four attempts of 0.4 s and pauses of 0.1, 0 and 0.1 s), and three entries in `retries`,
  each with `"type":"Parquet range"`.
- A 206 response of 1 000 bytes sent in 40 pieces, one every 0.04 s:
  `steady_download_longer_than_the_limit_is_not_cut`, `1000 bytes in 1.63s` (four times the
  limit), no retry.
- `shipped_settings_give_the_own_limits`: the shipped `fetch.toml` gives 0 for both, and the
  limits are 30 s and 120 s.
- Not tested: a whole native fetch against a stalled server (the error of a fetch names the
  Overture type through `fetch <type>` above the request's `Parquet range`), and the 30 s
  connect limit (no unreachable peer was set up).

## 8.2 The comments of `fetch.toml`

The comments of `s3_connect_s` and `s3_request_s` say that 0 is the S3 client's own limit for
the Python baker and 30 s to connect, 120 s of waiting for the next data for the native one.

- `pytest -q tests/test_fetch.py -k "settings or fetch_toml" tests/test_tomlwrite.py::test_shipped_settings_files`:
  `9 passed` (among them `test_repository_fetch_toml_holds_the_defaults` and
  `test_shipped_settings_files[fetch.toml]`).

## 8.3 Staging under fixed names, behind a lock

`web::Staging` (`native/web.rs`) stages `dest` as `.<name>.partial` beside it while the
process holds an exclusive `fs2` lock on `.<name>.lock`; before staging it removes a leftover
of that name and puts back a destination a stopped replacement left in `.<name>.old`; it
removes the folder and the lock file when dropped. `web::publish` moves the old destination
to `.<name>.old` instead of a random folder. Users:

- fetch (`acquire.rs`): `raw/<area>/.<release>.partial`; the shared scan file and DuckDB's
  spill folder in `.work/` of the first area's partial folder, removed before publishing
  (`db::Db::new` now takes the work folder from its caller and removes it when dropped,
  instead of a random folder under `data/duckdb/`); the footer cache writes
  `.<key>.footer.partial` under `.<key>.footer.lock` and skips the cache when another
  process holds it;
- terrain fetch (`elevation.rs`), base map and panel runs (`web.rs`, `panel/jobs.rs`) through
  `web::staging`;
- city bake, terrain bake and join (`pipeline::Stage::new(root, name)`): `.<area>.partial`,
  `.<area>.terrain.partial`, `.<area>.join.partial` in the output folder;
- publication (`publish.rs`): `<root>/.<dataset>.partial`;
- world (`world.rs`): the plan through `web::staging`, the run's step areas in
  `data/world/.<plan>.run.partial`, the outline and footer files as `.<file>.partial`
  renamed (under `run.lock`); inspection (`analysis.rs`): `data/duckdb/.<area>.partial`.

Tests:

- `cargo test --locked --release --lib -- staging stage_rolls raw_integrity abi_lifecycle`:
  `4 passed`, among them the new `web::staging_under_a_fixed_name_behind_a_lock` (leftover
  partial removed, `.old` put back, a second staging refused with "another process is
  writing", nothing but the destination left after publishing).
- New `native/tests/leftovers.py`: per command, an undisturbed run, then a run killed once its
  lock exists, the same command started meanwhile, and the killed one run again; slow local
  servers (0.25 s per range read or tile) for the fetch, world run and terrain fetch,
  Kamikōchi's fetch in `data/raw/` (read only) for the bake and the publication. Output in
  `data/46/leftovers/`, log `data/46/logs/8.3-leftovers.txt`, exit 0:

| Command | Second run started meanwhile | Left by the killed run | Run again |
|---|---|---|---|
| `fetch demo` | `fetch of demo: another process is writing …\raw\demo\2099-01-01.0` | `raw/demo/.2099-01-01.0.lock`, `.2099-01-01.0.partial` (with `.work/duckdb`, `plans`) | 21 files equal to the undisturbed run's (manifests without times), nothing else |
| `world run w` | `another world operation is running` | `world/.w.run.lock`, `.w.run.partial`, `world/raw/w-0001/.2099-01-01.0.lock`, `.partial` | 24 files equal, nothing else |
| `fetch-terrain tiny-tokyo` | `terrain fetch of tiny-tokyo: another process is writing …\terrain\2026-12-18` | `.2026-12-18.lock`, `.2026-12-18.partial` | 3 files equal, nothing else |
| `bake kamikochi --ids` | `bake of kamikochi: another process is writing …\b2\kamikochi` | `.kamikochi.lock`, `.kamikochi.partial/kamikochi/tiles` | 303 files equal, nothing else |
| `publish … set1 --area kamikochi` | `publication of set1: another process is writing …\p2\set1` | `.set1.lock`, `.set1.partial/set1/tiles/…` (29 tiles copied) | 202 files equal, nothing else |

- Not tested: the terrain bake, the join and the base map killed (they use the same
  `Stage` and `Staging` as the bake and the fetch); a kill during a publication's final
  renames (`.old` restored only in the unit test); a world run's second process names
  `run.lock`'s message, which names no folder. The panel's `run.json` is still written
  through a random temporary file (`panel.rs`, `atomic`), which only the panel's own server,
  under `server.lock`, writes. On Linux the lock file removed at the end could let a process
  that opened it before lock a file no longer named (not built or run there).
- `native/tests/workflows.py` (which also runs native fetches) was not run.

## 8.4 Limits and staging in the documents

`docs/fetch.md` (Retries: the native limits of 30 s and 120 s when the settings give 0; No
partial result: the native lock `data/raw/<area>/.<release>.lock`, the leftover removed,
`.work/` in the first partial folder) and `docs/native.md` (Downloads: the two limits per
request; Implementation and operating limits: every staging name, the lock, the leftover and
`.old` rules, the message of a second process).

- The names in the documents against those written: `raw/demo/.2099-01-01.0.partial` and
  `.lock`, `raw/tiny-tokyo/terrain/.2026-12-18.partial`, `.kamikochi.partial`,
  `.set1.partial`, `world/.w.run.partial` appear in the log of 8.3; the terrain bake's
  `.<area>.terrain`, the join's `.<area>.join`, the inspection's `data/duckdb/<area>`, the
  base map's and the plan's names were read in the code (`format!("{name}.terrain")`,
  `format!("{name}.join")`, `Staging::new(&args.data_dir.join("duckdb").join(name))`,
  `staging(&dir)`), not seen on disk.

## 9.1 A marked piece skipped by the native world run

`execute_with` in `native/world.rs`: a piece whose `done/<piece>` names the plan's release
counts as done (`update("published", tiles, done)`, `pieces_done` and the new
`pieces_skipped` in the result) without reading its tiles; with the new `--recheck`
(`native/lib.rs`) it is checked like the others, its marker removed when a tile is not done,
and a marker of a piece that passes is not written again. `native/world/regions.rs`: a band's
plan and markers stay in `data/world/regions/<region-…>/` instead of a temporary folder, its
name also taken from the output folder and the bake settings text, so that a request made
again skips the marked pieces; the run's work folder is `data/world/.<plan>.run.partial`.
`native/tests/workflows.py`: the steps that delete or damage a tile of a marked piece run
with `--recheck` (not run, see 8.3).

- `cargo test --locked --release --lib -- marked_pieces`:
  `world::marked_pieces_count_as_done_without_a_tile_read ... ok`: a plan of two marked
  pieces (2 and 3 tiles) with no grid and no raw folder; the progress callback gets
  `("published", 2, 2)` and `("published", 3, 5)`, the result `done 5`, `baked 0`,
  `pieces_skipped 2`, no `baked/` or `raw/` made, the markers unchanged.
- On the synthetic plan of 9.2: deleted tile left alone without `--recheck`
  (`{'baked': 0, 'done': 6, 'pieces_done': 2, 'pieces_skipped': 2, 'tiles': 6}`), baked again
  with it, and a finished plan run with it bakes nothing and keeps its markers (see 9.2).
- Departure: in a regional panel run the markers were in a temporary folder removed after
  each band, so nothing was skipped on a repeated request; the band folders now stay (a few
  kilobytes each) in `data/world/regions/`. The panel request has no `recheck` field; a
  regional run takes `--recheck` only from the command line arguments.

## 9.2 The same in the reference

`run_plan` in `src/citybake_cli/world.py` takes `recheck`; `citybake world run --recheck`
(`commands.py`). A marked piece is logged `marked done, not read` and counted in
`pieces_skipped`; the module's docstring says the rule. Existing tests changed for the rule:
`test_progress_printed` (the totals' `pieces_skipped`) and
`test_marked_extras_resume_and_publish` (the damaged companion and the changed extras of
marked pieces are found with `recheck=True`).

- `pytest -q tests/test_world_run.py`: first run `1 failed, 16 passed` (the marker of the
  rechecked piece was not written again after its marker was removed); fixed, then
  `test_marked_piece_skipped` alone `1 passed`. New tests: `test_marked_piece_skipped`
  (deleted tile: no fetch, no bake, `done_tiles` not called without `recheck`; with it one
  tile baked, the grid equal to the uninterrupted run's, the markers' bytes kept) and
  `test_recheck_of_a_finished_plan` (nothing baked, markers' bytes and times unchanged).
- New `native/tests/world_resume.py` (both bakers, a synthetic release in a local folder, a
  plan of six 1 km tiles in two pieces): `first run: files equal {'city.parquet': 6,
  'sources.parquet': 6, 'NOTICE.txt': 1, 'set.json': 1}, markers ['w-0001', 'w-0002']`;
  `deleted 135\-18_3874.city.parquet: skipped by both`; `--recheck after deleting …: files
  equal {…}, markers ['w-0001', 'w-0002']`; `--recheck of the finished plan: files equal
  {…}`, the markers' times unchanged in both; exit 0. The bakes' reports are left out of
  the comparison: the reference names them per step (`w-0001-s001.report.json`), the native
  baker per piece (`w-0001.report.json`), as before this change.

## 9.3 The rule and the option in the documents

`docs/world.md` (Done tiles, `--recheck`, Baking tiles again, and under Japan the cost of a
full check) and `docs/native.md` (the world paragraph of Downloads, and the regional request).

- The cost of a full check of the Japan grid is the measurement of the design (the reader
  over 400 tiles of 45 436 chosen at random: 13.08 ms a tile on a first pass, 6.73 ms on a
  second) with the total, 306 s, computed; no full check of the 45 436 tiles was run here
  (it would read `data/world/`, and the native run writes its work folder there).
- The commands as written, on the synthetic plan of 9.2:
  `citybake world run w --recheck --data-dir data/46/resume/py`: `plan w: 2 of 2 pieces
  done, 0 tiles baked in this run`, exit 0; `citybake-rs world run w --recheck --data-dir
  data/46/resume/rs`: `{"baked":0,"done":6,"pieces_done":2,"pieces_skipped":0,"tiles":6}`,
  and without `--recheck` `"pieces_skipped":2`, exit 0.

## 11.1 GEOS of the native baker recorded

`licences.toml`: a `[[bundled]]` entry `package = "citybake-native"`, component GEOS 3.14.1
(`geos-*.dll` and `geos_c-*.dll` beside `citybake-rs.exe`, the files of `shapely.libs`),
`LGPL-2.1-only`, with the reason (the same exception, used the same way; the reader holds no
GEOS) and the duties of the Shapely entry. `THIRD-PARTY-NOTICES.md`: a row in the table of
bundled components and a paragraph under "GEOS: what is owed when it is handed on".
`tests/test_dependency_licences.py::test_bundled_components_are_listed` also asserts the
native entry (one, LGPL-2.1-only, duties with "replace" and "LGPL-2.1 text", reason naming
the reader).

- `pytest -q tests/test_dependency_licences.py`: `17 passed`.

## 11.2 The GEOS line of `AGENTS.md`

"the one exception is GEOS, inside Shapely and as a separate library file of the native
baker, never part of the reader or of a game that holds the reader alone." (`AGENTS.md` is
not tracked.)

## 11.3 The reader's package holds no GEOS

`tools/package-native.ps1 -Reader` ends by listing the output's files and stops when one is a
GEOS library (`geos*.dll`, `libgeos*.so`/`.dylib`), naming it. No PowerShell 7 is on this
machine; the script was run with Windows PowerShell 5.1, after
`cargo build --manifest-path reader/Cargo.toml --target-dir target --locked --release`.

- `powershell -NoProfile -ExecutionPolicy Bypass -File tools/package-native.ps1 -Reader
  -Output data/46/pkg/reader`: exit 0; the package holds `DATA-LICENSE.md, LICENSE,
  MapReader.cs, README.md, worldmaps_reader.dll, worldmaps_reader.h` and `licenses/` (73
  entries), no GEOS file.
- The same with `-Output data/46/pkg/reader-geos` after copying
  `geos_c-6dd9fd915eef8a7928285416bef1e666.dll` into it: exit 1, `The reader's package must
  hold no GEOS file: D:\SideProjects\3DMap\data\46\pkg\reader-geos\geos_c-6dd9fd915eef8a7928285416bef1e666.dll`.
- Not tested: the baker's package (`package-native.ps1` without `-Reader`), unchanged.
- The reader built with `--target-dir target` left a second copy of shared crates in
  `target/release/deps`, after which the native build failed with "multiple different
  versions of crate `arrow_schema`"; the reader build's 229 files (by time) were removed from
  `target/release` and the native crate built again. Build the reader into its own folder.

## Group 7: the fixture and the runs

New `native/tests/terrain_parity.py` (cases `fetch`, `edge`, `anchors`, `city`, `join`), both
bakers by their command lines on copies of one prepared folder, compared with
`compare_files` (paths and SHA-256 of every file but the reports). Fixtures: a Mapterhorn
server near Boston whose zoom 15 lacks the column x = 9915 (tiles of 20 m) and whose zoom 14
is whole (30 m); the reference's tiny Tokyo and far Tokyo areas in strip 139 with a deck of
the first landing in the second's tile (`far_pair`); a synthetic release (`rich_rows` and a
bridge from y = −150 m to 150 m) for city bakes. Runs:
`terrain_parity.py target/release/citybake-rs.exe data/46/terrain fetch edge` (log
`data/46/logs/7-edge.txt`) and `… data/46/terrain-anchors anchors city join` (log
`data/46/logs/7-anchors.txt`), exit 0 each, with the native build of all of group 7.

## 7.1 A fetch with an edge at its finest zoom

Case `edge`: the area `edge` (150 × 120 m, four point tiles of 100 m, terrain spacing 0.5 m)
centred on the border of the zoom-15 columns 9915 (absent) and 9916 (stored), whose zoom-14
tiles differ (4957, 4958). "Fetch made before": the reference's fetch with the zoom-14 tiles
under column 9916 taken out of the folder and its manifest.

- Reference bake on it: finishes; `161604 points, 2412 without data, 0 east of the absent
  column from zoom 14` (the points within half a pixel of the absent column, on both sides).
- Native bake on it before 7.2: simulated by one build with every level strict (the rest of
  the code as final; the line put back and the crate built again):
  `citybake-rs: edge: the tiles reach past the terrain fetch in …\2099-01-02 (level z14 needs
  tile 14/4958/6060, which the fetch did not ask for)`, exit 1, no terrain tile written. The
  message is the new one of 7.2; the stop at the coarser zoom is the old behaviour.

## 7.2 Strict levels

`Level::strict` in `native/terrain.rs` (every GSI level and Mapterhorn's finest zoom): a tile
the fetch does not list stops the bake only there (`NotCovered`), elsewhere it holds no data.
The stop names the folder, the area (prefix) and `citybake-rs fetch-terrain <area> --force`,
as the reference's message does.

- Fetch made before: `files equal {'set.json': 1, 'NOTICE.txt': 1, 'city.parquet': 4,
  'terrain.parquet': 4}`.
- The area widened to 2 400 m past its fetch (spacing 5 m): both exit 1, writing nothing;
  reference `the tiles reach past the terrain fetch in …\raw\edge\terrain\2099-01-02 (level
  mapterhorn z15 needs tile 15/9914/12120, which the fetch did not ask for); run `citybake
  fetch-terrain <area> --force``, native the same with `edge:` before it and `citybake-rs`.
- `cargo test --locked --release --lib -- terrain web codec seams stage`: `12 passed`.

## 7.3 The coarser tiles beside an absent one

`_fetch_mapterhorn` (`src/citybake_cli/terrain_fetch.py`) and the native fetch
(`native/elevation.rs`) also ask, at each coarser zoom, the tiles under the stored tiles that
share an edge or a corner with an absent one. New reference test
`test_stored_tile_beside_an_absent_one`.

- Case `fetch` (area 3.6 km wide over columns 9914 to 9919, both fetches by their command
  lines from the local server): `both store 7 tiles (1 absent): zoom 15 columns [9914, 9916,
  9917, 9918, 9919], zoom 14 columns [4957, 4958]; 1 zoom-14 tiles more than before`; none
  under column 9918 (zoom 14 column 4959). The fixture's fetch stores one tile more.
- `pytest -q tests/test_terrain_fetch.py`: `43 passed`.

## 7.4 The terrain from that fetch

- Case `edge`, "fetch as made now": `161604 points, 0 without data, 402 east of the absent
  column from zoom 14` (the band of column 9916 beside 9915 takes the zoom-14 height, 30 m);
  `files equal {'set.json': 1, 'NOTICE.txt': 1, 'city.parquet': 4, 'terrain.parquet': 4}`.

## 7.5 Anchors from the strip's terrain tile

`Held` (`native/terrain.rs`, the reference's `HeldTerrain`): in a strip, an anchor cell the
fetch does not cover (`Fetch::cell`, which names the zoom-12 tile of all four points first)
takes its four points with their header entries from the terrain tile holding it; a source
the fetch lacks is listed after the fetch's, as that tile gives it, with `points` 0; a cell no
tile holds is written as not baked and counted (`anchor_cells_without_terrain`, new in the
native report beside `missing_anchor_cells`). The grid's `set.json` lists those sources too,
in the table's order.

- Case `anchors`, far area then tiny area: `after tiny-tokyo: files equal {'city.parquet': 15,
  'terrain.parquet': 15, 'set.json': 1, 'NOTICE.txt': 1}`, the tiny area's edge tile
  `227_39502` with anchor sources `[1, 1, 1, 1]` (the far tile's points).
- Tiny area first: its tile holds `[-1, -1, -1, -1]`, both reports `anchor cells without
  terrain 1`.
- The far area's tiles renamed to sources `elsewhere-<n>` before the tiny area's bake: files
  equal, anchor sources `[2, 2, 2, 2]`.

## 7.6 Other areas' tiles brought up to date

The native terrain bake's last step in a strip (`anchor_changes`, `rewritten`,
`codec::rewrite_header`, which `set_seams` now also uses): every other terrain tile of the
strip that no longer answers its city tile's anchors or holds an anchor in a tile of this bake
gets its header written again into the stage; the report counts them
(`tiles_brought_up_to_date`).

- Case `anchors`, tiny area then far area: `after far-tokyo: files equal {'city.parquet': 15,
  'terrain.parquet': 15, …}`, the tiny area's tile now `[1, 1, 1, 1]`; both reports `anchor
  cells without terrain 0, tiles brought up to date 1`. In the other order the far area's
  bake brings nothing up to date (`0`), files equal after each bake.

## 7.7 The city bake answers the strip's terrain tiles

`terrain::answer_city_tiles` at the end of a native city bake in a strip (`pipeline.rs`,
after the validation of the strip's tiles) and `terrain::sources_after_headers` before the
grid's `set.json` is written.

- Case `city`: areas `south` and `north` of strip 139 (tile lists either side of the bridge),
  city tiles without features and terrain of both baked by each baker (`files equal
  {'city.parquet': 27, 'terrain.parquet': 27, 'set.json': 1, 'NOTICE.txt': 1}`), then the
  city of `south` baked from the release: `files equal {'city.parquet': 27,
  'sources.parquet': 12, 'terrain.parquet': 27, 'NOTICE.txt': 2, 'set.json': 1}`; three
  terrain tiles of `south` now hold anchors (`229_39503`, `229_39504`, `229_39505`).

## 7.8 The terrain join's anchors

`terrain::join` keeps, per cell, the first tile's baked points (a cell held as not baked by
a tile stays not baked) and, when the terrain bake joins, samples the anchors no tile holds
from its fetch (`Sampler`), else from the strip's terrain tile, else not baked; `citybake-rs
join` passes no sampler.

- Case `join`: area `joined` (point mode, 200 m, `join = true`, `keep_tiles = false`), city
  baked and joined (`files equal {'city.parquet': 1, 'NOTICE.txt': 1}`), then terrain baked
  and joined: `files equal {'city.parquet': 1, 'NOTICE.txt': 2, 'terrain.parquet': 1}`; the
  joined file's anchors `cells [10, -20, 10, 20], sources [1, 1, 1, 1, 1, 1, 1, 1]`, sampled.

## 7.9 The documents

`docs/terrain.md`: the coarser tiles beside an absent one (Mapterhorn), the levels that stop
the bake in both bakers, a bullet "Both bakers" on the native anchors, the join's rule for two
tiles of one cell. `docs/native.md`: the paragraph after the commands of "Bake and read"
(anchors in the terrain bake, the city bake and the join, the strict levels, the coarser
tiles of the fetch), without the advice to bake the terrain again after road cuts change.

- `grep -n "Repeat terrain" docs/native.md`: no line.

## Not tested in group 7

- Two tiles' baked points for one cell in a join (the first kept) and a city bake that adds a
  source to the grid's terrain part (`sources_after_headers` growing): not reached by the
  fixtures.
- Departure, recorded in `docs/terrain.md`: where copied points of several tiles of one
  chunk name two or more sources the fetch lacks, the native tile lists them in the order of
  its own anchors, the reference in the order of the chunk's anchors.
- A real terrain fetch with an edge at its finest zoom, GSI fixtures with an edge (only
  Mapterhorn has coarser zooms), and the test areas' terrain after these changes (12.1).
- `native/tests/leftovers.py` was reformatted after its run (its slow tile route written as
  a function instead of a lambda, same behaviour) and not run again; `cargo fmt` was run after
  the last build, formatting only.

## 10.1 The repository's damaged and golden files in the reader's tests

New `reader/tests/fixtures.rs`: `every_damaged_file_is_refused` (the 33 files of
`testdata/damaged`) and `every_golden_city_file_is_read` (the 18 city files of
`testdata/golden`), each by two reads: "whole" (`codec::inspect` and `codec::decode` of every
row, the path of `citybake-rs dump` and `stats`) and "typed" (`read_memory` with every layer,
the path of a game's read). Run on the reader as it was before group 10 (its DLL kept as
`data/46/reader-before/worldmaps_reader.dll` for 10.4):

- `cargo test --locked --release --manifest-path reader/Cargo.toml --test fixtures`: exit 101,
  `0 passed; 2 failed`:
  - `whole read: 23 of 33 damaged files read` (the three `graph-node` files `-alone`, `-gap`,
    `-order`, both `infrastructure` files, the three `joined` files, the nine `tile_anchors`
    files but `key-without-distance`, and the `corner-disagrees` and `extent-disagrees`
    variants of `tile_grid`, `tile_handmade` and `tile_point`); `typed read: 23 of 33`, the
    same files.
  - `whole read: 2 of 18 golden files refused: ["full.city.parquet (unknown layer)",
    "road_points.city.parquet (missing list zs)"]`; `typed read: 1 of 18`, `road_points`
    only (the typed read skips the group of layer 99).

## 10.2 The reference reader's checks in the native reader

`reader/src/codec.rs`, with the messages of `src/citymap/reader.py` and a row group named as
it names one (`row group <i> (layer <name>, block <b>): …`):

- The city header (`directory`, so `inspect`, `wm_verify_city` and every selective read):
  after the existing checks, `tile_grid` (no `tile` beside it, `extent_m` on tile borders,
  `block_m` whole tiles), `tile` (mode, strip, an edge of whole units, `corner` i and j times
  the edge, `extent_m` the tile's square), and the shapes of `cut_anchors` and
  `anchorless_rows`; the row groups: the same layer and block twice in a row, layers out of
  order.
- A row (`decode`): part sizes and roles of one length, xs and ys of one length, no feature
  without parts or part without vertices, the roles a layer allows (0 and 1; 0 to 3 in
  infrastructure, one geometry per row), part sizes adding up to the vertices, the first
  vertex at (x0, y0), a layer column null in its own layer or of another type, the line piece
  columns all four or none with a key and a distance null together, the road graph's columns
  both or neither, spans, heights (one elevation at most for a terrain point) and nodes
  (inside the feature, increasing, not negative).
- Across the rows read (`Across`): the node numbers first appearing as 0, 1, 2, and, when the
  segment layer is read, `cut_anchors` against its cut ends off the ground and
  `anchorless_rows` against its rows; `codec::rows` (a whole read) also checks each row
  against its row group. `read_ranges` (`reader/src/select.rs`) applies the row checks and
  `Across` to the groups it decodes and the anchor fields when the mask holds the segments.
- Native: `read_city`, `dump`, `stats` and `load` read through `codec::rows`.
- Departure, beyond the task's text: `load` of a city file now decodes it whole (the spec
  delta names "the native load" among what refuses a damaged file); before, it checked the
  envelope and the stored groups only. `wm_verify_city` stays as its header describes it
  (framing, directory, header and group checksums; no rows decoded).
- Not ported: the reference reads a `line_key` or `piece_start_dm` column stored as a signed
  integer of the same width as unsigned; the native reader still refuses it (no fixture
  holds one).

Runs:

- `cargo test --locked --release --manifest-path reader/Cargo.toml`: `6 passed` (new unit
  test `codec::tests::part_roles_and_first_vertex`: a building with a part of role 2 refused
  naming the part roles, a first vertex away from (x0, y0), infrastructure lines, points and
  roles, a layer code 99 read as geometry), `2 passed` (`fixtures.rs`, now comparing every
  refusal with the reference's message in both reads, and reading the buildings alone of each
  damaged file: passing for the 19 whose fault is in the segments or another layer's rows or
  in the anchor fields against the segments, refused for the 14 whose fault is in the header),
  `2 passed` (`select.rs`).
- `citybake-rs dump` of each of the 33 damaged files: exit 1 for all 33, e.g. `citybake-rs:
  row group 0 (layer segments, block 0): a feature's node vertices are not in increasing
  order`, `citybake-rs: cut_anchors holds 4 cut ends, the segment layer 5 off the ground`,
  `citybake-rs: the header holds both tile and tile_grid`; `citybake-rs load` of each: exit 1
  for all 33; `load` of each golden city file returns the file's bytes (18 of 18).
- `cargo test --locked --release --lib`: `37 passed; 1 failed; 1 ignored`: the load in
  `abi_lifecycle_and_partial_copy` refused its fixture, a segment written with the node
  numbers 12, 18, 12; the test now numbers the nodes (`number_nodes`, as
  `graph_round_trip_and_corruption` does). Then `cargo test --locked --release --lib --
  abi_lifecycle_and_partial_copy golden_city_dumps`: `2 passed`.
- The native bake reads its own tiles through these checks (seams, joins), so
  `python native/tests/offline.py target/release/citybake-rs.exe` ran once with this build:
  exit 0 in 14 s, every case's files equal to the reference's (`verify` at 500, 1 000 and
  2 000 m with joins, the wide chunk, the infrastructure order, the coordinate range, edges
  along one line; log `data/46/logs/10-offline.txt`).

## 10.3 Unknown layer codes and absent columns

`decode` reads only the columns of the row's layer that the file holds (the line piece and
graph columns as sets), so a layer without the columns it does not need is read; a layer code
the reader does not know gives its geometry and passes the role check of rings. A typed read
skips it: `read_ranges` never selects it (also with `verify_all`, which refused it before),
`citybake_native::read_city` drops it. `worldmaps_reader::layer_name` names it `layer<code>`;
the native dump and `stats` (`native/analysis.rs`, `report::columns`) use it, and `Row::name`
gives an empty name for it instead of a panic. New native test `tests::golden_city_dumps`:
the dump of every golden city file against the dump beside it.

- `citybake-rs dump` of each of the 18 golden city files compared with `cmp` to the `.dump`
  beside it: `golden dumps equal: 18, differ or refused: 0` (outputs in `data/46/dump/`).
- `cargo test … --lib -- … golden_city_dumps`: passed (above); `citybake-rs stats
  testdata/golden/full.city.parquet` lists the layers `buildings`, `layer99`, `segments`;
  `stats` of each golden city file: exit 0 (18 of 18).

## 10.4 Header facts on request

`reader/src/abi.rs`: bit 31 of the layer mask (`HEADER_FACTS`, `WM_HEADER_FACTS` in
`reader/worldmaps_reader.h`) of `wm_start`, `wm_start_notify`, `wm_snapshot_read` and
`wm_start_snapshot` is taken off the mask before the read and appends after the result (after
the optional field section): the count and integers of `cut_anchors`, the count and integers
of `anchorless_rows` (0 when the header has no such field) and the byte length and UTF-8 JSON
of the header as the file stores it (`Selection::header_text`, new). Any other bit beyond the
layers is still refused; `wm_abi_version` returns 1. `native/unity/MapReader.cs`:
`MapLayers.Header` (0x80000000) and `MapTile.CutAnchors`, `AnchorlessRows` (int arrays) and
`Header` (string), null without the flag. Described in `reader/README.md` ("What the reader
refuses", "Header facts") and in the header file. `native/tests/reader_reference.py` writes a
new case, `anchors.city.parquet` (eight segment rows, row 7 a tunnel cut at the east border,
`cut_anchors` [42000, 3000, 2939], `anchorless_rows` [7]), which the reference reader and the
viewer's reader read with equal dumps.

- `cargo test --locked --release --manifest-path reader/Cargo.toml --lib`: `7 passed` (new
  `abi::tests::header_facts_after_the_result`: `tile_anchors` and `tile_point` read through
  `wm_start` with masks 0, 2 and 2047, with and without the bit: the result without it is the
  start of the result with it, the block holds the header's 15 and 1 integers, or none, and
  the stored header text; a mask with bit 30 fails).
- `python native/tests/reader_reference.py target/reader-cases`: `anchors 5952 1bc4ec07…
  {"segments": 2}` beside the earlier cases; `citybake-rs dump` of each case equals its
  reference dump (the `.txt`, without its CRs).
- `GameReaderSmoke.cs` with `MapReader.cs` compiled by `csc` 4.0.30319 (`/platform:x64`) into
  `data/46/smoke/` beside the new `worldmaps_reader.dll`, run from the repository root with
  `target/reader-cases`: exit 0, `Header facts, anchors and the result without the request
  OK`, then the existing lines (`Concurrent reads, …`, `Typed reads, …`). The new check: the
  anchor tile read with `Segments | Header` gives `CutAnchors` 42000, 3000, 2939,
  `AnchorlessRows` 7, eight features with row 7's end cut; its `Header` holds `"tile":`,
  `"release":`, `"license":`, `"attribution":` and `"cut_anchors": [42000, 3000, 2939]`; read
  without the flag the three are null and the coordinates equal; `mixed` gives empty arrays
  and its header; and for the four cases and masks 0, 2 and 2047 the raw result without the
  bit is the start of the result with it. `wm_abi_version()` is 1.
- The bytes before: a script calling the C interface (`ctypes`) read 103 files (the five
  reader cases, the 18 golden city files, 40 baked Tokyo tiles and 40 baked Kamikōchi tiles
  from `data/baked/`, read only) from memory with masks 0, 1, 2 and 2047, once with the DLL
  kept in 10.1 and once with the new one, and printed the SHA-256 of each result: 412 lines
  each, the same but for `road_points.city.parquet` with masks 2 and 2047, which the old DLL
  refused (`missing list zs`) and the new one reads (10.3); the damaged case fails in both
  with `checksum mismatch in layer 1 block 0` (outputs `data/46/smoke/before.txt`,
  `after.txt`).
- Departure from the task's text: a city file's header holds no `sources` (the city credit is
  its `license` and `attribution`; the datasets are in the `.sources.parquet` beside a tile),
  so the smoke test checks `tile`, `release`, `license` and `attribution` in the header text
  instead of `sources`.
- Not run: the flag through `wm_snapshot_read` and `wm_start_snapshot` (the smoke test's
  snapshot part needs a published snapshot, `args[2]`, not made here); the companion part of
  the smoke test (`args[1]`), unchanged.

## 10.5 What the reader refuses and how a game takes the anchors

`docs/game-map-data.md`: new section "Read tiles in a game": what the reader package refuses
(with the reference's message and row group), what a selective read checks, the skipped layer
codes, `citybake-rs load` as a whole check before distribution, and the header facts with a
C# loop that pairs `CutAnchors` with the segment rows' cut ends off the ground and names
`AnchorlessRows` and `Header`. `docs/native.md`: `load` decodes a city file whole; a paragraph
after `read_city` on what the native and the package's reader refuse, which commands decode
the whole file, the `layer<code>` name, and the read line with `MapLayers.Header`, pointing to
the loop. `reader/README.md` has both since 10.4.

- `GameReaderSmoke.cs` holds the 18 lines of the document's block in `DocumentedAnchors`
  (with two lines of its own that collect the result) and checks what they give: the anchor
  case `7, 1, 42000, 3000, 2939` (row 7, its end) and the golden `tile_anchors` the five cut
  ends of its `cut_anchors` with their rows (0 start, 0 end, 1 end, 2 end, 4 end), every
  triple used. `csc /nologo /platform:x64` with `MapReader.cs`: exit 0; the run on
  `target/reader-cases` from the repository root: exit 0 with the three lines of 10.4.
- A script that takes every `csharp` block naming `MapLayers.Header` from the documents and
  looks for its lines, in order, in `GameReaderSmoke.cs`: `docs/game-map-data.md: 18 lines
  found in order`, `docs/native.md: 1 lines found in order` (the block of `reader/README.md`
  does not name the flag).

## After group 10, and not tested in it

- `cargo fmt` (it reformatted `native/tests.rs` of 10.3 only), then `cargo fmt --check` and the
  reader's: exit 0. `cargo build --locked --release`: exit 0 on the final code.
- `cargo clippy --locked --release --manifest-path reader/Cargo.toml --all-targets -- -D
  warnings`: exit 0. `cargo clippy --locked --release --all-targets -- -D warnings` (root):
  exit 101 on three lines of `native/terrain.rs`, none of group 10: `very complex type used`
  (line 507), `contains_key` followed by `insert` (605), a function of eight arguments
  (1620). Left for the code's owner (group 7); 13.2 runs clippy.
- Not tested: the header flag through `wm_snapshot_read` and `wm_start_snapshot`; the smoke
  test's companion and snapshot parts (`args[1]`, `args[2]`); Unity itself (the smoke test
  runs under .NET Framework 4 outside Unity); the native Python suites other than
  `offline.py` (`terrain_parity.py`, `workflows.py`, `snapshots.py`, `game_abi.py`), which
  also read files through the new checks; the full `cargo test --locked --release` after
  10.4 (the reader's `--lib` tests and the root's two tests named in 10.2 ran); a signed
  `line_key` or `piece_start_dm` column (10.2).

## Clippy on `native/terrain.rs`

The three lines clippy refused after group 10, changed without changing behaviour:
`Held::points` returns `Result<CellPoints>` (the alias already used for the same type),
`anchor_changes` fills `taken` through `hash_map::Entry::Vacant` instead of `contains_key`
and `insert`, and `terrain::join` takes its two folders as one pair `(home, out)` beside the
pair `(g, ts)`, so it has seven arguments (its two callers, `terrain.rs` and `join.rs`,
pass `(&home, &stage.0)`).

- `cargo clippy --locked --release --all-targets -- -D warnings`: exit 0.
- `cargo fmt --check`: exit 0.
- `cargo build --locked --release`: exit 0.
- `python native/tests/terrain_parity.py target/release/citybake-rs.exe data/46/terrain-clippy`
  (all five cases; log `data/46/logs/clippy/terrain-parity.txt`): exit 0 in 22.3 s, every
  case's files equal, the same counts and anchor sources as in group 7, last line `all equal`.

## 12.1 Bytes after the fixes

The bakes of 3.1 made again with the same three scripts (the same commands, areas, fetches,
`bake.toml` and its grid copy `data/46/settings/bake-grid.toml`), the native release build
of the final code (after the clippy change above) and the reference of the same tree, into
`data/46/after/` (`py-point`, `rs-point`, `py-grid`, `rs-grid`, `py-grid-2`, `rs-grid-2`);
logs and every step's exit and time in `data/46/logs/12.1/steps.txt`, the comparisons in
`data/46/logs/12.1/compare-steps.txt` and one file per comparison beside it. Each step ended
as in 3.1:

| Step | 3.1 | 12.1 |
|---|---|---|
| city bakes, point terrain, point joins, grid-2 joins | exit 0 | exit 0 |
| grid terrain of the five (each baker) | exit 1 at Boston, Bangkok's 121 tiles written | the same |
| grid terrain of Kamikōchi, Osaka, Tokyo beside Bangkok's | exit 1, one fetch date per grid | the same |
| grid-2 terrain | exit 1 at Kamikōchi (`dem1a_png z17`) | the same |
| native grid join of Kamikōchi (twice) | exit 1, `…\grid\137\7_4009.terrain.parquet: The system cannot find the file specified` | the same |

Only the native stop at a strict level reads differently (7.2): `boston: the tiles reach past
the terrain fetch in data\raw\boston\terrain\2026-12-07 (level z15 needs tile 15/9921/12126,
which the fetch did not ask for); run `citybake-rs fetch-terrain <area> --force`` where 3.1
gave `boston: fetch does not cover z15 [9921, 12126]` (the reference names tile
15/9921/12119, the first it meets), and `kamikochi: … (level z17 needs tile 17/115626/51374
…)` for `fetch does not cover z17 [115626, 51374]`.

Native against reference (`native/tests/byte_parity.py`, and the scratch script of 3.1 for
the per-area listing):

| Folder pair | Area | Files equal | Differences |
|---|---|---:|---|
| point | Bangkok, Boston, Osaka, Tokyo | 403 each (100 city, 100 sources, 100 ids, 100 terrain, 1 set.json, 2 notices) | none |
| point | Kamikōchi | 408 (101 city, 100 sources, 101 ids, 101 terrain, 1 set.json, 4 notices; joins included) | none |
| grid | strip 100 (Bangkok) | 484 (121 city, 121 sources, 121 ids, 121 terrain) | none |
| grid | strips -72, 135, 137, 139 | 363 each (121 city, 121 sources, 121 ids) | none |
| grid | `grid/set.json`, `NOTICE.txt`, `terrain.NOTICE.txt` | 3 | none |
| grid | Kamikōchi join | 0 | the reference joined the city alone (`kamikochi.city.parquet`, `.ids.tsv`, `.NOTICE.txt`, `.report.json`); the native join stopped on the missing terrain tile, as in 3.1 |
| grid-2 | strips 135, 137, 139 | 363 each | none |
| grid-2 | `grid/set.json`, `NOTICE.txt` | 2 | none |
| grid-2 | Kamikōchi join (city) | 3 (city, ids, notice) | none |

- `byte_parity.py data/46/after/py-point data/46/after/rs-point`: exit 0, `{"NOTICE.txt": 12,
  "city.parquet": 501, "ids.tsv": 501, "set.json": 5, "sources.parquet": 500,
  "terrain.parquet": 501}` (in 3.1 exit 1 on the tile indexes).
- `byte_parity.py … py-grid-2 … rs-grid-2`: exit 0, `{"NOTICE.txt": 2, "city.parquet": 364,
  "ids.tsv": 364, "set.json": 1, "sources.parquet": 363}`.
- `byte_parity.py … py-grid … rs-grid`: exit 1, `ValueError: missing
  [WindowsPath('kamikochi.city.parquet'), WindowsPath('kamikochi.ids.tsv'),
  WindowsPath('kamikochi.NOTICE.txt'), WindowsPath('kamikochi.report.json')], extra []`: the
  join difference of 3.1, which this change does not fix; no tile index is extra any more.
- `tools/compare_bakes.py` on the same pairs: exit 1 each, every report (`report.json`,
  `terrain.report.json`, `grid/<area>.report.json`) `differ beyond the run's own figures` (the
  two bakers' reports have different forms) and, in grid, the four join files only in the
  reference; no city, terrain, sources, ids, notice or `set.json` file differs.

Each folder against its folder of 3.1 (`tools/compare_bakes.py <3.1 folder> <12.1 folder>`):

- Reference, all three modes: exit 0, `equal` (reports compared too, without the run's
  figures).
- Native, point: exit 1, `15 difference(s)`: `tiles/tile-index.json` only in 3.1 (five) and
  `report.json`, `terrain.report.json` of each area. Grid: `11 difference(s)`: five
  `tile-index.json`, `grid/100/terrain.report.json` and the five `grid/<area>.report.json`.
  Grid-2: `6 difference(s)`: three `tile-index.json` and three reports. No `tile-index.json`
  is left in `data/46/after/`.
- What the native reports change (a scratch script that walks both reports without the
  keys `compare_bakes.py` leaves out): the city reports' `chunks[n].read.<type>.rows` grow by
  1 to 8 rows per chunk where a chunk's border reaches past its corner box (4.2), and with
  them `layers.<layer>.read` and `dropped."outside the tiles"` (point Boston, Osaka, Tokyo
  segments: +2, +9, +4; grid Bangkok buildings +4, segments +1); terrain reports gain
  `anchor_cells_without_terrain` and `tiles_brought_up_to_date`, 0 in every report (7.5, 7.6);
  the rest are the native run's own figures (`seconds`, `measured.seconds`,
  `measured.chunk_peak_bytes`), which `compare_bakes.py` does not leave out because the
  reference names its own `steps_seconds`, `total_seconds` and `memory`.

No city, terrain, sources, ids, notice or `set.json` file of the five areas differs from 3.1
in either baker and mode.

Times on this machine (`steps.txt`; 3.1 in brackets): reference point bake 57.1 s (45.5),
point terrain 242.1 s (207.0), native 18.7 s (15.6) and 50.7 s (44.6); grid city bakes 63.9 s
(52.4) and 21.4 s (17.3); the first script 575.7 s (485.7), all three 644.2 s. Both bakers
took about a fifth longer than in 3.1; single runs, the cause not looked into.

## 12.2 Pictures

No city or terrain file of a test area differs from 3.1 (12.1), so no view was shot for this
task; the views of the viewer's change are in 5.4.

## 13.1 The five checks

Run once each on the final code (after the clippy change and the bakes of 12.1), in this
order; logs in `data/46/logs/13.1/`.

| Check | Exit | Summary line | Time |
|---|---:|---|---:|
| `.\.venv\Scripts\ruff.exe format --check` | 0 | `794 files already formatted` | 0.2 s |
| `.\.venv\Scripts\ruff.exe check` | 0 | `All checks passed!` | 0.0 s |
| `.\.tools\pyright\node_modules\.bin\pyright.cmd` | 0 | `0 errors, 0 warnings, 0 informations` | 15.4 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | `tests 478`, `pass 478`, `fail 0` | 6.1 s |
| `.\.venv\Scripts\python.exe -m pytest` | 0 | `3086 passed, 1 skipped in 1024.33s (0:17:04)` | 1 025.3 s |

The skipped test: `tests\test_graph.py:558: got empty parameter set for (folder)` (no baked
set in `data/baked/` holds the graph beside a joined file).

## 13.2 The native checks and OpenSpec

The commands of `docs/native.md` ("Build and package", without `get-native-deps.ps1` and the
packaging) after `. .\tools\native-env.ps1`, on the final code, after the five checks; the
reader's tests into `reader/target/`. Logs in `data/46/logs/13.2/`.

| Check | Exit | Summary lines | Time |
|---|---:|---|---:|
| `cargo build --locked --release` | 0 | `Finished release profile [optimized + debuginfo] target(s) in 3.76s` (built in the clippy step above) | 3.9 s |
| `cargo test --locked --release` | 0 | `native\lib.rs`: `38 passed; 0 failed; 1 ignored`; `native\main.rs`: `0 passed`; doc-tests: `0 passed` | 16.7 s |
| `cargo fmt --check` | 0 | no output | 0.4 s |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | `Finished release profile …`, no warning | 0.8 s |
| `cargo test --locked --release --manifest-path reader/Cargo.toml` | 0 | `src\lib.rs`: `7 passed`; `tests\fixtures.rs`: `2 passed`; `tests\select.rs`: `2 passed`; doc-tests: `0 passed` | 1.8 s |
| `openspec validate --all --strict --no-interactive` | 0 | `✓ change/46-native-bake-fixes`, `Totals: 43 passed, 0 failed (43 items)` | 0.7 s |

- The ignored native test: `acquire::tests::public_release` ("reads the public Overture
  catalogue and a remote Parquet footer"; network).
- `git status --short` afterwards lists nothing under `target/` or `reader/target/`.
- OpenSpec ran with `OPENSPEC_TELEMETRY=0`, `DO_NOT_TRACK=1` and `XDG_DATA_HOME` in
  `.tools/openspec/data`, as `.tools/openspec/node_modules/.bin/openspec.cmd`; it ran while
  the five checks' `pytest` was running (it reads only `openspec/`).

## 13.3 Not tested

Gathered from the entries above and from groups 12 and 13.

Systems and products:

- A build or run on Linux: postponed (no WSL or Linux installed), with it the lock file
  removed at the end of a staging, which on Linux could let a process that opened it before
  lock a file no longer named (8.3).
- A built Unity player: `GameReaderSmoke.cs` runs under .NET Framework 4 outside Unity (10.4,
  10.5); its companion and snapshot parts (`args[1]`, `args[2]`) were not run, nor the header
  flag through `wm_snapshot_read` and `wm_start_snapshot`.
- The baker's package (`tools/package-native.ps1` without `-Reader`), and PowerShell 7: the
  reader's package was staged with Windows PowerShell 5.1 (11.3).

Networks and real data:

- The public bucket and the elevation services under a real stall: the limits were tested
  against loopback servers only (8.1); a whole native fetch against a stalled server and the
  30 s connect limit (no unreachable peer) were not.
- A real terrain fetch with an edge at its finest zoom: none on this machine; the edge, the
  coarser tiles and the strict levels were tested on a synthetic Mapterhorn server (group 7),
  and there are no GSI fixtures with an edge (only Mapterhorn has coarser zooms). No terrain
  fetch was made for 3.1 or 12.1.
- The terrain of the test areas in grid mode beyond Bangkok's strip 100: Boston, Kamikōchi,
  Osaka and Tokyo's fetches do not hold their grid tiles' elevation tiles, so both bakers
  stop (3.1, 12.1). The anchors taken from another area's terrain tile, the tiles brought up
  to date and the terrain join's anchors were therefore compared on fixtures only, never on a
  strip shared by two test areas; every test-area terrain report of either baker gives 0 for
  `anchor_cells_without_terrain` and `tiles_brought_up_to_date`.
- A grid join of a test area with terrain: the reference joins Kamikōchi's city alone, the
  native join stops on the missing terrain tile `137/7_4009` (3.1, 12.1); this difference is
  not one of this change's fixes and stays.
- A world run on real data, and a full check of the Japan grid's 45 436 tiles: the world rule
  and `--recheck` were tested on a synthetic plan (9.1 to 9.3); the cost in `docs/world.md`
  is computed from a sample of 400 tiles.

Cases the fixtures do not reach:

- Two tiles' baked points for one cell in a terrain join (the first kept), and a city bake
  that adds a source to the grid's terrain part (`sources_after_headers` growing) (group 7).
- A kill of the terrain bake, the join, the base map, a publication during its final renames
  (`.old` restored only in a unit test); the second process of a world run gives
  `run.lock`'s message, which names no folder; the panel's `run.json` is still written
  through a random temporary file (8.3). The staging names of the terrain bake, the join,
  the inspection, the base map and the plan were read in the code, not seen on disk (8.4).
- A signed `line_key` or `piece_start_dm` column, which the native reader still refuses
  (10.2).
- A regional panel run with `recheck`: the panel request has no such field (9.1).

Suites and runs left out:

- The native Python suites `native/tests/workflows.py`, `snapshots.py` and `game_abi.py`
  (they also run native fetches and read files through the reader's new checks);
  `native/tests/leftovers.py` was reformatted after its run and not run again. Of the native
  suites, `offline.py` (10.2), `terrain_parity.py` (clippy entry, final code),
  `file_names.py` (5.1), `world_resume.py` (9.2) and `reader_reference.py` (10.4) ran.
- The views of the test areas (12.2: no file changed); 5.4 shot one native point set and one
  native strip of Kamikōchi with tile borders, not the named views of `views.json`, terrain,
  or another area.
- The reports of the two bakers against each other: their forms differ, and
  `tools/compare_bakes.py` leaves out the reference's run figures (`steps_seconds`,
  `total_seconds`, `memory`) but not the native ones (`seconds`, `measured.chunk_peak_bytes`),
  so it reports every native report as different (12.1).
- The times of 12.1 are single runs; both bakers took about a fifth longer than in 3.1, not
  looked into.
- The native suites that start the packaged executable or library (`snapshots.py`, `abi.py`,
  `panel.py`) need a staged package: run against `target/release/` they stop before their
  first check, with the build of this change as with the build before it.
