# Design

## Context

Counted on the tree of `feature/python-to-rust` (this machine):

- `native/tests/` holds 26 Python scripts (9 import the Python packages), two Node tests of
  the native program (`verification.test.mjs`, `observations.test.mjs`, whose fixture is
  written by `workflows_fixture.py`) and four C# programs.
- `cargo test` holds 41 tests in the native crate and 14 in the reader crate. They check
  steps (projection samples, cuts, graph round trip, ABI lifecycle, settings) and read the
  golden files; none bakes an input and checks what it writes.
- The Python suite holds 1 053 test functions in 78 modules (2 265 cases once parametrized).
  The synthetic inputs come from 16 helper modules in `tests/` (`overture_fixture.py`,
  `tile_bake_fixture.py`, `terrain_fixture.py`, `golden_cities.py`, `golden_terrains.py`,
  `handmade_parquet.py`, `world_fixture.py` and others).
- `testdata/` holds committed fixtures that the viewer's Node tests and the reader crate read:
  `golden/` (50 files), `damaged/` (33), `reader/` (6), `anchors/`, `viewer/settings.json`.
  `testdata/overture/` holds only `catalog.json`; raw map data is never committed.

## Goals / Non-Goals

**Goals:**

- One test per case or behaviour, not one per scenario of a spec: a bake case checks every
  rule its input reaches through the recorded SHA-256 of its files.
- The suite needs no Python once this change is merged; Python is used once, during this
  change, to show that the Rust generator writes what the Python one wrote.

**Non-Goals:**

- Porting the Python tests one by one.
- Testing the packaged DLL from Rust: the C# programs load it and stay as they are.

## Decisions

### A crate `devkit/` in a workspace with the root crate

`devkit/` holds the generator, the integration tests and the developer program
`citybake-dev`; it depends on `citybake-native` and `worldmaps-reader`. The root
`Cargo.toml` gains a workspace of the root crate and `devkit`; `reader/` and `client/` keep
their own lock files as today.

Alternatives read and rejected: the generator under `cfg(test)` in the native crate (the
Node tests and the developer program need it outside `cargo test`); a cargo feature of the
shipped library (test code would ship in the crate); a dev-dependency of the root crate on
a crate that depends on it (Cargo builds the root crate twice, and types of the two copies
do not mix).

### Processes run the library through the developer program

Tests that need a process of their own (a kill while writing, a second writer, the lock)
spawn `citybake-dev native <arguments>`, which calls `citybake_native::run` as
`native/main.rs` does (read: `main.rs` only parses the arguments, calls `run` and prints).
Cargo gives an integration test the path of its own package's programs only, so the tests
of `devkit` cannot spawn `citybake-rs`. The packaged `citybake-rs.exe` stays covered by the
two Node tests and the C# programs.

### Expected outputs as SHA-256 lists

`testdata/expected/<case>.json` holds, per relative path, the SHA-256 of every file the
case writes, and the case's reports as JSON without `steps_seconds`, `total_seconds`,
`memory` and `placement_error_m` (the fields `tools/compare_bakes.py` leaves out today).
`CITYBAKE_RECORD=1 cargo test` writes them again. Committing the baked files instead was
rejected: the hashes give the same check, and the files can be baked again from the
generator at any time.

### Inputs written at test time, format fixtures committed

The releases, elevation tiles and areas of the bake cases are written by the generator
into a temporary folder per test and not committed. The golden, damaged and reader
fixtures and `testdata/viewer/settings.json` stay committed, because the viewer's Node
tests read them; the generator writes them (`citybake-dev fixtures testdata`) and a test
checks that its output equals the committed bytes. Their dumps are written by hand, as
`format-conformance` asks, and stay as they are. The one golden file assembled without the
writer (`handmade_parquet.py`) is assembled by hand in Rust too, with the `thrift` crate
the native crate already uses.

### Local HTTP server from `tiny_http`

The fetch, terrain fetch and base map tests serve the generated files from a local server
built on `tiny_http`, a dependency of the native crate already (read: `Cargo.toml`). It
answers ranges, fails, stalls before headers and during a body on request, as the Python
servers of `metadata_http.py` and `workflows.py` do.

### The C ABI in process

`abi.py` and `game_abi.py` load the DLLs through `ctypes`. The Rust tests call the same
`cb_*` and reader functions in process from the crates, which the DLLs export unchanged.
Loading the files themselves stays with the C# programs; a loader crate would add a
dependency for no check the C# programs lack.

### Where each Python test goes

The list of situations each module checks becomes either rows of a generated input or a
behaviour test; the module itself is not ported.

| Python modules (test functions) | In the Rust suite |
|---|---|
| Layers, geometry and tiles: `anchor_system`, `bake`, `cut_anchors`, `geometry`, `graph`, `green`, `heights`, `infrastructure`, `land_use`, `road_points`, `segment_lattice`, `segments`, `terrain_points`, `tiles_clip`, `tiles_cut`, `tiles_grid`, `tiles_tiling`, `walls`, `water`, `area_tiles`, `tile_bake`, `tile_bake_grid`, `tile_bake_workers`, `join`, `join_anchors`, `join_disk`, `terrain_bake` (493) | rows of the generated releases and elevation tiles, baked in cases with expected outputs; their stops in behaviour tests |
| File format: `citymap`, `tile_format`, `joined_format`, `terrain`, `terrain_tiles`, `conformance` (158) | golden and damaged fixtures from the generator; the Rust reader's and the JavaScript reader's dumps of them |
| Settings, areas, command line: `areas`, `settings_infrastructure`, `settings_tiles`, `settings_description`, `presets`, `warning`, `cli`, `baked_dir` (71) | refusal tests with their messages; the existing settings description test |
| Fetch and inspection: `fetch`, `fetch_region`, `terrain_fetch`, `basemap`, `inspect`, `footercache` (115) | tests against generated releases and the local server |
| World: `world_plan`, `world_run` (34) | tests on a generated world fixture of six 1 km tiles |
| Server, panel, runs, publication: `serve`, `bake_panel`, `runs`, `viewer_fixture`, `game_data` (49) | panel and publication tests in process |
| Numbers: `projection_tm`, `ieeemath`, `terrain_grid`, `terrain_spacing`, `terrain_warning` (41) | unit tests on the values the Python tests check |
| Real data: `seams`, `terrain_seams`, `baked_anchors`, `views`, `realdata_marker` (32) | tests that pass with a note without data; `citybake-dev seams` and `views` |
| Tools: `check_seams`, `compare_bakes` (12) | tests of `citybake-dev seams` and `compare` |
| Viewer against the bake: `viewer_sets`, `vendor_licences` (5) | a test that merges a set with `viewer/tiles.js` under Node and compares it with the join; a licence check of `viewer/vendor/` |
| Licences of installed packages: `dependency_licences` (11) | the crates' licences, in `58-remove-python` |
| Python only: `bake_math`, `bake_memory`, `import_direction`, `process_memory`, `tomlwrite`, `format_bench`, `parallel_bench`, `reading_bench`, `tile_bench` (32) | none: they check Python code or the Python experiments |

| `native/tests/` scripts | In the Rust suite |
|---|---|
| `offline.py`, `terrain_parity.py`, `terrain_fixture_native.py`, `deck_orders.py`, `file_names.py` | bake cases with expected outputs (paths included) |
| `leftovers.py`, `metadata_http.py`, `workflows.py`, `panel.py`, `snapshots.py`, `world_resume.py`, `abi.py`, `game_abi.py` | behaviour tests |
| `reader_reference.py`, `workflows_fixture.py` | the generator |
| `byte_parity.py`, `compare.py`, `compare_fetch.py`, `reports.py`, `readers.py`, `extras_parity.py`, `plan.py`, `reference_tables.py` | none: they compare with the Python baker or its tables |
| `sparse_terrain.py`, `tree_bench.py`, `map_profile.py` | none: measurements; `tools/measure-native.ps1` stays |

### The four tools

`seams` uses the native crate's own resolution of cut anchors (the seam pass of the bake)
in place of the Python `citybake.tiles.seams.resolve`; `views` reads the fetched tables with
the reader the bake uses; `mask` uses the world planner's test of the cells an outline
meets. Each is checked once against its Python tool on this machine before the Python
tools are removed in `58-remove-python`.

## Risks / Trade-offs

- [The generator misses a situation a Python helper wrote] → the release the Rust
  generator writes is compared with the Python helper's, table by table and row by row,
  once in this change; the committed fixtures are compared byte for byte.
- [The expected outputs record today's mistakes] → they record what the native baker
  writes today, which equals the Python baker's files on every compared case; a fault in
  both stays recorded until a change fixes it and records again.
- [A fetch writes other Parquet bytes on two runs] → the fetch tests compare the stored
  tables by SHA-256 when two runs agree, by decoded rows otherwise; which one is measured
  and written in `acceptance.md`.
- [The suite takes longer] → its time is measured and written in `acceptance.md`; no
  target is set.
