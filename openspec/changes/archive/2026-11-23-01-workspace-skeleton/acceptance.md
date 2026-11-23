# Acceptance: 01 workspace skeleton

Run on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14,
npm 11.9, pip 26.0.1), on the branch `change/01-workspace-skeleton`.

## The four checks (task 8.1)

Run from the repository root in PowerShell, with the commands of `AGENTS.md`:

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 78 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` 1.1.414 | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` 9.2.0 | 0 | 25 passed, 1 skipped |

The one skipped test is the `realdata` example; pytest printed
`needs fetched data in data/raw/bangkok/ (run `citybake fetch bangkok`)`.

A formatting fault is reported: before the first `ruff format`, `ruff format --check`
exited 1 and named `tests\conftest.py` and `tests\test_cli.py`.

## Import direction (task 3.3)

`tests/test_import_direction.py` passed. With a module `src/citybake/_probe_wrong_import.py`
holding `import citybake_cli` added on purpose, the test failed and named
`citybake/_probe_wrong_import.py: imports citybake_cli`; the module was then removed.

## Reproducible install (task 3.4)

`requirements-lock.txt` was written with `pip freeze --exclude-editable` (13 packages). A
second, fresh environment was created with `py -3.14 -m venv`, installed with
`pip install -r requirements-lock.txt` and `pip install --no-deps -e .`, and its
`pip freeze --exclude-editable` was byte-identical to `requirements-lock.txt`.

The PowerShell form of the freeze command in `AGENTS.md` (`Out-File -Encoding ascii`)
gives the same lines.

## Licence check (task 6.2)

- Over the installed environment: no problem; every package of the frozen list is named
  in `licences.toml` with an allowed licence.
- With fake metadata: an MPL-2.0 package fails, naming the package and `MPL-2.0`; an
  unlisted package fails, naming the package; a changed licence text fails, naming both
  texts.
- Bundled components found in the wheels and recorded: GEOS 3.14.1 in Shapely (LGPL-2.1);
  NumPy's own parts; OpenBLAS 0.3.34 and LAPACK in NumPy (BSD); the GCC runtime library in
  NumPy's OpenBLAS DLL (GPL-3.0-or-later with the GCC runtime library exception); the
  Microsoft Visual C++ runtime in the NumPy, Shapely and pyarrow wheels; Arrow C++'s
  third-party code in pyarrow (all permissive); certifi in pip (MPL-2.0).

## Command line (tasks 4.1, 4.2)

`citybake --version` prints `citybake 0.1.0` and exits 0; `--help` exits 0 and lists the
commands; `citybake nosuchcommand` and `citybake` alone exit 2 with usage on standard
error. A test subcommand that raises `CitymapError` or `CitybakeError` gives one line
`citybake: error: <message>` and exit 1; with `--debug` the traceback comes first.

## Not tested (task 8.3)

- Linux: nothing was run there.
- An install on a machine without the npm cache, or without network access.
- Any pip version other than 26.0.1; any Python other than 3.14.4.
- The third-party code compiled into DuckDB: the wheel lists none and its source tree was
  not read.
- Whether the frozen list installs on Linux: it holds `colorama`, a Windows-only
  dependency of pytest.
- That the copyright line in `LICENSE` is the one the owner wants; it was taken from the
  neighbouring project's licence.

## Before the commit

Run again after the change was archived, on the branch `change/01-workspace-skeleton`:
`ruff format --check` 0 (82 files), `ruff check` 0, `pyright` 0 errors, `pytest` 26
passed. The `realdata` example ran this time, since a fetch had created `data/raw/bangkok/`.
`openspec validate --specs` passed for the three new specs.
