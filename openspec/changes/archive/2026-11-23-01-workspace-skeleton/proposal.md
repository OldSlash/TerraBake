# Proposal: 01 workspace skeleton

## Why

There is no project yet: nothing can be installed, checked or committed, and the licence
statements that must exist before the first commit are missing. Every later change needs
an installable Python project with one set of checks, and the fetch of change 02 is a
command of that project, so the skeleton comes first.

## What Changes

- A Python 3.14 project described by `pyproject.toml`, with every direct dependency
  pinned to an exact version and a frozen list of the whole environment, so that a
  re-install gives the same versions.
- Three packages under `src/`, empty for now: `citymap` (the city file format),
  `citybake` (the bake rules, no file or network access) and `citybake_cli` (the
  command `citybake`).
- The command `citybake` with `--version`, `--help` and `--debug`, and one way of
  turning library errors into a message and an exit code. Subcommands come later.
- The checks: `ruff format --check`, `ruff check`, `pyright` and `pytest`, with their
  settings, passing on the empty project. Pyright is installed with npm into
  `.tools/pyright/`.
- A dependency licence check that fails when an installed package carries a licence
  outside the allowed list.
- `README.md`, `LICENSE` (MIT), `DATA-LICENSE.md` and `THIRD-PARTY-NOTICES.md`.
- `docs/ARCHITECTURE.md`, the description of the system that later changes keep current.
- The commands section of `AGENTS.md`, with install and check commands.

Out of scope: fetching data, any bake rule, the city file format, the viewer, and Linux
support (this phase supports Windows; the code stays free of anything Windows-only).

## Capabilities

### New Capabilities

- `project-checks`: the checks every change runs, the reproducible install, and the
  dependency licence check.
- `citybake-cli`: the `citybake` command: version, help, exit codes and error messages.
  Later changes add subcommands to it.
- `licensing`: the licence statements of the repository: code licence, data licence,
  third-party notices. Later changes add the licence fields of city files and the notice
  written next to them.

### Modified Capabilities

None.

## Impact

- New files: `pyproject.toml`, the frozen list, `src/`, `tests/`, the licence and readme
  files, `docs/ARCHITECTURE.md`.
- New local folders, kept out of git: `.venv/`, `.tools/pyright/`.
- Dependencies pinned now: numpy 2.5.5, shapely 2.2.0, geographiclib 2.1, zstandard
  0.25.0, pyarrow 26.0.1, duckdb 2.0.1; for development pytest 9.2.0, ruff 0.17.6 and
  pyright 1.1.414.
- Problems solved: the project cannot be installed or checked; licence duties are not yet
  met; there is no architecture document to keep current.
