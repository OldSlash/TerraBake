# Acceptance

Measured on this machine (Windows 11, the release build of the workspace).

## 1.1 Branch

| Check | Result |
|---|---|
| `git log -1` | `e18d528` (tip of `feature/python-to-rust`, 57 merged) |
| `git status` | only `openspec/changes/58-*`, `59-*`, `60-*` untracked |

## 2.1, 2.2 and 3.2: build and tests with `src/` gone

| Check | Result |
|---|---|
| `cargo build --workspace --locked --release` | exit 0, 30 s |
| `cargo test --workspace --locked --release` | exit 0, 89 s; native crate 40 passed, 1 ignored; devkit 65 passed |
| `git status testdata` after the run | no file changed |
| `tools/package-native.ps1 -Output data/58/pkg` | exit 0; holds `citybake.exe`, no `citybake-rs.exe` |
| `tools/measure-native.ps1` | names no program (it runs the path it is given); left unchanged |

## 3.1 Python removed

| Check | Result |
|---|---|
| `git ls-files "*.py"` | nothing |
| `.gitignore` | the Python part removed; `/dist/`, `/releases/`, `/client/target/`, `/reader/target/` kept |

## 3.2 Crate licence check (`devkit/tests/licences.rs`)

| Case | Result |
|---|---|
| runtime crates of `Cargo.toml` and `reader/Cargo.toml`, Windows target | pass; `png` read as `MIT OR Apache-2.0` and accepted |
| a temporary manifest with an MPL-2.0 crate, a crate without licence, a crate `MIT OR MPL-2.0` | fails naming `copyleft 0.1.0: licence MPL-2.0 is not allowed` and `unlicensed 0.1.0: no licence in its metadata`; the dual one passes |
| `client/Cargo.toml` | not checked: its lock does not resolve offline, and the owner chose not to fetch |

## 3.3 Comments in `native/`, `reader/`, `viewer/`

About 130 comments that said "as the reference does", named a Python function or module, or
named a removed file now state the rule; the test names `python_projection_sample` and
`reference_json_formats` became `projection_sample` and `json_formats`. What
`git grep -n -i -E "reference|src/" -- native reader viewer ":!viewer/vendor"` still finds:

| Hit | Reason it stays |
|---|---|
| `native/report.rs` (16 lines), `native/network.rs:1009` | node references of the road graph and the report keys `node_references`, `references_lost_with_a_part`, `references_on_a_vertex_of_another_node`: a term of the bake, and keys of the report files |
| `native/extras.rs:35`, `reader/src/extras.rs:92, 98`, `viewer/reader.js:821` | source and street name references of the companion files, and their error messages |
| `native/notice.rs:57` | the message "missing credit reference" |
| `native/panel/preview.rs:245` | the panel's "Reference estimate ... based on Osaka", a measured estimate |
| `viewer/views.json` (45 lines) | the key `metres_from_reference` of each named view |
| `native/ffi.rs:3` (`../reader/src/jobs.rs`), `viewer/*.js` (`./vendor/hyparquet/src/`) | paths of files that exist |

Comments that name a Python format the bytes follow keep naming it: `round` (`native/analysis.rs`,
`native/network.rs`), `math.fsum` and `repr` (`native/report.rs`, `native/terrain.rs`), the `:g`
format (`native/canonical.rs`). `viewer/tools/profile-map.js` has no user left: the script that
injected it was removed before this change; its comment no longer names it.

## 4.1 Documents

| Document | Change |
|---|---|
| `README.md` | layout of `native/`, `reader/`, `devkit/`, `resources/`; install and checks of the native build; use with `target\release\citybake.exe`, served by `citybake serve` |
| `docs/packages.md` | rewritten: the four crates, their modules, public functions, the commands of `citybake`, extension points |
| `docs/testing.md` | the checks; the fixtures named by their `devkit/` generators; the Rust test files instead of the Python suite |
| `docs/ARCHITECTURE.md`, `configuration.md`, `bake.md`, `bake-layers.md`, `bake-server.md`, `city-file.md`, `data-layout.md`, `fetch.md`, `game-map-data.md`, `geometry.md`, `interim-release.md`, `join.md`, `native.md`, `reports.md`, `terrain.md`, `terrain-file.md`, `tiles.md`, `viewer.md`, `viewer-drawing.md`, `viewer-panel.md`, `world.md` | each line naming a Python module, command, check or library (or `citybake-rs`, or "the reference") now names the native module or command, or states the rule; other sentences left as they were |
| `native/START.md`, `native/USAGE.md`, `reader/README.md`, `DATA-LICENSE.md`, `fetch.toml`, `tools/get-native-deps.ps1` | the program `citybake.exe`; Python mentions removed; `resources/terrain_sources.toml` |
| `AI-ONBOARDING.md` | no line named Python; unchanged |

Commands written in the documents and how they were run: the checks by 6.1; the program and
developer program by the runs of 6.1 (help, usage, a dump; below). The fetch, bake, join,
terrain, world, publish and serve commands of the documents are the program's commands under
its new name: the bake cases and the Node tests of the native program run them on generated
inputs; no command was run on fetched data or over the network.

## 4.2 Links

| Check | Result |
|---|---|
| relative links of tracked Markdown files to a missing file, before | 3, all in `docs/reports/native-rust-audit.md` (`src/...py`) |
| after they became code text | 0 |

## 4.3 Rules and command reference

| File | Change |
|---|---|
| `AGENTS.md` | "Rust only", a bake compared with the native baker's own earlier files; crates and libraries that build for Windows and Linux; GEOS as a separate library file of the baker; no `.venv/`; "The checks": `cargo fmt --check`, clippy, `cargo test` of the workspace and of the reader, the viewer's and the native program's Node tests; the two lines on one subagent and no clone kept |
| the command reference `AGENTS.md` links | every command with `target\release\citybake.exe` after `tools/native-env.ps1`; install and build; `citybake-dev compare`, `seams`, `views`, `mask`; `citybake serve` with its 200 check; the Python benches and `python -m` removed |

## 4.4 Search of tracked files

`git grep -i -F` for `python`, `.venv`, `pytest`, `ruff`, `pyright`, `src/`, `citymap.`,
`citybake.`, `citybake_cli`, `citybake-rs` outside `openspec/changes/archive/` and
`docs/reports/` (`data/58/logs/grep-4.4-after-lines.txt`). Each hit left:

| Hits | Reason |
|---|---|
| `copyright` (contains `pyright`): `LICENSE`, `client/webview2-rs-LICENSE.txt`, `viewer/vendor/*/LICENSE`, `resources/*.toml`, `testdata/expected/*.json` (the OSM copyright URL), `openspec/specs/licensing`, `tools/package-native.ps1:74` | not the tool |
| `citybake.exe`, `citybake.h`, `CityBake.cs` and the C# class `CityBake` (`citybake.`): `README.md`, `docs/*.md`, `native/USAGE.md`, `native/tests/*.cs`, the two Node tests, `THIRD-PARTY-NOTICES.md`, `licences.toml`, `tools/package-native.ps1` | the renamed program and the plugin's files |
| `src/` in paths that exist: `devkit/Cargo.toml`, `devkit/src/...`, `reader/src/...`, `client/src/lib.rs`, `native/ffi.rs` (`../reader/src/jobs.rs`), `viewer/*.js` (`./vendor/hyparquet/src/`), `viewer/vendor/hyparquet/**`, `tools/package-native.ps1:79` (a crate's `src/lib.rs`) | real files of the crates and vendored libraries |
| Python's number and text forms: `native/analysis.rs` (`round`), `canonical.rs` (`:g`), `network.rs` (`round(x, 6)`), `report.rs` (`math.fsum`, `repr`), `terrain.rs` (`repr`); `devkit/src/files.rs`, `tools/compare.rs`, `tools/mod.rs`, `world.rs` (`json.dumps`, `json.loads`, `repr`, `round`, `str(Path)`); the test `json_and_python_forms` of `devkit/tests/tools.rs`; `docs/reports.md:68` (`math.fsum`); `viewer/folders.test.mjs:7` (the listing page of Python's `http.server`) | the bytes of the reports, headers and listings follow these forms |
| `tools/get-native-deps.ps1` (`files.pythonhosted.org`) | the Shapely and PyArrow wheels are where GEOS and Arrow C++ come from until `59-rust-parquet-writer` and `60-rust-geometry` |
| `openspec/specs/` (bake-geometry, bake-panel, bake-report, bake-runs, bake-server, bake-terrain, citybake-cli, format-conformance, game-tile-extras, native-byte-parity, native-dev-tools, project-checks, tile-bake, viewer) | restated by this change's delta specs, applied when it is archived |
| `openspec/specs/` desktop-client, native-map-jobs, native-map-workflows, native-test-suite | requirements that the native program and its tests need no Python: true as written |

`openspec/specs/native-dev-tools` named `citybake-rs` and had no delta: a delta restating its
requirement with `citybake` was added to this change (`specs/native-dev-tools/spec.md`).

## 5.1 Spec

| Check | Result |
|---|---|
| Purpose of `openspec/specs/native-byte-parity/spec.md` | the bake's rules that fix its bytes |
| `openspec validate --all --strict --no-interactive` | 47 passed, 0 failed |
| `openspec validate 58-remove-python --strict` after the native-dev-tools delta | valid |

## 4.1 Commands run

| Command | Result |
|---|---|
| `target\release\citybake.exe --help` | exit 0; usage of `citybake` with its commands |
| `target\release\citybake-dev.exe` | exit 2 with its usage (no command given, by design) |
| `target\release\citybake.exe dump testdata\golden\full.city.parquet` | exit 0, `citymap-dump 0` |
| `target\release\citybake.exe bogus` | exit 2, the usage error naming the commands |

## 6. Bakes and pictures

| Item | Result |
|---|---|
| Bakes of the five areas | not baked: no map file can change (the embedded SQL and tables keep their bytes; only the program's name and its messages change), and the expected outputs of the test suite pass |
| Views | no view shot, because no file that is drawn changed |

## 6.1 Checks

Run once with the code final, after `. .\tools\native-env.ps1`.

| Check | Result |
|---|---|
| `cargo fmt --check` | exit 1 on `devkit/tests/licences.rs` (two asserts to wrap); after `cargo fmt`, exit 0 |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | exit 0 |
| `cargo test --workspace --locked --release` | exit 0, 82 s; every test binary ok, `projection_sample`, `json_formats` and both licence tests among them |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 478 of 478 |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | exit 0, 2 of 2 |

The first run's session had the WindowsApps aliases `python.exe` and `py.exe` on `PATH`;
`cargo test` and the two Node runs were run again with them taken off (`Get-Command python`
empty): exit 0 each, 52 s for the Rust tests, 17 test binaries ok and none failed.

`cargo test` ran again after the 22:01 run because non-comment Rust changed (two test names,
a variable name, the option help of `devkit/src/golden.rs`) and
`testdata/viewer/settings.json` changed (the help of `workers` and `trace_memory` now the
panel's own).

## 6.2 Not tested

- The desktop client's crate licences: `client/Cargo.lock` does not resolve offline on this
  machine, and the owner chose not to fetch its crates; the licence test checks the baker's
  and the reader's manifests only. The staging script still checks the client's crates when
  it stages the desktop package (not run).
- The reader's own tests (`cargo test --manifest-path reader/Cargo.toml`): only comments of
  `reader/` changed; not run.
- The fetch, bake, join, terrain, world, publish and serve commands of the documents on
  fetched data or over the network; no bake of the five areas, no view shot (above).
- The desktop package (`tools/package-desktop.ps1`), the reader's package and the managed
  Unity tests (`native/tests/*.cs`).
- Linux, postponed by the project's rules.
