# Proposal: 03 format measurement

## Why

The owner's rule is that the city file format is chosen from measured numbers, not from
argument. Two candidates are open: a container of our own and a Parquet file with our
schema. Neither has been measured on real data, and the coordinate unit, the block size
and the compression level, which decide most of the file size, are unmeasured too. This
change produces the numbers and a recommendation by a rule fixed in advance; the owner
then chooses.

## What Changes

- The first real bake code, in `citybake`: decoding WKB, the local projection, clipping
  to the map box, simplification with protected vertices, rounding to the coordinate
  unit, cleaning, ring validation with a fallback, and the winding rule. It is the
  smallest pipeline that gives honest coordinates, and it stays for the bake.
- A measurement harness in `experiments/format-bench/`, outside the product packages,
  that writes the buildings, roads and rail of all five areas in each candidate form over
  a grid of settings, reads each back, checks the read-back is exact, and records sizes,
  times and memory.
- `docs/reports/M1-format.md`: the tables per area, what surprised, and a
  recommendation by the fixed rule.

The fixed rule: **Parquet with our schema, unless the container of our own is at most
half the size of the Parquet file on both Tokyo and Osaka, or the Parquet file fails to
open in DuckDB, or it takes more than one second to read back on any area.**

Out of scope: the format spec (change 04 writes it after the owner's choice), water and
green layers, spans on segments (change 07), any viewer.

## Capabilities

### New Capabilities

- `bake-geometry`: the geometric steps every layer of the bake goes through: projection,
  clipping, simplification, rounding, cleaning, validation, winding.

### Modified Capabilities

None.

## Impact

- New code: `src/citybake/` geometry modules; `experiments/format-bench/`.
- New tracked file: `docs/reports/M1-format.md`; new setting file `bake.toml` with the
  layer tolerances.
- No new dependency: NumPy, Shapely, pyarrow, zstandard and DuckDB are pinned already.
- Problems solved: the format would otherwise be chosen without numbers; the geometry
  steps every layer needs would otherwise be written inside the first layer's change.
