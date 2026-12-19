# Tasks

## 1. Branch

- [x] 1.1 Create `change/58-remove-python` from `feature/python-to-rust` with
  `57-rust-test-suite` merged; check that `git log -1` shows its tip and `git status` lists
  nothing but uncommitted OpenSpec changes.

## 2. Shared files and the program's name

- [x] 2.1 Move `src/citybake_cli/sql/*.sql` to `resources/sql/` and
  `src/citybake_cli/attribution.toml`, `src/citybake_cli/terrain_sources.toml` to
  `resources/`; change the `include_str!` paths; verify that the workspace builds and that
  `cargo test --workspace` passes with `src/` renamed away.
- [x] 2.2 Rename the program `citybake-rs` to `citybake` (`Cargo.toml`, `native/main.rs`, the
  messages that name the program, `tools/package-native.ps1`, `tools/measure-native.ps1`,
  `native/START.md`, `native/USAGE.md`, the Node tests of the native program); verify that
  the staged package holds `citybake.exe` and no `citybake-rs.exe`, and that the expected
  outputs of the test suite are unchanged.

## 3. Python removed

- [x] 3.1 Remove `src/`, `tests/`, `tools/check_seams.py`, `tools/compare_bakes.py`,
  `tools/find_views.py`, `tools/publish.py`, `tools/world_mask.py`, `experiments/`,
  `pyproject.toml`, `requirements-lock.txt` and the Python entries of `.gitignore`; verify
  that `git ls-files "*.py"` lists nothing.
- [x] 3.2 Replace the Python licence check by the crate licence check of `devkit` (runtime
  crates of the three manifests, Windows target, the allowed list of `project-checks`);
  remove the Python packages and their bundled components from `licences.toml` and
  `THIRD-PARTY-NOTICES.md`; verify that the check passes, and fails on a test manifest that
  adds an MPL-2.0 crate.
- [x] 3.3 Reword the code comments that say "as the reference does" or name a removed file
  (`native/`, `reader/`, `viewer/`); verify by searching for `reference` and `src/` in those
  folders and listing each hit left with its reason in `acceptance.md`.

## 4. Documents and rules

- [x] 4.1 Rewrite `README.md` (install and checks of the native build), `AI-ONBOARDING.md`,
  `docs/ARCHITECTURE.md` and every topic document that names a Python module, command or
  check, so that each describes the native modules and the `citybake` commands; verify that
  every command written in them runs as written.
- [x] 4.2 Turn every link of `docs/reports/` to a removed file into plain text; verify that
  no link of a tracked Markdown file points to a missing file.
- [x] 4.3 Update `AGENTS.md` as the owner ordered (Rust only, a bake compared with the native
  baker's own earlier files; crates and libraries that build for Windows and Linux; the Rust
  checks and the Node tests as the checks; no `.venv/`) and the command reference it links.
- [x] 4.4 Search tracked files outside `openspec/changes/archive/` and `docs/reports/` for
  `python`, `.venv`, `pytest`, `ruff`, `pyright`, `src/`, `citymap.`, `citybake.`,
  `citybake_cli` and `citybake-rs`; list each hit left with its reason in `acceptance.md`.

## 5. Specs

- [x] 5.1 Rewrite the Purpose of `openspec/specs/native-byte-parity/spec.md` to describe the
  bake's rules it holds; verify with strict OpenSpec validation of all specs and changes.

## 6. Verification

- [x] 6.1 Run the checks of `AGENTS.md` once, when the code is final, from a session with no
  Python on PATH: `cargo fmt --check`, `cargo clippy --workspace --locked --release
  --all-targets -- -D warnings`, `cargo test --workspace --locked --release`,
  `node --test "viewer/**/*.test.mjs"` and the two Node tests of the native program; all
  exit 0.
- [x] 6.2 List in `acceptance.md` what was not tested.
