# Tasks

## 1. Branch

- [x] 1.1 Create `change/46-native-bake-fixes` from `feature/python-to-rust`; check that
  `git log -1` shows the tip of `feature/python-to-rust` and `git status` lists nothing but
  uncommitted OpenSpec changes.

## 2. The checks pass again

- [x] 2.1 Add the four native-only keys to `EXTRAS` in `src/citybake/settings.py` with the
  texts of `native/panel_schema.json`, and stop a reference bake that has one of them on,
  naming the key and the native baker; verify with tests that the shipped `bake.toml`
  loads, that `building_names = true` stops the bake before any data is read, and that
  `tests/viewer_fixture.py` leaves `testdata/viewer/settings.json` unchanged. Say in
  `docs/game-map-data.md` which keys each baker bakes.
- [x] 2.2 Add the five other `[extras]` keys to `native/panel_schema.json` with the texts of
  `EXTRAS`, so that the native panel lists the nine keys as the reference does; verify that
  the native server's description of the bake settings holds the paths and texts of
  `testdata/viewer/settings.json`, and that a native run request that sets
  `bake.extras.street_names` is accepted.
- [x] 2.3 Make the reference server's refusal of a request reach its client whatever the
  request holds: `tests/test_serve.py::test_another_site_posts_a_run` ends with a
  connection abort in 3 of 30 runs on `main` and 1 of 30 on this branch (the test run alone
  on this machine); verify that it passes 50 times in a row and that the other tests of
  `tests/test_serve.py` pass.
- [x] 2.4 Rewrite the loop at `native/lines.rs:140` so that
  `cargo clippy --locked --release --all-targets -- -D warnings` exits 0, and add
  `/reader/target/` to `.gitignore`; verify that the clippy command exits 0 and that
  `git status` is clean after `cargo test --locked --release --manifest-path reader/Cargo.toml`.

## 3. Bytes before the fixes

- [x] 3.1 With the native baker built from the branch as it is after group 2, bake the five
  test areas, city (with identifiers) and terrain from the terrain fetches at hand, in point
  mode and in grid mode with both bakers into `data/baked-before/46-native-bake-fixes/`,
  each baker and mode in a folder of its own, and join Kamikōchi's city and terrain; verify
  with `native/tests/byte_parity.py` that the native files equal the reference's, and
  record per area and mode the files compared and the differences in `acceptance.md`.

## 4. Rows read for a chunk

- [x] 4.1 Add to `native/tests/offline.py` a synthetic grid set whose one chunk is 32 km
  wide across a strip's meridian at 47° N, with a building 7 m across, a tree and a road
  point between 2 m and 9 m south of the middle of the chunk's north edge; verify that the
  reference bake holds the three and the native bake none of them.
- [x] 4.2 Take the box of the border at steps of 100 m (`acquire::border`) for a chunk's
  rows in `native/raw.rs` and for the fetch check in `native/pipeline.rs`, leaving the
  corner box in the headers; add a unit test that for a rectangle 32 km wide centred on a
  strip's meridian at 47° N the box read reaches more than 10 m north of the corner box.
  Verify that the unit test passes and that the set of 4.1 now equals the reference's.
- [x] 4.3 Describe the read box in `docs/native.md`; verify that the text names the border
  at 100 m and the read margin.

## 5. No tile index

- [x] 5.1 Remove `write_tile_index` and its callers from `native/pipeline.rs` and the
  rollback that covers it; verify that a native point bake and a native grid bake of
  Kamikōchi write files of the same names as the reference's, with a test that compares
  the two lists.
- [x] 5.2 Make `discoverTiles` in `viewer/folders.js` read the folder's listing only and
  remove `tilesOfIndex` from `viewer/tiles.js`; replace the index tests of
  `viewer/startup.test.mjs` with one that a folder holding a `tile-index.json` naming three
  of ten tiles is opened with ten tiles and without a request for that file; verify with
  `node --test "viewer/**/*.test.mjs"`.
- [x] 5.3 Remove the index from `docs/data-layout.md` and `docs/viewer.md`; verify that
  neither names `tile-index.json`.
- [x] 5.4 Open a point set and a grid strip baked natively in the viewer, shoot each, open
  the pictures and check that every tile of the folder is drawn; record one row per view in
  `acceptance.md`.

## 6. Header settings, coordinate range, edges along one line

- [x] 6.1 Build the settings of a native header field by field as `header_dict` of
  `src/citybake/settings.py` does; verify with a paired bake in `native/tests/offline.py`
  whose settings list the infrastructure types in another order and one of them twice that
  tiles, set descriptor and notice equal the reference's.
- [x] 6.2 Refuse coordinates at or beyond 2^29 units before cutting, as `check_coordinates`
  of `src/citybake/tiles/cut.py` does; verify with a paired run of a grid tile at 47° N with
  a unit of 0.001 m that both bakers stop naming the range and write nothing.
- [x] 6.3 Where two edges lie along one line, take the first coordinate of their GEOS
  intersection as the crossing in `native/network.rs`; verify with a paired bake of a
  level-1 road drawn on a level-0 railway over one edge of 200 m that the deck is 7.5 m
  high at an end of the stretch and that the files equal the reference's, and with a
  parallel pair 5 m apart that no hump is added.
- [x] 6.4 Note the three in `docs/native.md` where it lists what the native baker shares
  with the reference; verify that the text is there.

## 7. Terrain

- [x] 7.1 Build a synthetic Mapterhorn fetch as a test fixture: a finest zoom with a stored
  tile beside an absent one that lies under another coarser tile, and the coarser tile
  under the absent one only; verify that the reference terrain bake finishes on it, writing
  the grid points within half a pixel of the absent tile as points without data, and that
  the native bake stops with "fetch does not cover" before 7.2.
- [x] 7.2 Give a native terrain level the flag "asked over the whole region" (every GSI
  level, Mapterhorn's finest zoom) and stop for a tile the fetch does not list only at such
  a level; verify on the fixture of 7.1 that the native tile equals the reference's, and
  that an area widened past its fetch still stops both bakers naming the area and the fetch
  command.
- [x] 7.3 In `src/citybake_cli/terrain_fetch.py` and `native/elevation.rs`, ask for an
  absent Mapterhorn tile the coarser tile under it and those under the stored tiles that
  share an edge or a corner with it, at every zoom down to `min_zoom`; verify with a local
  server that serves the tiles of 7.1 that both fetches store the same tiles, the coarser
  tile under the stored one among them and none for a stored tile away from any absent one,
  and record how many tiles more the fixture's fetch stores.
- [x] 7.4 Bake the terrain from the fetch of 7.3 with both bakers; verify that the grid
  points along the edge take their height from the coarser zoom, that no point of the
  stored tile is without data, and that the native tile equals the reference's.
- [x] 7.5 Take an anchor's four points from the strip's terrain tile that holds them when
  the fetch does not cover them, and list a source this fetch lacks as that tile's header
  gives it; verify with a paired bake of two synthetic areas in one strip that the native
  terrain tiles equal the reference's, and that an anchor no tile holds is written as not
  baked and counted in the report.
- [x] 7.6 Bring other areas' terrain tiles of the strip up to date as the native terrain
  bake's last step, rewriting headers only; verify on the fixture of 7.5, baking the two
  areas in both orders, that every terrain tile equals the reference's and that the report
  counts the tiles brought up to date.
- [x] 7.7 Bring the strip's terrain tiles up to date in the native city bake; verify on the
  fixture of 7.5 that after a city bake of one area alone every terrain tile of the strip
  equals the reference's after the same bake.
- [x] 7.8 In the native terrain join, sample from the fetch the anchors no tile holds and
  keep the first of two tiles' points for one cell; verify with a paired bake with
  `[output] join = true` and `keep_tiles = false` that the joined terrain files are equal.
- [x] 7.9 Update `docs/terrain.md` and `docs/native.md`: the coarser tiles a fetch stores
  along an edge, the levels that stop the bake, and the anchors; remove from
  `docs/native.md` the advice to bake the terrain again after road cuts change. Verify that
  both describe the behaviour of 7.2 to 7.8.

## 8. Requests and leftovers

- [x] 8.1 Give the native client a connect limit of 30 s and a limit of 120 s on the wait
  for data when the settings give 0, a positive setting keeping its meaning; verify with a
  local server that accepts a range request and sends nothing that each attempt ends at the
  limit (the test sets short limits), is recorded with the retries, and the fetch ends with
  an error naming the type; and with a response that arrives steadily for longer than the
  limit that it is not cut.
- [x] 8.2 Change the comments of `fetch.toml` for the two S3 timeouts to say what 0 means
  for each baker; verify with the reference's test of the fetch settings that it still reads
  the file.
- [x] 8.3 Stage native fetches, terrain fetches, bakes, world work and publications under
  names fixed by what they stage, each held by a lock, removing a leftover of that name
  before staging; verify per command with a test that kills the process while it writes
  and runs it again that no file or folder of the killed run is left and the result equals
  that of an undisturbed run, and that a second process started meanwhile stops naming
  what is being written.
- [x] 8.4 Update `docs/fetch.md` and `docs/native.md` with the limits and with the staging
  names and locks; verify that the names in the documents are those the code writes.

## 9. World resume

- [x] 9.1 Skip a marked piece without reading its tiles in the native world run
  (`native/world.rs`, and `native/world/regions.rs` where it resumes), and add `--recheck`,
  which checks marked pieces and removes
  the marker of one holding a tile that is not done; verify on a synthetic plan that a
  deleted tile of a marked piece is left alone without the option and baked again with it,
  that a finished plan run with `--recheck` bakes nothing and keeps its markers, and that
  the progress the panel shows counts skipped pieces as done.
- [x] 9.2 Do the same in `run_plan` of `src/citybake_cli/world.py` and the `world run`
  command; verify with the same cases in `tests/test_world_run.py`, and that the two bakers
  leave the same files and markers on the synthetic plan.
- [x] 9.3 Update `docs/world.md` and `docs/native.md` with the rule and the option, and
  give in `docs/world.md` the measured cost of a full check of the Japan grid's tiles;
  verify that the commands in the documents run as written.

## 10. The native reader

- [x] 10.1 Add tests to the reader crate that read every file of `testdata/damaged` and
  `testdata/golden`; verify that they fail today for the files the proposal counts (23
  damaged files read, 2 golden files refused).
- [x] 10.2 Add the checks of `src/citymap/reader.py` to `decode` in `reader/src/codec.rs`
  and to the selective read: part roles, the first vertex, the order of layers, graph
  columns and node numbers, line piece columns, the tile header, cut anchors and rows
  without a ground anchor; verify that every damaged file is refused with an error naming
  what is wrong, and that a selective read of buildings alone still passes a file whose
  only fault is in its segments' columns.
- [x] 10.3 Read rows of a layer code the reader does not know (skipped by a typed read,
  `layer<code>` in the dump) and a layer without the columns it does not need; verify that
  `citybake-rs dump` of each golden city file equals the golden dump beside it.
- [x] 10.4 Add the request bit to the layer mask and the block after the result (cut
  anchors, rows without a ground anchor, the header as JSON) in `reader/src/abi.rs`,
  describe it in `reader/worldmaps_reader.h` and `reader/README.md`, and give the three in
  `native/unity/MapReader.cs`; verify with `native/tests/GameReaderSmoke.cs` that a tile with the
  anchor 42000, 3000, 2939 and the listed row 7 gives those values, that the header text
  holds `attribution`, `license` and `tile`, that a read without the bit returns the bytes it returned
  before, and that `wm_abi_version` is unchanged.
- [x] 10.5 Update `docs/game-map-data.md` and `docs/native.md`: what the reader refuses,
  and how a game takes the anchors; verify that the C# lines in the documents compile in
  the smoke test.

## 11. GEOS recorded

- [x] 11.1 Name the native baker's use of GEOS in `licences.toml` and
  `THIRD-PARTY-NOTICES.md` as the same separate library file with the same duties, in the
  form the licence test reads; verify with `pytest tests/test_dependency_licences.py`.
- [x] 11.2 Reword the GEOS exception in `AGENTS.md`: GEOS is a separate library file of the
  baker, never part of the reader or of a game that holds the reader alone.
- [x] 11.3 Make `tools/package-native.ps1 -Reader` stop when its output holds a GEOS file;
  verify by staging the reader's package (no GEOS file, exit 0) and by placing a GEOS
  library in the output first (the script stops naming it).

## 12. Bytes after the fixes

- [x] 12.1 Bake the five test areas again as in 3.1, city and terrain from the same fetches
  in point mode and in grid mode with both bakers, with Kamikōchi's joins, into new
  folders; verify with `native/tests/byte_parity.py` and `tools/compare_bakes.py`
  that the native files equal the reference's, and that against the folders of 3.1 no file
  differs but the `tile-index.json` files that are gone and the reports. Record per area
  and mode the files compared and every difference in `acceptance.md`.
- [x] 12.2 If any city or terrain file of a test area differs from 3.1, shoot its views as
  the visual acceptance spec lists them, open every picture, judge it, and record one row
  per view in `acceptance.md`, naming every view not taken; if none differs, record that.

## 13. Verification

- [x] 13.1 Run the five checks named in `AGENTS.md`, once, now that the code is final; all
  exit 0.
- [x] 13.2 Run the native checks of `docs/native.md` (build, test, fmt, clippy, and the
  reader crate's tests) and `openspec validate --all --strict`; all exit 0.
- [x] 13.3 List in `acceptance.md` what was not tested: a build or run on Linux
  (postponed), a world run, a built Unity player, the public bucket and elevation services
  under a real stall, a real terrain fetch with an edge at its finest zoom, and whatever
  else the work leaves unchecked.
