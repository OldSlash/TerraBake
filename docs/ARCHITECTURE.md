# Architecture

How 3DMap is built. Every change that changes what is described here updates this file in
the same change. Status: the workspace skeleton; no subcommand and no map logic exists yet.

## Purpose and boundaries

3DMap bakes open map data of one area (about 10 × 10 km) into one small binary city file,
reads it back, and shows it as a 3D map. The data is Overture Maps. The goal of this phase
is a file that is baked from real data and reads back correctly; the viewer exists only to
look at the result.

Inside: fetching the raw data of an area, the bake rules, the city file format with its
writer and reader, and a minimal browser viewer.

Outside: a game or game engine, a renderer meant to last, terrain, building parts, a road
graph, partial loading and levels of detail. Those are candidates for a later version.

## Requirements that shape it

- **Processing on the CPU.** Fetch and bake run from the command line; no GPU is needed.
  Only the browser that shows the result uses one.
- **Cross-platform code, Windows support for now.** The checks run on Windows. Nothing is
  tied to Windows: no shell scripts in the product, paths through `pathlib`, only libraries
  with prebuilt wheels for Windows and Linux.
- **Light and easy to change.** Few dependencies, all pinned. Work on whole arrays (NumPy,
  Shapely 2) rather than Python loops over vertices. Thresholds, tolerances and class lists
  live in configuration, not in code.
- **Usable alone or inside another project.** The format and the bake are libraries; the
  command line is a thin layer over them.
- **Reproducible.** The same raw files and settings give the same bytes on every run.
- **Licence duties from the first day.** Every baked file is treated as ODbL data, with a
  credit line built from its own sources (see [DATA-LICENSE.md](../DATA-LICENSE.md)).

## Overview

```text
Overture release ──fetch──▶ raw Parquet per area ──bake──▶ city file ──read──▶ viewer
   (S3, DuckDB)             data/raw/<area>/...            data/baked/       (browser)
```

1. **Fetch.** `citybake fetch` reads one Overture release for the boxes of the test areas
   and writes the raw Parquet files with a manifest.
2. **Bake.** `citybake bake` reads the raw files and the settings, runs the bake rules and
   writes the city file, a report and a notice file.
3. **City file.** One binary file per area, read back by the Python reader and by an
   independent reader in the viewer.
4. **View.** A static page draws the city file with three.js.

Only the skeleton exists so far; the steps arrive change by change.

## Components

One installable distribution, `citybake`, holds three packages under `src/`. They import
each other in one direction only, `citybake_cli` → `citybake` → `citymap`, which a test
checks by reading the imports of every module.

### `citymap`: the city file format

- Responsibility: the types of the format, the writer, the reader and the canonical dump.
- Inputs and outputs: arrays in memory to bytes, and back.
- Depends on: NumPy and `zstandard` (planned).
- Must not depend on: `citybake`, `citybake_cli`, Shapely, DuckDB, the network.
- Now: the package and its base exception `CitymapError`.

### `citybake`: the bake rules

- Responsibility: projection, span placement, clipping, simplification, rounding,
  validation, chunk assignment and the bake report.
- Inputs and outputs: arrays in memory, out as arrays for `citymap`. No file or network
  access.
- Depends on: `citymap`, NumPy, Shapely, `geographiclib` (planned).
- Must not depend on: `citybake_cli`, DuckDB, pyarrow.
- Now: the package and its base exception `CitybakeError`.

### `citybake_cli`: the command `citybake`

- Responsibility: arguments, configuration files, the fetch, reading raw Parquet, writing
  city files, reports and notices.
- Inputs: the command line, area and bake settings, raw Parquet files. Outputs: files in
  `data/`, messages and an exit code.
- Depends on: `citybake`, `citymap`, DuckDB, pyarrow, the standard library (`argparse`,
  `tomllib`).
- Must not depend on: anything that the libraries would need to import back.
- Now: `--version`, `--help` and `--debug`, no subcommands.

### The viewer (planned)

A static page in `viewer/` that imports nothing from `src/`, reads the city file with its
own reader, and draws it with three.js. Not built yet.

## Data and formats

- Raw data: Overture GeoParquet, fetched per area, kept in `data/raw/` (ignored by git).
- City file: the format is chosen after a measurement of candidate layouts; not written
  yet.
- Baked files: `data/baked/` (ignored by git).

## Library API

- `citymap.CitymapError`, `citybake.CitybakeError`: the base class of every error each
  library raises on purpose.
- `citymap.__version__`, `citybake.__version__`: the version of the distribution.
- `citybake_cli.main.main(argv, commands)`: runs the command line and returns the exit
  code; `commands` replaces the list of subcommands, which tests use.
- `citybake_cli.main.Command`: one subcommand, with its name, help, argument setup and run
  function.

## Configuration

- `pyproject.toml`: the distribution, its pinned direct dependencies, and the settings of
  ruff, pyright and pytest.
- `requirements-lock.txt`: every installed package with its exact version, written by
  `pip freeze --exclude-editable`.
- `licences.toml`: the licence of every package and of the components bundled inside them.

## Platform and running

- Python 3.14 in a virtual environment `.venv/` in the repository root; Node 24 for
  pyright, installed with npm into `.tools/pyright/`.
- Install: `pip install -r requirements-lock.txt`, then `pip install --no-deps -e .`.
  setuptools builds the project in pip's temporary build environment and is not installed
  into `.venv/`.
- The command `citybake` is a console script of the distribution.

## Errors and reports

- Each library raises its own exceptions, derived from its base class.
- The command line catches those two base classes only and prints one line,
  `citybake: error: <message>`, to standard error with exit code 1. `--debug` adds the
  traceback. Any other exception is a bug and keeps its traceback.
- Exit codes: 0 success, 1 library error, 2 usage error (argparse's own).

## Testing

- Four checks, run from the repository root before every commit: `ruff format --check`,
  `ruff check`, `pyright` (standard mode, `src/` and `tests/`) and `pytest`.
- Tests that need fetched data are marked `realdata` and use the `raw_area` fixture, which
  skips them with a note naming the data when `data/raw/<area>/` is absent.
- A test reads the licence of every installed package and compares it with
  `licences.toml`; an unlisted package or a licence outside the allowed list fails it.
- A test checks the import direction between the three packages.
- Randomized tests use the standard `random` module with fixed seeds.

## Extension points

- **A subcommand:** a `Command` added to `default_commands()` in `citybake_cli.main`.
- **A layer, a field, an output:** described here once the bake and the format exist.

## Decisions

| Date | Decision | Reason |
|---|---|---|
| 2026-11-22 | Python first; a rewrite in another language may follow and is then compared on the same areas | The heavy work runs in C and C++ libraries (GEOS, Arrow, DuckDB, NumPy) whichever language calls them; the risk of this phase is in the data and the format |
| 2026-11-22 | Three packages in one distribution | Another project can take the format alone or the bake alone; one install and one version line keep it simple |
| 2026-11-23 | setuptools as the build backend | Supports three top-level packages in one distribution; the alternatives either support one package (flit) or depend on an MPL-2.0 package (hatchling) |
| 2026-11-23 | pip and a frozen list, no lock tool | Python brings pip; `pip freeze` gives the same versions on re-install without another tool |
| 2026-11-23 | pyright from npm, not mypy | mypy depends on an MPL-2.0 package; the PyPI wrapper of pyright downloads the npm package at run time anyway |
| 2026-11-23 | Only licences that oblige nothing: MIT, Apache-2.0, BSD-2/3-Clause, 0BSD, ISC, Zlib, CC0-1.0, PSF-2.0; GEOS (LGPL-2.1) as the one exception | The owner's rule: nothing that could oblige the owner to open code; GEOS stays a separate, replaceable library |
| 2026-11-23 | Randomized tests on fixed seeds, no property-testing library | The widely used library is MPL-2.0; fixed seeds make every run the same |
