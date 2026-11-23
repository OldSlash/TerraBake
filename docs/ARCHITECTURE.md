# Architecture

How 3DMap is built. Every change that changes what is described here updates this file in
the same change. Status: the workspace skeleton, the fetch and the inspection of raw data,
the bake's geometric steps, the city file format with its two readers, and the bake of
the building layer.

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

The fetch exists; the other steps arrive change by change.

## Components

One installable distribution, `citybake`, holds three packages under `src/`. They import
each other in one direction only, `citybake_cli` → `citybake` → `citymap`, which a test
checks by reading the imports of every module.

### `citymap`: the city file format

- Responsibility: the types of the format, the writer, the reader and the canonical dump.
- Inputs and outputs: arrays in memory to bytes, and back.
- Depends on: NumPy and pyarrow (Parquet).
- Must not depend on: `citybake`, `citybake_cli`, Shapely, DuckDB, the network.
- Modules: `schema` (names, layer codes, columns, limits, defaults), `types`
  (`LayerArrays`, `CityFile`, `RowGroupInfo`), `writer` (`city_bytes`, `write_city`),
  `footer` (the footer checked and rebuilt before pyarrow reads it), `reader`
  (`read_city`), `dump` (the canonical dump), `errors` (`CitymapError`, `CityFileError`).

### `citybake`: the bake rules

- Responsibility: projection, span placement, clipping, simplification, rounding,
  validation, chunk assignment and the bake report.
- Inputs and outputs: arrays in memory, out as arrays for `citymap`. No file or network
  access.
- Depends on: `citymap`, NumPy, Shapely, `geographiclib` (planned).
- Must not depend on: `citybake_cli`, DuckDB, pyarrow.
- Modules: `projection` (the local plane), `geometry` (decode, clip, simplify, round,
  clean, validate, wind, as flat arrays), `blocks` (block of each feature, the
  whole-map block, Morton order), `settings` (the checked values of `bake.toml`),
  `timing` (step times), `pipeline` (the bake: layers, blocks, order, attribution,
  header), `layers/` (one module per layer: `buildings` now), `errors`.

### `citybake_cli`: the command `citybake`

- Responsibility: arguments, configuration files, the fetch, reading raw Parquet, writing
  city files, reports and notices.
- Inputs: the command line, area and bake settings, raw Parquet files. Outputs: files in
  `data/`, messages and an exit code.
- Depends on: `citybake`, `citymap`, DuckDB, pyarrow, the standard library (`argparse`,
  `tomllib`, `urllib`); Shapely and `geographiclib` for the inspection's area and length
  figures.
- Must not depend on: anything that the libraries would need to import back.
- Now: `--version`, `--help`, `--debug` and these subcommands:
  - `citybake bake <area>... | --all [--layers L,...] [--ids] [--settings bake.toml]`:
    the area's newest fetch, checked against its manifest (every file's SHA-256, every
    column the layers read), through the bake into `data/baked/<area>.city.parquet`,
    `<area>.report.json`, `<area>.NOTICE.txt` and, with `--ids`, `<area>.ids.tsv` (the
    Overture id of every feature in file order).
  - `citybake stats <file>`: the size figures of a city file (the report's `sizes`).
  - `citybake dump <file>`: the canonical dump.
  - `citybake fetch <area>... | --all [--force] [--source DIR] [--catalog URL]`: reads the
    current release id from Overture's STAC catalogue (`latest`), then fetches nine types
    (building, building_part, segment, connector, water, place, land, land_cover,
    land_use) for the areas, with DuckDB, into `data/raw/<area>/<release>/`.
  - `citybake inspect <area>... | --all`: runs the inspection over the newest complete
    fetch of each area and writes `inspection.json` next to its manifest.
- Modules: `areas` (area files and box checks), `overture` (catalogue, bucket, the nine
  types), `fetch`, `inspect_data`, `commands` (the subcommand list), `main`; the SQL of
  the fetch (one file per type) and of the inspection lives in `citybake_cli/sql/`.

### The viewer

A separate part in `viewer/` that imports nothing from `src/`. Now: its reader,
`viewer/reader.js`, an ES module that runs unchanged in a browser and under Node, written
from the format spec; `viewer/tools/dump.mjs` prints the canonical dump with it; its tests
run with `node --test "viewer/**/*.test.mjs"`. Libraries are copied into `viewer/vendor/`
with their licence and a `source.json` (name, version, source, integrity, changes):
hyparquet 1.33.1 (Parquet) and fzstd 0.1.1 (zstd), both MIT. The page that draws comes
later.

## Data and formats

- Areas: `areas/<name>.toml` with a `name` and a `box` (west, south, east, north in WGS84
  degrees). A box that is empty, inverted, out of range or larger than 50 km on a side is
  refused before any network access. Five areas of about 10 × 10 km: Bangkok, Tokyo,
  Osaka, Kamikōchi, Boston.
- Raw data: `data/raw/<area>/<release>/<type>.parquet`, one file per type, as fetched:
  every column of the release file, plus `geometry_wkb` (the geometry as plain WKB) and a
  JSON text copy `<column>_json` of each nested column the bake reads (`sources` for every
  type; `road_flags`, `rail_flags`, `level_rules`, `subclass_rules` and `width_rules` for
  segments). A feature is fetched when its bounding box overlaps the area's box, so
  features crossing the edge are whole. Rows are sorted by id.
- Next to them: `manifest.json` (area, box, release, catalogue, source, time of fetch,
  tool and DuckDB versions, per type the rows, SHA-256, file size, time and bytes read),
  `plans/<type>.txt` (the row groups fetched from each file, the total and the bytes read), and `inspection.json` once inspected. `data/` is ignored by
  git.
- City file: two forms were measured on the five areas, a container of our own and a
  Parquet file with our schema (`docs/reports/M1-format.md`). By the rule fixed
  beforehand the result is Parquet: the container of our own was 20 to 40 % smaller in
  the dense areas, never half the size.
- The city file format (`openspec/specs/city-file-format/spec.md`): one Parquet file
  `<area>.city.parquet`, one row per feature of every layer, one row group per layer and
  block. Common columns `layer`, `block` (-1 for the whole-map block), `kind`, `x0`,
  `y0`, `part_sizes`, `part_roles`, `xs`, `ys` (lists relative to the first vertex);
  each layer may add its own columns, null in other layers' rows. The header is one JSON
  object under the key `citymap` in the file's key-value metadata: place and units
  (`unit_m`, `block_m`, `origin`, `m_per_degree`, `box`, `blocks_x`), provenance
  (`release`, `license`, `attribution`, `tool`, `settings`) and contents (`layers`,
  `row_groups` with each group's byte range and CRC-32). Written with zstd at level 19,
  PLAIN encoding, no dictionary; defaults unit 0.1 m and block edge 2 km.
- Baked files: `data/baked/` (ignored by git).

## Library API

- `citymap.CitymapError`, `citybake.CitybakeError`: the base class of every error each
  library raises on purpose.
- `citymap.__version__`, `citybake.__version__`: the version of the distribution.
- `citybake_cli.main.main(argv, commands)`: runs the command line and returns the exit
  code; `commands` replaces the list of subcommands, which tests use.
- `citybake_cli.main.Command`: one subcommand, with its name, help, argument setup and run
  function.
- `citymap.write_city(path, header, layers)` and `citymap.city_bytes(...)`: write a city
  file from `LayerArrays` (features already in file order, grouped by block); the writer
  adds `format`, `format_version`, `layers`, `row_groups` and `settings.zstd_level`.
- `citymap.read_city(path or bytes) -> CityFile`: the header, each layer as flat arrays
  (per feature its block, kind and offset into its parts; per part its role and offset
  into its vertices; absolute x and y in units), and the row groups.
- `citymap.dump(city) -> str`: the canonical dump. `citybake dump <file>` prints it.

## Geometry

Every layer goes through the same steps, in this order, on whole arrays (`citybake.geometry`):

1. **Decode** the WKB with Shapely.
2. **Project** to a local plane in metres (`citybake.projection.LocalProjection`): the
   WGS84 meridian radius M and prime-vertical radius N at the latitude φ₀ of the box
   centre; x = (λ − λ_west) · m_x and y = (φ − φ_south) · m_y with m_x = N cos φ₀ · π/180
   and m_y = M · π/180 metres per degree. The origin is the box's south-west corner.
   Trigonometry runs only for these constants; each vertex takes a subtraction and a
   multiplication per axis, so the result is the same on every platform. Measured: on
   1000 random pairs in each of the five boxes the planar distance is within 0.1 % of the
   geodesic distance (`geographiclib`); the round trip through m_x and m_y is exact to
   1e-6°.
3. **Clip.** A building is kept whole when the centre of its bounding box lies inside the
   box, so it may reach past the edge (coordinates below zero are allowed). Other area
   layers are intersected with the box; lines are cut at it, and a line that leaves and
   comes back stays one feature with several parts.
4. (Filters that need metres belong to each layer.)
5. **Simplify** with the layer's tolerance from `bake.toml` (Douglas–Peucker through
   Shapely, `preserve_topology=False`). Protected vertices (later: span boundaries) end
   the stretches that are simplified, so they are never removed.
6. **Round** to the coordinate unit, halves away from zero: the metres are multiplied by
   1/unit (an exact integer for 0.1, 0.2 and 0.25 m) and rounded explicitly, since
   NumPy's rounding takes halves to the even neighbour.
7. **Clean**: drop repeated vertices and vertices on a straight line (on rings also
   spikes), never protected ones and never the ends of a line; the closing vertex of a
   ring is not kept.
8. **Validate** each ring: at least three distinct vertices, a non-zero area (exact, in
   integers) and no self-crossing (Shapely's `is_simple` on the rounded ring). A feature
   whose simplified form fails is taken unsimplified, rounded and cleaned; if that fails
   too it is dropped and counted under "invalid geometry".
9. **Wind**: outer rings counter-clockwise, holes clockwise, in the x-east, y-north frame;
   each ring also carries its role (0 outer, 1 hole). A MultiPolygon stays one feature
   with several outer rings.
10. **Blocks and order** (`citybake.blocks`): a feature belongs to the block holding the
    centre of its bounding box (or to the one block of the whole map); inside a block
    features follow the Morton curve of that centre, ties broken by the Overture id.

The output is `FlatGeometry`: per feature an offset into its parts, per part an offset
into its vertices, integer x and y in units from the south-west corner, the role of each
part, the input row of each feature, and the drops by reason.

Measured on Tokyo's 224 624 fetched buildings at 0.1 m with 0.3 m tolerance: 223 995
kept, 626 outside the box, 3 invalid, 7 kept unsimplified; 1 115 741 vertices; 4 s.

## Bake

`citybake bake` reads, `citybake.pipeline.bake` transforms, `citymap` encodes; the library
reads no file.

- **Layer registry** (`citybake.layers.LAYERS`). A layer module declares `NAME`, `CODE`,
  `RAW_TYPE`, `COLUMNS` (the raw columns it reads), `DROP_REASONS` and
  `bake(raw, projection, settings, timer) -> LayerOutput`. The pipeline, the input
  checks, `--layers` and the report iterate over the registry: a new layer is a new
  module and one entry there. Its columns in the city file are declared in
  `citymap.schema.LAYER_COLUMNS` and in `viewer/reader.js`.
- **Order of steps**, each timed: read, decode, project, place span boundaries (layers
  with spans), clip, filter, simplify, round, clean, validate, wind, assign to a block,
  sort, encode.
- **Blocks**: block edge 2 km by default; a feature wider or taller than a block goes into
  the whole-map block; the file's `blocks_x` gives the block grid's width.
- **Buildings** (`citybake.layers.buildings`): dropped when underground, when the centre
  of the bounding box lies outside the map box, or when the projected footprint is below
  `buildings.min_area_m2` (10 m²); holes below `min_hole_area_m2` (20 m²) closed. Height:
  `height`, else floors × `floor_height_m` (3 m), else the class default of
  `[buildings.class_height_m]`, else `fallback_height_m` (6 m), with the source stored
  (1 measured, 2 floors, 3 class default, 4 fallback). Lower height when above zero, the
  parts flag, and the group code (subtype first, then class; table in the module) as
  the layer's `kind`. Columns: `height_dm`, `min_height_dm` (decimetres),
  `height_source`, `has_parts`.
- **Attribution**: `citybake_cli/attribution.toml` mirrors Overture's attribution page
  (address and date read are in it), keyed by the dataset names found in `sources`. The
  credit line is Overture with its release, then each dataset found in the kept
  features' sources, in the table's order. A dataset missing from the table stops the
  bake before anything is written.
- **Report** (`<area>.report.json`): per layer read, written and dropped by reason (they
  add up); building figures (height sources, data sources, class defaults used, groups,
  holes closed, vertices before and after simplification); sizes (per layer and column,
  raw and stored, header bytes, bytes per building, vertex and km²); step times; peaks
  of tracemalloc and Arrow's allocator; settings, release, tool version; sources.
- **Notice** (`<area>.NOTICE.txt`): the ODbL notice with its link, the credit line, each
  dataset with its licence and the features it is the first source of (they add up to
  the file's features) and those that name it, the release, the box, how the file was
  made and where the tool's source is (`[tool].source` in `bake.toml`).
- **Reproducible**: the same fetch and settings give the same bytes (no time in the
  file; order by Morton code and id; no parallel work).

## Fetch

- **Two steps per type.** First the remote read, with pyarrow: the type's files are
  opened as one dataset, their footers read in parallel, and only the row groups whose
  `bbox` statistics overlap one of the run's boxes (the boxes joined by `OR`) are fetched,
  with every column, into a local work file. Then DuckDB runs the type's SQL file
  (`sql/fetch_<type>.sql`) over that work file once per area: the box filter, the
  geometry as plain WKB (`ST_AsWKB`, in DuckDB's core; no spatial extension), the JSON
  copies, rows sorted by id, written with `COPY`.
- **Why pyarrow for the remote read.** Over the network DuckDB fetches the deeply nested
  columns of segments in many small requests. Measured on Kamikōchi's six row groups of
  segments: 413 s with DuckDB, 138 s with its `prefetch_all_parquet_files` setting, 21 s
  with pyarrow; DuckDB reads the same rows from a local file in well under a second.
  pyarrow also skips row groups under an `OR` of the boxes (segments: 57 of 16 384 row
  groups for the five areas), which DuckDB does not (water: 4352 of 4352 row groups read
  under `OR`).
- **One release per run**, the catalogue's `latest`, recorded in every manifest.
- **Anonymous access.** pyarrow's S3 filesystem with `anonymous=True` and region
  `us-west-2`: no credentials are looked up or sent. `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` are also removed from the process.
  DuckDB's spill files go to `data/duckdb/tmp/`, so the tool writes nothing outside the
  project.
- **Bytes read** are the compressed size of the row groups fetched plus the file footers,
  from the files' own metadata; the stored plan (`plans/<type>.txt`) lists, per file, the
  row groups fetched and the total.
- **No partial result.** Each area is written into `data/raw/<area>/.<release>.partial/`
  and renamed to `<release>/` when every type and the manifest are written; on any error
  every partial folder of the run is removed. An existing release folder is kept unless
  `--force` is given.
- `--source` points the fetch at a local folder of the bucket's layout
  (`<release>/theme=<theme>/type=<type>/*`); the tests use it with small synthetic
  releases.

## Inspection

Counts are SQL over the fetched files (`citybake_cli/sql/inspect.sql`, one named query
per topic). Vertex counts, holes, geometry types, water and green areas, and overlaps are
computed with Shapely on a local plane with the WGS84 radii at the box centre, clipped to
the box. The range-measure check takes up to 2000 segments with inner connectors and
compares each connector's stated position `at` with the fraction of geodesic length
(`geographiclib`), of planar length in degrees, and of length on the local plane.

## Configuration

- `pyproject.toml`: the distribution, its pinned direct dependencies, and the settings of
  ruff, pyright and pytest.
- `requirements-lock.txt`: every installed package with its exact version, written by
  `pip freeze --exclude-editable`.
- `licences.toml`: the licence of every package and of the components bundled inside them.
- `bake.toml`: the bake settings, written into every city file's header: `[format]`
  (unit 0.1 m, block edge 2 km, zstd level 19), `[tolerance_m]` per layer, `[buildings]`
  (minimum area and hole area, floor height, fallback height, `[buildings.class_height_m]`)
  and `[tool].source`. Starting values, revisited from pictures. The library checks them.
- `src/citybake_cli/attribution.toml`: the credit of every source dataset.

## Platform and running

- Python 3.14 in a virtual environment `.venv/` in the repository root; Node 24 for
  pyright, installed with npm into `.tools/pyright/`.
- Install: `pip install -r requirements-lock.txt`, then `pip install --no-deps -e .`.
  setuptools builds the project in pip's temporary build environment and is not installed
  into `.venv/`.
- The command `citybake` is a console script of the distribution.

## Errors and reports

- Each library raises its own exceptions, derived from its base class. Any damage to a
  city file raises `citymap.CityFileError` (a `CitymapError`), naming the row group by
  layer and block where it can; nothing else leaves `read_city`. Before pyarrow sees a
  file, the reader parses its footer with its own bounds-checked Thrift reader, checks
  the schema and every column chunk, and hands pyarrow a rebuilt footer holding only the
  checked fields: pyarrow 26 aborts the process on some damaged footers (measured). The
  row group CRC-32s cover the data pages. The viewer's reader does the same checks on the
  raw footer before hyparquet builds its metadata (hyparquet did not finish on a schema
  with a negative child count) and reads one column at a time.
- The command line catches those two base classes only and prints one line,
  `citybake: error: <message>`, to standard error with exit code 1. `--debug` adds the
  traceback. Any other exception is a bug and keeps its traceback.
- The command line's own errors (a missing area file, a refused box, a failed fetch)
  are `citybake_cli.errors.CliError` and are reported the same way.
- Exit codes: 0 success, 1 library or command error, 2 usage error (argparse's own).

## Testing

- Five checks, run from the repository root before every commit: `ruff format --check`,
  `ruff check`, `pyright` (standard mode, `src/`, `tests/` and `experiments/`), `pytest`
  and `node --test "viewer/**/*.test.mjs"`.
- Golden files in `testdata/golden/`, each with its canonical dump written by hand:
  `handmade.city.parquet`, assembled byte by byte from the spec by
  `tests/handmade_parquet.py` without pyarrow or the writer, and `full.city.parquet`,
  written by the writer, covering every header field, holes, several outer rings, the
  whole-map block, an unknown code and an unknown layer. A test fails when the writer's
  bytes for the golden city change: that is a format change and goes through the spec.
- Damaged input: every truncation of the golden files, a changed byte in each row group,
  absurd counts, an oversized header, seeded random damage and arbitrary bytes; both
  readers must give a value or their format error, nothing else.
- Conformance: `tests/test_conformance.py` dumps every golden file and every city file
  in `data/baked/` with both readers and compares the bytes, naming the first differing
  line.
- The licences of the libraries in `viewer/vendor/` are checked by a test like the Python
  ones.
- Tests that need fetched data are marked `realdata` and use the `raw_area` fixture, which
  skips them with a note naming the data when `data/raw/<area>/` is absent.
- A test reads the licence of every installed package and compares it with
  `licences.toml`; an unlisted package or a licence outside the allowed list fails it.
- A test checks the import direction between the three packages.
- Fetch and inspection are tested on small synthetic releases written by
  `tests/overture_fixture.py` in the bucket's layout, with the column types of the real
  schema for the columns the tool reads.
- Randomized tests use the standard `random` module with fixed seeds.
- The measurement of the city file candidates lives in `experiments/format-bench/`,
  outside the product packages but under the same checks; its tests run in `pytest`
  (the folder is on pytest's and pyright's path).

## Extension points

- **A subcommand:** a `Command` added to `COMMANDS` in `citybake_cli.commands`.
- **A layer:** a module in `citybake/layers/` with the declarations above, one entry in
  `LAYERS`, its columns in `citymap.schema.LAYER_COLUMNS` and `viewer/reader.js`, its
  codes in the format spec, and a golden file with a hand-written dump.
- **A field of a layer:** a column in its `LayerOutput.columns`, declared in both readers
  and the spec; older readers skip it.
- **An output:** written by `citybake_cli.bake.run_bake` next to the city file.
- **A fetched type:** an entry in `citybake_cli.overture.TYPES` and its
  `sql/fetch_<type>.sql`. A type added later means fetching every type of the area again,
  from the release current then, so that all layers come from one release.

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
| 2026-11-23 | The fetch reads each type once per run with pyarrow, then writes each area's file with DuckDB from a local work file | DuckDB's remote reads of nested columns are slow over a long network path (segments: 413 s against 21 s); pyarrow skips row groups under an `OR` of the boxes |
| 2026-11-23 | DuckDB's spill files and any extension stay in `data/duckdb/` | The tool writes nothing into the user's home folder |
| 2026-11-23 | The bake's geometry in a fixed order: project, clip, simplify, round, clean, validate with an unsimplified fallback, wind | Placing anything after rounding or simplifying moves it; rounding can break rings, so validation comes after it |
| 2026-11-23 | The city file form is Parquet with our schema | Measured: the container of our own was never half the size of Parquet on Tokyo and Osaka (smallest ratio 0.60), Parquet opened in DuckDB and read back in at most 0.06 s |
| 2026-11-23 | The city file is Parquet with our schema; header in the key-value metadata with a CRC-32 per row group | The measurement's rule chose Parquet; the browser reader does not check Parquet's page checksums, so the format carries its own |
| 2026-11-23 | The readers check and rebuild the Parquet footer themselves before the Parquet library reads it | pyarrow 26 aborted the process and hyparquet did not finish on some damaged footers in the randomized tests |
| 2026-11-23 | One module per layer behind a registry | The next layers add files, not edits to shared code |
| 2026-11-23 | Credits from a table that mirrors Overture's attribution page; an unknown dataset stops the bake | The data's own licence fields do not give the credit wording; no credit line is typed by hand |
