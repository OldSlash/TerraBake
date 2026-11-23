# Acceptance: 03 format measurement

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
Python 3.14.4), on the branch `change/03-format-measurement`, made from
`change/02-probe-overture-data`.

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | all files formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` (now also `experiments/`) | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 131 passed, none skipped (the real-data tests ran) |

Geometry tests: the projection against `geographiclib` on 1000 random pairs in each of
the five boxes (all within 0.1 %), the corner, the round trip, bit-identical repeats;
rounding of halves and negatives; clipping of buildings, area layers and lines; a
protected vertex on a straight run; cleaning; a simplified ring that collapses and one
that crosses itself after rounding (both fall back to the unsimplified form); a ring that
fails both ways (dropped, counted); a courtyard's winding and roles; a MultiPolygon as one
feature; `bake.toml` read and a negative tolerance refused.

## Exactness of every candidate (task 6.2)

- The full grid: 5 areas × 2 layers × 24 cells × 6 forms = 1 440 files. Every file read
  back exactly the arrays it was written from.
- All 480 Parquet files opened in DuckDB 2.0.1 with the same row count and every
  coordinate equal.
- On synthetic cities (five seeds): the four variants of A at levels 3 and 19 and both
  variants of B read back exactly; one changed byte in an A block fails its CRC-32; B's
  delta variant uses DELTA_BINARY_PACKED for list values; the flat reference starts each
  array on an 8-byte boundary.
- The input step accounts for every feature: kept plus dropped equals fetched, per layer.

## The rule's outcome (task 4.3, checked by hand on the Tokyo and Osaka rows)

- Tokyo: smallest A / B over the grid 0.607 (0.25 m, 512 m, level 3); at the proposed
  defaults (0.1 m, 2 km, level 19) 3 417 against 4 405 KiB, 0.78.
- Osaka: smallest 0.604; at the defaults 3 908 against 5 019 KiB, 0.78.
- Neither is at most 0.5; every B file opened in DuckDB; the slowest B read took 0.060 s.
- **Result: Parquet with our schema.** Proposed defaults: unit 0.1 m, block edge 2 km,
  zstd level 19, PLAIN encoding without dictionary.

## The decision asked of the owner

The owner chooses the format from `docs/reports/M1-format.md`. Applied without waiting,
by the owner's instruction to run all changes without questions: the rule's result,
Parquet, with the defaults above. Change 04 writes its spec.

## Not tested (task 6.3)

- Linux.
- Water and green layers; roads with their spans.
- Any reader other than the prototypes, pyarrow and DuckDB (the browser reader comes with
  change 04).
- The final schema's extra attribute columns.
- Timings on any other machine or with other load on this one; the grid ran with the
  machine otherwise idle.
