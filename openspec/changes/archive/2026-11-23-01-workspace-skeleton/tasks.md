# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/01-workspace-skeleton` from `main`; verify `git log -1`
  shows the `main` tip and `git status` lists nothing changed besides the uncommitted
  `openspec/changes/` and `openspec/specs/`.

## 2. Environment and tools

- [x] 2.1 Create `.venv/` with the installed Python 3.14 and verify that
  `.venv` Python reports 3.14.
- [x] 2.2 Install pyright 1.1.414 with npm into `.tools/pyright/`, keep its
  `package-lock.json`, and verify that `pyright --version` prints 1.1.414.

## 3. Project skeleton

- [x] 3.1 Write `pyproject.toml`: name, version 0.1.0, `requires-python`, the pinned
  runtime dependencies, the `dev` group (pytest, ruff), setuptools as build backend with
  the src layout, and the console entry point `citybake`; verify that
  `pip install -e .[dev]` succeeds.
- [x] 3.2 Create `src/citymap/`, `src/citybake/` and `src/citybake_cli/` with an
  `__init__.py` each, a base exception in each library (`CitymapError`,
  `CitybakeError`) and `__version__` read from the project metadata; verify that each
  package imports.
- [x] 3.3 Add a test that reads the imports of each package and fails if `citymap`
  imports `citybake` or `citybake_cli`, or `citybake` imports `citybake_cli`; verify it
  passes and that it fails when such an import is added on purpose.
- [x] 3.4 Write `requirements-lock.txt` with `pip freeze --exclude-editable`, then
  install into a second, fresh environment from it and verify that both environments
  list the same packages and versions.

## 4. The command line

- [x] 4.1 Implement `citybake` with argparse: `--version`, `--help`, `--debug`, an empty
  subcommand list; verify with tests that `--version` and `--help` exit 0 and an unknown
  subcommand exits 2 with usage on standard error.
- [x] 4.2 Implement the error rule: the two base exceptions become one line on standard
  error and exit code 1, with the traceback only under `--debug`; verify with a test
  subcommand that raises each base exception.

## 5. Checks

- [x] 5.1 Add ruff settings (line length 100; rules E, F, I, B, UP) and pyright settings
  (`standard`, `src/` and `tests/`); verify that `ruff format --check`, `ruff check` and
  `pyright` pass.
- [x] 5.2 Add pytest settings, the `realdata` marker and the fixture that skips with a
  note when `data/raw/<area>/` is missing; verify that a marked test is skipped with the
  note on this machine.

## 6. Dependency licence check

- [x] 6.1 Write `licences.toml`: every package of the frozen list with its licence, the
  allowed list, the bundled components (GEOS in Shapely: LGPL-2.1; the parts of NumPy:
  0BSD, MIT, Zlib, CC0-1.0; certifi in pip: MPL-2.0) with the reason each is accepted,
  and pip left out as the installer.
- [x] 6.2 Implement the check as a pure function and its test over the installed
  environment; verify it passes, and verify with fake metadata that an MPL-2.0 package
  and an unlisted package each make it fail with the package named.

## 7. Licence and project documents

- [x] 7.1 Write `LICENSE` (MIT), `DATA-LICENSE.md` and the licence lines of `README.md`
  as the `licensing` spec requires; verify each statement of the spec against the text.
- [x] 7.2 Write `THIRD-PARTY-NOTICES.md` from `licences.toml`, with the GEOS duties;
  verify every runtime package and bundled component is in it.
- [x] 7.3 Write `docs/ARCHITECTURE.md` with the sections named in design.md, filled for
  what exists now; verify it links only to files in git.
- [x] 7.4 Update the commands section of `AGENTS.md` with the install, check and
  re-install commands; verify each command runs as written.

## 8. Verification and acceptance

- [x] 8.1 Run `ruff format --check`, `ruff check`, `pyright` and `pytest` from the
  repository root and verify all four exit 0.
- [x] 8.2 Write `acceptance.md` in this change folder: the results of 8.1 with their
  output summary, the result of the re-install check of 3.4, and the licence check
  result.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: Linux; installs on a
  machine without the npm cache; a pip version other than the one used).

## Workflow follow-up

- When the owner says so: one commit on the branch with the code, the docs and this
  change archived (its folder moved to `openspec/changes/archive/<date>-01-workspace-skeleton`,
  its delta specs merged into `openspec/specs/`), then
  `git merge --no-ff --log change/01-workspace-skeleton` into `main`.
