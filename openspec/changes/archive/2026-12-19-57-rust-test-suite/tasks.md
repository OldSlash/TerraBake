# Tasks

## 1. Branch and crate

- [x] 1.1 Create `change/57-rust-test-suite` from `feature/python-to-rust`; check that
  `git log -1` shows its tip and `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 Add the workspace of the root crate and `devkit/` (generator library, integration
  tests, program `citybake-dev` with `native <arguments>` running `citybake_native::run`);
  verify that `cargo build --workspace --locked --release` builds both programs and that
  `tools/package-native.ps1` stages no `citybake-dev` file.

## 2. Generator

- [x] 2.1 Port the synthetic Overture releases (`tests/overture_fixture.py`,
  `tests/tile_bake_fixture.py`, `tests/area_fixture.py`, `tests/world_fixture.py`); verify by
  writing each release with both generators and comparing the ten tables row by row and
  the manifests field by field (the tables' SHA-256 and sizes aside, as the two Parquet
  writers differ), by baking one case from each release with the native baker and finding
  the map files equal, and by writing it twice with the Rust one and comparing SHA-256.
- [x] 2.2 Port the elevation tiles and their local folders (`tests/terrain_fixture.py`,
  `native/tests/terrain_fixture_native.py`); verify that every PNG and WebP file decodes to
  the pixels of the Python one, that a terrain case baked from either set writes the same
  files, and that writing twice gives the same SHA-256.
- [x] 2.3 Port the golden and damaged city and terrain files, the hand-assembled Parquet
  file, the reader fixtures and `testdata/viewer/settings.json` (`tests/golden_cities.py`,
  `tests/golden_terrains.py`, `tests/handmade_parquet.py`, `native/tests/reader_reference.py`)
  as `citybake-dev fixtures <folder>`; add the test that writes them into a temporary folder
  and compares every file with its committed copy byte for byte; verify that it passes.
- [x] 2.4 Port the fixture of the two Node tests of the native program
  (`native/tests/workflows_fixture.py`) as `citybake-dev fixture-demo <folder>`; make the two
  tests call it; verify that both pass from a clean checkout with no Python on PATH.
- [x] 2.5 List in `acceptance.md`, per layer module of the Python suite, each input
  situation its tests build and the generated row that holds it; verify that no situation
  is left without a row.

## 3. Bake cases with expected outputs

- [x] 3.1 Add the comparison with `testdata/expected/<case>.json` and the recording switch
  `CITYBAKE_RECORD=1`; verify on one case that a changed byte, a file more and a file less
  each fail naming the path, and that recording writes the list again.
- [x] 3.2 Add the cases: point tiles, grid tiles, graph with identifiers and every
  infrastructure type, roads alone, each optional field, an area given by tiles, terrain
  from PNG and from WebP tiles, city and terrain joins with and without identifiers, every
  segment, layer, join and tile case of `native/tests/offline.py`,
  the terrain cases of `native/tests/terrain_parity.py`, the elevated world of
  `native/tests/deck_orders.py`; record their expected outputs; verify that each case run
  with four workers writes the files of one worker.
- [x] 3.3 Verify the recorded outputs against the Python baker once: bake each case with
  both bakers from the same generated input and compare with `tools/compare_bakes.py`; every
  difference is written in `acceptance.md` with its cause.

## 4. Behaviour tests

- [x] 4.1 Add the local HTTP server and port the fetch, terrain fetch, base map and
  inspection checks (`native/tests/metadata_http.py`, `native/tests/workflows.py` and the
  situations of the modules `fetch`, `fetch_region`, `terrain_fetch`, `basemap`, `inspect`);
  measure whether two fetches of one release write the same Parquet bytes and compare
  accordingly; verify that the tests pass.
- [x] 4.2 Port the stops and refusals: settings, areas, command line, joins (swapped
  identifiers, another release, damaged tiles), terrain stops and warnings, coordinates
  beyond the cut's range, an outline without a tile; each test checks the whole message and
  that no file is written; verify that they pass.
- [x] 4.3 Port the process checks (`native/tests/leftovers.py`: kills at each staging step,
  a second writer, leftovers removed) through `citybake-dev native`; verify that they pass.
- [x] 4.4 Port the world, panel, runs, publication and ABI checks
  (`native/tests/world_resume.py`, `panel.py`, `snapshots.py`, `abi.py`, `game_abi.py` and the
  modules `world_plan`, `world_run`, `serve`, `bake_panel`, `runs`, `game_data`); verify that
  they pass.
- [x] 4.5 Port the number checks (`projection_tm`, `ieeemath`, `terrain_grid`,
  `terrain_spacing`) as unit tests on the values the Python tests check; verify that they
  pass.
- [x] 4.6 Add the conformance test: the Rust reader's dump and `node viewer/tools/dump.mjs`
  of every golden and damaged fixture, and the merge of a baked set by `viewer/tiles.js`
  against its join; add the licence check of `viewer/vendor/`; verify that they pass.

## 5. Developer tools

- [x] 5.1 Write `citybake-dev seams`, `compare`, `views` and `mask` with their tests on
  generated inputs; verify that the tests pass.
- [x] 5.2 Run each against its Python tool on this machine: `seams` and
  `tools/check_seams.py` on the grid of the five test areas (equal JSON), `compare` and
  `tools/compare_bakes.py` on an equal pair and on a pair with one changed byte (same
  verdicts), `views` and `mask` against the committed `viewer/views.json` and
  `viewer/world-land.bin` (equal bytes); write the results in `acceptance.md`.

## 6. Removal and documents

- [x] 6.1 Remove the Python scripts of `native/tests/` and `reference_tables.py`; verify
  with `git ls-files native/tests` that only the C# programs and the Node tests are left.
- [x] 6.2 Update `docs/native.md` (how the suite, the recording switch and the Node tests
  run; the class codes have one table) and `docs/testing.md` (the Rust suite and the
  developer program); update the native checks named in `AGENTS.md` to
  `cargo test --workspace`; verify that every command written there runs as written.

## 7. Verification

- [x] 7.1 Bake the five test areas in point mode and in grid mode with the native baker;
  verify with `citybake-dev compare` that no file differs from the bakes before this change.
- [x] 7.2 Run the checks of `AGENTS.md` for what the change touched, once, when the code is
  final: the native checks of `docs/native.md` with `cargo test --workspace` from a session
  with no Python on PATH, and the two Node tests of the native program; all exit 0. Write
  the suite's time in `acceptance.md`.
- [x] 7.3 List in `acceptance.md` what was not tested.
