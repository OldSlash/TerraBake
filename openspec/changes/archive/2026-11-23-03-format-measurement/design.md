# Design

## Context

See proposal.md for why. After change 02, raw files of five areas from one release are
on disk with their manifests and inspection counts. The bake library `citybake` is empty;
it may not read files or the network, so the harness reads the raw files with pyarrow
and hands arrays to the library.

## Goals / Non-Goals

**Goals:**
- Geometry code that stays for the bake, tested on its own.
- Comparable numbers for both candidates on the same coordinates.
- A recommendation that follows from a rule written before the numbers.

**Non-Goals:**
- A polished format; the prototypes write and read back, nothing more.
- Tuning either candidate beyond the grid.

## Decisions

### Geometry in arrays

Shapely 2 functions on arrays of geometries for decoding (`from_wkb`), clipping,
simplification (`simplify` with `preserve_topology=False`, then validation), and
validity; NumPy for projection and rounding. Protected vertices are passed as a boolean
array per ring; simplification runs on the stretches between protected vertices, so a
protected vertex is an end point and cannot be removed. Cleaning removes repeated and
collinear vertices except protected ones.

### Rounding

`np.floor(np.abs(v) / unit + 0.5) * np.sign(v)`, because `np.round` rounds halves to the
even neighbour. A test fixes the two halves of the spec.

### Tolerances in `bake.toml`

Starting values, the planner's choice, to be revisited from pictures: buildings 0.3 m,
roads and rail 1.0 m, water 1.0 m, green areas 2.0 m. They are settings, not part of the
format.

### Candidate A, a container of our own (prototype)

Magic and version; a small JSON header; a binary block table (layer, block position,
feature count, stored size, raw size, CRC-32); then blocks back to back. A block holds
length-prefixed columns: feature offsets, ring offsets, ring roles, coordinate steps,
and the attribute columns. Variants: steps as zigzag varints or as fixed 16- or 32-bit
numbers left to zstd; steps restarting at every feature or chained from the feature
before.

### Candidate B, Parquet with our schema (prototype)

One row per feature; coordinates as list columns of integers; ring offsets and roles as
lists; one row group per block. Variants: plain encoding and delta binary packed for the
integer columns; zstd at the grid's level. Written by pyarrow.

### References

The raw extract of the same features (size only), and the same arrays as flat
uncompressed buffers, each starting on an 8-byte boundary.

### Grid

Coordinate unit 0.1, 0.2, 0.25 m; block edge 512 m, 1 km, 2 km, whole map; zstd level 3
and 19. Every combination for each candidate and variant, for buildings and for roads
and rail of each area.

### What is measured, and how

- Bytes per layer, per building, per vertex and per square kilometre: file sizes.
- Write time and read-back time into flat arrays: best of five runs with
  `time.perf_counter`.
- Peak memory: `tracemalloc` peak (NumPy reports its buffers to it) plus pyarrow's
  allocator peak; stated as such, since it is not the process's resident size.
- Share of time in Python itself: `cProfile`, the time of Python-level functions over
  the total. It bounds what a compiled rewrite could win.
- Exactness: the arrays read back equal the arrays written, element by element.
- For B, the file also opens in DuckDB and gives the same row count and coordinates.

### Where it lives

`experiments/format-bench/`, importing `citybake` for the geometry. It is outside the
product packages but under the same checks. After the owner's choice, change 04 deletes
the prototype that was not chosen.

## Risks / Trade-offs

- [The candidates come out close and the rule decides on a small margin] → the rule is
  fixed in the proposal before any number exists.
- [Timings on a desktop vary from run to run] → best of five, and the report states the
  spread.
- [Simplification at 1.0 m merges road vertices that later carry spans] → spans arrive
  in change 07 as protected vertices; this change measures roads without them, and the
  report says so.
