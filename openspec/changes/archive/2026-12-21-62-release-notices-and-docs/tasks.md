# Tasks

## 1. Branch

- [x] 1.1 Create `change/62-release-notices-and-docs` from `feature/python-to-rust` with
  `61-desktop-client-build` merged; check that `git log -1` shows its tip and `git status`
  lists nothing but uncommitted OpenSpec changes.

## 2. The code inside DuckDB

- [x] 2.1 Read in DuckDB's source at tag `v2.0.1` which third-party code the Windows shared
  library holds, and confirm the statically linked extensions on the fetched `duckdb.dll`
  with a probe kept under `data/62/`; write in `acceptance.md` each component with its
  licence, the file it was read from and whether the build was shown to compile it; verify
  that no component is offered only under a copyleft licence, else stop for the owner.
- [x] 2.2 Fetch each licence text at the tag in `tools/get-native-deps.ps1`, checked by
  SHA-256, into `.tools/duckdb/licenses/`, and stage it with `tools/package-native.ps1` into
  `licenses/duckdb/`; verify that the script, run with `.tools/duckdb/licenses/` removed,
  fetches every file with its recorded digest, and that a package staged with
  `-Output data/62/citybake` holds every file of the list.
- [x] 2.3 Replace the entry "third-party code compiled into duckdb.dll" of `licences.toml` and
  its row in `THIRD-PARTY-NOTICES.md` with the components found, their licences, duties and
  the folder of their texts; verify that both name every component of 2.1.

## 3. The Microsoft runtime

- [x] 3.1 Read Microsoft's redistribution terms for `msvcp140.dll` and
  `msvcp140_atomic_wait.dll` (the distributable code section of the Visual Studio licence and
  its list of redistributable files), and rewrite the reason of their entry in
  `licences.toml` and their row in `THIRD-PARTY-NOTICES.md` to name them, with the page and
  the date read; verify that `git grep -n -i shapely -- licences.toml THIRD-PARTY-NOTICES.md`
  finds nothing. The terms do not cover the PyArrow package's `msvcp140_atomic_wait` copy,
  whose import table that package's build rewrote; the owner decided that the project takes
  nothing from Python's packages, so Arrow C++, Parquet and these runtime copies leave the
  build in the next change. The reason therefore names Microsoft's terms, says which copy they
  do not cover and why, and that the files leave the packages with Arrow C++.

## 4. Documents

- [x] 4.1 Rewrite the sections of `README.md` on the desktop client and the native bake as the
  design says; verify that every link target of `README.md` is listed by `git ls-files` and
  none is under `docs/reports/`.
- [x] 4.2 In `POC-result.md`, `game-map-data.md`, `map-performance.md`, `native-byte-parity.md`,
  `native-rust-audit.md`, `native-rust-fixes.md`, `native-workflows.md`, `rust-bake.md`,
  `standalone-decisions.md` and `tokyo-startup-optimized.md` under `docs/reports/`, remove or
  replace each reference to a file, path or folder not in git, and each command of
  `citybake-rs`, as the design says; verify that
  `git grep -n -E '\.py\b|\.venv|src/citybake_cli|PYTHONPATH|citybake-rs' -- docs` finds
  nothing and that every command put in is listed by `citybake --help` or by `citybake-dev`'s
  usage.

## 5. Verification

- [x] 5.1 Run once, when the files are final, after `. .\tools\native-env.ps1`, the licence
  test that parses `licences.toml`: `cargo test --locked --release -p citybake-devkit --test
  licences`; it exits 0. Documents, specs and `tools/` scripts alone need no other check.
- [x] 5.2 List in `acceptance.md` what was not tested: at least the desktop package staged
  with `licenses/duckdb/` (it is staged in `63-interim-release-check`), a legal review of the
  duties found, and Linux (postponed by the project's rules).
