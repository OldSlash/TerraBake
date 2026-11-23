# Design

## Context

See proposal.md for why. Available: raw files and inspection counts of five areas (change
02), the geometry steps (change 03), the format with two readers and the dump (change
04). The bake library may not read files or the network; the command line reads and
writes, the library transforms arrays.

## Goals / Non-Goals

**Goals:**
- A bake whose structure the next three layers extend by adding a module each.
- A report that accounts for every building and measures every size and step.
- Licence outputs produced by the tool, never typed by hand.

**Non-Goals:**
- Speed work beyond array operations; the report shows where time goes first.
- Building parts as geometry.

## Decisions

### Split between command line and library

`citybake_cli.bake` reads the manifest, checks hashes and columns, reads the raw Parquet
with pyarrow (only the columns used), and passes arrays and the settings to
`citybake.bake(...)`. The library returns layer arrays and report data; `citymap` writes
the file; the command line writes the report and the notice. The attribution table is a
TOML file in `citybake_cli`, parsed there and passed into the library as data.

### One module per layer

`citybake.layers.buildings` now; `segments`, `water`, `green` later. A layer module
declares its name, the raw types and columns it reads, its drop reasons, and a function
from input arrays to output arrays plus counts. The pipeline, the report and the
`--layers` option iterate over a registry of these modules, so a new layer is a new file
and one line in the registry. This is the extension point `docs/ARCHITECTURE.md`
describes.

### Underground

A building is dropped as underground when `is_underground` is true. Read in the schema
documentation; change 02 confirmed or corrected it, and the inspection counts show how
many there are.

### Class defaults for height

Starting values in `bake.toml`, the planner's choice, from about 3 m per floor and a
typical floor count: house and detached 6 m, residential 9 m, apartments 15 m,
commercial and retail 12 m, office 20 m, industrial and warehouse 8 m, garage, shed and
roof 3 m, church 15 m, school 10 m. Classes not listed fall through to the 6 m fallback.
Only classes that change 02 counted in at least one area are listed; the report shows
how many buildings each default touched.

### Group table

The group code table of the format is filled from Overture's building subtype first and
its class second; the mapping is a table in the building module, tested entry by entry.

### Determinism

Morton codes on the unit grid with ties broken by Overture id; no sets in any path that
decides order; no parallel work in this change.

### Memory and time

Each step is timed with `time.perf_counter`; `tracemalloc` and pyarrow's allocator give
the peaks, as in change 03, and the report says which allocators they cover.

## Risks / Trade-offs

- [Invalid and odd geometries on real data] → the validation fallback of change 03 and
  the "invalid geometry" count; the report lists the ten worst cases by id with `--ids`.
- [Python too slow on Tokyo or Osaka] → the step times show it; a slow step is moved
  into array operations before anything else.
- [Class defaults look wrong in the picture] → they are settings, revisited after change
  06's screenshots.
