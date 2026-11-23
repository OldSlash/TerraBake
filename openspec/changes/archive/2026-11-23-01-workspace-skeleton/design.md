# Design

## Context

See proposal.md for why. The repository holds documents and the OpenSpec setup only. The
development machine has Python 3.14.4, Node 24.14 and npm 11.9. The supported platform
for now is Windows; the code must not depend on anything Windows-only, so that Linux
support later costs no rewrite. The owner's licence rule: nothing that could oblige the
owner to open code.

## Goals / Non-Goals

**Goals:**
- One command to install, one set of checks, and the same versions on every install.
- Package boundaries that let another project take the format or the bake alone.
- Licence statements in place before the first commit.

**Non-Goals:**
- Any subcommand of `citybake`; any map logic.
- Packaging for distribution (wheels, installers); the tool runs from its checkout.

## Decisions

### src layout with three packages in one distribution

`src/citymap/`, `src/citybake/`, `src/citybake_cli/`. One `pyproject.toml`, one
installation, so the three move together but import each other only in one direction:
`citybake_cli` → `citybake` → `citymap`. A test asserts that direction by reading the
imports of each package.
Alternative: three distributions. Rejected: three version lines and three installs for a
project of this size.

### Build backend: setuptools, run in an isolated build environment

Read on PyPI on 2026-11-23: setuptools 84.2.1, MIT, no dependencies; it bundles
`autocommand` (LGPL-3.0) among MIT, Apache-2.0 and BSD parts. pip builds the project in a
separate temporary environment, so setuptools is not installed into `.venv/` and is never
handed on.
Alternatives: flit_core (BSD) supports one top-level package per distribution, and we
have three; hatchling depends on `pathspec` (MPL-2.0).

### Installer and environment

`python -m venv .venv`, then pip, which Python 3.14 brings with it (pip 26.0.1 here).
Read on GitHub on 2026-11-23: pip bundles `certifi` (MPL-2.0). pip is the installer, not
a dependency of the project, and is never handed on; the licence check leaves it out by
name and says why. This exception is for the owner to confirm.
The direct dependencies are pinned with `==` in `pyproject.toml`; after installation
`pip freeze --exclude-editable` writes `requirements-lock.txt`, and installs use
`pip install -r requirements-lock.txt` followed by `pip install --no-deps -e .`. No
extra tool such as a resolver or lock manager.

### Pinned versions

Read on PyPI and npm on 2026-11-22 and 2026-11-23: numpy 2.5.5, shapely 2.2.0,
geographiclib 2.1, zstandard 0.25.0, pyarrow 26.0.1, duckdb 2.0.1; development: pytest
9.2.0, ruff 0.17.6; pyright 1.1.414 from npm. Their own dependencies were read on PyPI
on 2026-11-23 and all carry allowed licences. Development tools go into an optional
dependency group `dev` and into the frozen list.

### Pyright from npm into `.tools/pyright/`

`npm install --prefix .tools/pyright pyright@1.1.414`, with its `package-lock.json`, the
same way OpenSpec is installed. Alternative: mypy, rejected for its dependency `pathspec`
(MPL-2.0); the `pyright` package on PyPI is a wrapper that downloads the npm package at
run time.
Pyright runs in `standard` mode on `src/` and `tests/`.

### Ruff settings

Line length 100; rule sets: the default (`E`, `F`) plus `I` (import order), `B`
(likely bugs) and `UP` (modern syntax). Formatting by `ruff format` with defaults.

### Licence check as a test

`tests/test_dependency_licences.py` reads every installed distribution through
`importlib.metadata`: `License-Expression` first, then the `License ::` classifiers,
then the `License` field. It compares with `licences.toml`, the recorded list: each
package, its expected licence, and the bundled components with their licences and
reasons (GEOS in Shapely, the mixed parts of NumPy, certifi in pip). The check is a
pure function tested with fake metadata, so the MPL case is tested without installing
anything.

### Data-dependent tests

A pytest marker `realdata`; a fixture skips with a note when `data/raw/<area>/` is
absent. The checks then pass on a fresh clone.

### Errors at the command line

Each library has one base exception (`CitymapError`, `CitybakeError`). The command line
catches those two only; anything else is a bug and keeps its traceback. Exit codes:
0 success, 1 library error, 2 usage error (argparse's own).

### Architecture document

`docs/ARCHITECTURE.md` with these sections, most of them short now and filled by later
changes: purpose and boundaries; requirements that shape it (CPU only, cross-platform
code, Windows support for now, light and easy to change, usable alone or inside another
project); overview (fetch, bake, city file, viewer); components (for each package and
for the viewer: responsibility, inputs, outputs, what it depends on and must not depend
on); data and formats; library API; configuration; platform and running; errors and
reports; testing; extension points (adding a layer, a field, an output); decisions, each
with its reason and date. It states decisions in its own words and links only to files
in git.

## Risks / Trade-offs

- [The licence fields of some packages are free text and do not match an identifier] →
  the recorded list holds the expected text for those packages; a change in the text
  fails the check and is looked at by hand.
- [A frozen list written on Windows holds Windows-only packages such as `colorama`] →
  accepted while Windows is the supported platform; Linux support will need a second
  list or markers.
- [pip's bundled certifi is MPL-2.0] → pip is left out of the check by name, with the
  reason in the recorded list, and the owner confirms the exception.
