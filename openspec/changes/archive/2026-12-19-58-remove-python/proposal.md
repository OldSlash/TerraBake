# Proposal

## Why

Once `57-rust-test-suite` has given the native baker its own tests, its own generator and
its own tools, the Python packages serve nothing the project still needs, yet they shape
it:

- **The native build reads files out of the Python package.** The fetch and inspection SQL
  (`src/citybake_cli/sql/`, twelve files), the credit table `attribution.toml` and the terrain
  providers `terrain_sources.toml` are compiled into the native baker from
  `src/citybake_cli/`; removing or moving that folder breaks the build.
- **The specifications describe a second baker that is to go.** 21 requirements of
  `native-byte-parity` and about 30 of other capabilities say "as the reference does",
  "both bakers", `pytest`, `python -m http.server`, `tools/*.py` or Python's `math`; they
  cannot be met or checked once the Python baker is gone.
- **The checks and the install are Python's.** `ruff`, `pyright` and `pytest`, the frozen
  package list, the licence check of installed Python packages and 217 tracked `.py` files
  (`src/`, `tests/`, `tools/`, `experiments/`) remain.
- **The command has two names.** The specifications and most documents call the command
  `citybake`, the Python console script; the native program is `citybake-rs`.

## What Changes

- The shared SQL and the two tables move to `resources/` (`resources/sql/*.sql`,
  `resources/attribution.toml`, `resources/terrain_sources.toml`); the native build reads
  them there.
- **BREAKING**: the native program `citybake-rs` is renamed `citybake`, and its messages name
  `citybake`. The DLL, the C ABI and the reader keep their names.
- `src/`, `tests/`, `pyproject.toml`, `requirements-lock.txt`, `experiments/` and the Python
  tools in `tools/` are removed. The checks are the Rust checks and the Node tests.
- The specifications are restated without the Python baker: each "as the reference does"
  becomes the rule itself; `pytest` becomes `cargo test`; `python -m http.server` becomes a
  static file server without `/api/`; the Python-only requirements are removed.
- The licence check reads the crates of the lock files instead of installed Python packages;
  `licences.toml` and `THIRD-PARTY-NOTICES.md` drop the Python packages.
- The documents describe the native modules and commands; `README.md` installs the native
  build; the reports keep their text, and a link to a removed file becomes plain text.
- `AGENTS.md`'s rules and checks are updated as the owner ordered: Rust only, a bake
  compared with the native baker's own earlier files.

Out of scope: the Parquet writer and the geometry library, which still come from the
PyArrow and Shapely wheels as files (`59-rust-parquet-writer`, `60-rust-geometry`); the
merge of `main`'s pending commit; Linux, postponed by the project's rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: each requirement restated as the bake's own rule; the cross-engine
  requirement removed.
- `format-conformance`: the second reader is the native one; real-data checks run under
  `cargo test`.
- `project-checks`: Rust and Node checks, the lock files as the frozen list, crate licences;
  the image decoder's list removed.
- `citybake-cli`: errors with `--debug` give the error chain; running as a Python module
  removed.
- `game-tile-extras`: two readers instead of three; the reference baker's stop removed.
- `native-map-jobs`: the reader checked against the committed fixtures' dumps.
- `native-map-workflows`: ground anchors stated as rules.
- `viewer`: a static file server without `/api/` in place of Python's.
- `tile-bake`: seams under `cargo test`; one baker's file names.
- `bake-terrain`: pixel positions against the standard library; the stop stated for one
  baker.
- `bake-report`: Python's allocation tracer removed.
- `segment-heights`: the crossing point stated as a rule.
- `bake-runs`: steps as recorded commands, compared with `citybake-dev compare`.
- `bake-geometry`: the check of library calls on the Rust modules.
- `visual-acceptance`: views written by `citybake-dev views`.
- `bake-server`: static answers stated without Python's server.
- `bake-panel`: the panel absent under a static file server.
- `native-dev-tools`: the developer program built beside `citybake`.

## Impact

- `native/*.rs` (paths of the embedded files, program name), `Cargo.toml`,
  `tools/package-native.ps1`, `tools/measure-native.ps1`, `native/START.md`,
  `native/USAGE.md`, the Node tests of the native program.
- Removed: `src/`, `tests/`, `tools/*.py`, `experiments/`, `pyproject.toml`,
  `requirements-lock.txt`.
- `openspec/specs/` through the deltas; `docs/`, `README.md`, `AI-ONBOARDING.md`,
  `licences.toml`, `THIRD-PARTY-NOTICES.md`, `.gitignore`; `AGENTS.md`.
- No map file of the five test areas changes; the reports name the program as before
  (`citybake-native`).
