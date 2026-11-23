# M1: the city file format, measured

The numbers the city file format is chosen from. Two candidates were written from the
same real data and read back: **A**, a container of our own, and **B**, a Parquet file
with our schema. Measured on 2026-11-23 on the development machine (Windows 11, Intel
Core Ultra 9 275HX, 24 threads, 31 GB; Python 3.14.4, NumPy 2.5.5, pyarrow 26.0.1,
zstandard 0.25.0, DuckDB 2.0.1), from Overture release 2026-11-18.0, with the prototypes
in `experiments/format-bench/`. Every number below was measured by that tool, which writes
its raw results to `data/format-bench/`; they stay out of git.

## 1. What was measured

**Input.** The buildings, and the roads and rail, of each area, through the bake's
geometric steps: decode, project to the local plane, clip (buildings kept whole by the
centre of their bounding box, lines cut at the box), simplify (buildings 0.3 m, roads and
rail 1.0 m), round to the unit, clean, validate, wind. No building rule (heights, minimum
areas) and no span is applied yet. Attributes: a height in decimetres for buildings; a
kind (road or rail) and a class code for segments.

| Area | Buildings in → out | Building vertices | Segments in → out | Segment vertices |
|---|---|---:|---|---:|
| Bangkok | 192 640 → 191 933 | 868 197 | 42 965 → 42 952 | 135 921 |
| Tokyo | 224 624 → 223 995 | 1 115 741 | 72 154 → 72 138 | 215 312 |
| Osaka | 278 721 → 278 100 | 1 371 732 | 67 235 → 67 229 | 180 328 |
| Kamikōchi | 62 → 62 | 491 | 382 → 381 | 7 010 |
| Boston | 74 649 → 74 400 | 430 813 | 54 962 → 54 954 | 173 510 |

At a unit of 0.1 m. Almost all features dropped lie outside the box by the clipping
rule; across the three units at most 14 per layer and area were dropped as invalid
geometry (Tokyo's buildings at 0.2 m), and at most 13 were kept in their unsimplified
form (Osaka's buildings).

**Candidates.**

- **A**, a container of our own: magic, version, a JSON header, a binary block table
  (layer, block position, feature count, stored and raw size, CRC-32), then one zstd
  frame per block holding length-prefixed columns: parts per feature, vertices per part,
  part roles, x and y steps, attributes. Four variants: steps as zigzag varints or as
  fixed 16/32-bit numbers left to zstd; steps restarting at each feature or chained from
  the feature before.
- **B**, Parquet with our schema: one row per feature (`x0`, `y0`, `part_sizes`, `roles`,
  `xs`, `ys` relative to the first vertex, attributes), one row group per block, written
  by pyarrow without dictionaries. Two variants: PLAIN and DELTA_BINARY_PACKED for every
  integer column and list value.
- **References**: the raw extract of the same features with the release's columns
  (written by pyarrow with zstd at its default level), and the same arrays as flat
  uncompressed buffers aligned to 8 bytes.

**Grid.** Unit 0.1, 0.2, 0.25 m; block edge 512 m, 1 km, 2 km, the whole map; zstd level
3 and 19: 24 cells per layer and area, each with the six forms, 1 440 files in all.
Times are the best of five runs; memory is the peak of `tracemalloc` and of a proxy
Arrow pool during one run; the Python share is from `cProfile`.

**Exactness.** Every one of the 1 440 files read back exactly the arrays it was written
from. Every B file opened in DuckDB with the same row count and every coordinate equal.

## 2. Sizes

Both layers together, in KiB, best variant of each candidate, at level 19:

| Area | Unit | Block | A best | B best | A / B | Raw extract | Flat arrays |
|---|---|---|---:|---:|---:|---:|---:|
| Tokyo | 0.1 m | 512 m | 3 526 | 5 270 | 0.67 | 40 488 | 16 760 |
| Tokyo | 0.1 m | 2 km | 3 417 | 4 405 | 0.78 | | |
| Tokyo | 0.1 m | whole map | 3 348 | 4 318 | 0.78 | | |
| Tokyo | 0.25 m | 2 km | 2 791 | 3 870 | 0.72 | | |
| Osaka | 0.1 m | 512 m | 4 048 | 5 914 | 0.68 | 42 634 | 19 475 |
| Osaka | 0.1 m | 2 km | 3 908 | 5 019 | 0.78 | | |
| Osaka | 0.1 m | whole map | 3 834 | 4 925 | 0.78 | | |
| Osaka | 0.25 m | 2 km | 3 206 | 4 356 | 0.74 | | |
| Bangkok | 0.1 m | 2 km | 2 558 | 3 207 | 0.80 | 29 540 | 12 832 |
| Boston | 0.1 m | 2 km | 1 687 | 2 194 | 0.77 | 24 317 | 7 592 |
| Kamikōchi | 0.1 m | 2 km | 25 | 59 | 0.42 | 258 | 70 |

The A / B ratio over the whole grid, best A against best B in the same cell:

| Area | Smallest ratio (cell) | Largest ratio |
|---|---|---|
| Bangkok | 0.60 (0.25 m, 512 m, level 3) | 0.80 |
| Tokyo | 0.61 (0.25 m, 512 m, level 3) | 0.78 |
| Osaka | 0.60 (0.25 m, 512 m, level 3) | 0.78 |
| Boston | 0.57 (0.25 m, 512 m, level 19) | 0.79 |
| Kamikōchi | 0.24 (0.25 m, 512 m, level 19) | 0.69 |

What decides the size, at 0.1 m:

- **The variant of A.** Zigzag varints chained from feature to feature are the smallest
  A in every cell of the dense areas; restarting at each feature costs 9 to 18 %; fixed
  numbers left to zstd cost 6 to 9 % more at level 19 and 9 to 25 % more at level 3.
- **The encoding of B depends on the level.** At level 3 DELTA_BINARY_PACKED is the
  smaller (Tokyo 2 km: 4 744 against 5 502 KiB); at level 19 PLAIN is (4 405 against
  4 634 KiB), at nine times the write time.
- **Blocks.** Small blocks cost B more than A: from 2 km down to 512 m B grows by 20 %
  (Tokyo), A by 3 %. Each Parquet row group carries its own page and column-chunk
  overhead. From 2 km to the whole map B shrinks by 2 %.
- **The unit.** From 0.1 to 0.25 m B shrinks by 12 % and A by 18 % (Tokyo, 2 km).
- **Against the references.** At 0.1 m, 2 km, level 19, B is 11 % of the raw extract of
  the same features in Tokyo and 26 % of the flat arrays.
- **Bytes per feature and vertex**, B at 0.1 m, 2 km, level 19, PLAIN: buildings 13.8 to
  19.5 bytes per building and 3.0 to 3.4 per vertex in the four cities; roads and rail
  12.1 to 14.9 bytes per segment and 4.5 to 4.7 per vertex.

Kamikōchi is tiny (62 buildings, 381 segments): there the fixed cost of Parquet's footer
and row groups dominates, and A is less than half of B.

## 3. Times and memory

At 0.1 m, 2 km, level 19; A in its smallest variant (varint, chained), B in PLAIN:

| Area, layer | A write | A read | B write | B read | Flat read |
|---|---:|---:|---:|---:|---:|
| Tokyo, buildings | 0.377 s | 0.074 s | 2.424 s | 0.031 s | 0.004 s |
| Tokyo, roads and rail | 0.086 s | 0.017 s | 0.573 s | 0.008 s | 0.001 s |
| Osaka, buildings | 0.445 s | 0.094 s | 3.098 s | 0.038 s | 0.004 s |
| Osaka, roads and rail | 0.073 s | 0.016 s | 0.503 s | 0.008 s | 0.001 s |
| Bangkok, buildings | 0.301 s | 0.055 s | 2.029 s | 0.026 s | 0.003 s |
| Boston, buildings | 0.137 s | 0.031 s | 0.899 s | 0.012 s | 0.001 s |

- **Reading.** B reads two to three times faster than A: pyarrow decodes in C++, while A's
  varints are decoded by NumPy operations called from Python. The slowest read of any B
  file in the whole grid took 0.060 s (Osaka); of any A file 0.285 s.
- **Writing.** B with PLAIN at level 19 is the slowest writer, 2 to 3 s for the dense
  buildings layers; with DELTA_BINARY_PACKED at level 19 it takes 0.28 s (Tokyo
  buildings). Writing happens once per bake.
- **Memory** (peak of `tracemalloc` while reading Tokyo's buildings): A 57 MB, B 55 MB
  plus 22 MB in Arrow's pool. The flat arrays themselves are 13.6 MB.
- **Share of time in Python itself** (cProfile): A writes 15 to 20 % and reads 59 to 72 %
  in Python-level functions; B shows 99 % for writing and 56 to 83 % for reading. These
  are upper bounds and for B misleading: cProfile charges NumPy operators and pyarrow's
  compiled calls to the Python function that makes them. A compiled rewrite could win
  back at most the reading time of A, which is already under 0.1 s per layer.
- **Spread.** Over the five runs of each timing the slowest run took a median 1.2 to 1.3
  times the best for reading in the four cities and 1.03 to 1.05 times for writing; on
  Kamikōchi's tiny files, read in a few milliseconds, the median was 3.1 and the largest
  49.

## 4. The rule, applied

The rule, fixed before the measurement: **Parquet with our schema, unless the container
of our own is at most half the size of the Parquet file on both Tokyo and Osaka, or the
Parquet file fails to open in DuckDB, or it takes more than one second to read back on
any area.**

| Condition | Measured | Holds? |
|---|---|---|
| A at most half of B on Tokyo | Smallest A / B anywhere in Tokyo's grid: 0.61 | No |
| A at most half of B on Osaka | Smallest A / B anywhere in Osaka's grid: 0.60 | No |
| B fails to open in DuckDB | All 480 B files opened, same rows and coordinates | No |
| B takes more than 1 s to read back | Slowest B read 0.060 s | No |

**Result: B, Parquet with our schema.** The planner expected the two within a third of
each other; measured, A is 20 to 40 % smaller than B in the dense areas.

## 5. Recommendation

**Parquet with our schema**, by the rule, with these defaults for the spec:

- **Unit 0.1 m.** The coarser units save 12 % (0.25 m) but round building corners by up
  to 12.5 cm against a simplification tolerance of 30 cm, and make neighbouring walls
  meet less exactly. The unit stays a value in the file.
- **Block edge 2 km.** Within 2 % of the whole map, while keeping blocks for a later
  partial read and a checksum per block; 512 m would cost 20 %.
- **zstd level 19, PLAIN encoding, no dictionary.** The smallest B in the dense areas;
  the bake pays about 3 s more per area to write it; reading is unaffected. Level 19 is
  the highest the browser's zstd reader is meant for.

Why B is the right choice beyond the rule: DuckDB and any Parquet library read it
without code of ours; the reader is a thin layer; it reads fastest of the two.
What B costs: files 25 to 40 % larger than the best container of our own in the cities,
and a reader library of megabytes where a game engine would need one.

**The owner chooses.** Change 04 writes the spec for the chosen form with these
defaults.

## 6. What surprised

- A's best variant is the simplest: varints chained across features. Restarting the
  steps at each feature, which would let a reader decode one feature alone, costs 9 to
  18 %.
- Parquet's PLAIN encoding beats its delta encoding once zstd works hard (level 19): zstd
  finds the regularities in plain little-endian numbers better than in bit-packed deltas.
- Parquet's per-row-group overhead punishes small blocks far more than the container of
  our own.
- Reading is not where Python costs time: every read of every layer took less than a
  tenth of a second.

## 7. Not measured

- Water and green layers, and roads with their spans (later changes).
- Building attributes beyond one height; the final schema adds a few small columns.
- Any reader other than the prototypes and DuckDB; the browser reader comes with
  change 04.
- Linux, and any machine other than this one.
- Memory as the process's resident size: the figures are the peaks of the two allocators.
