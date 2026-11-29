# Design: 34 raw reading and chunk size

## Context

Read at `161615b`:

- The fetch's SQL (`src/citybake_cli/sql/fetch_*.sql`) orders rows by `place_key(bbox), id`
  and the writer puts at most 16 384 rows in a row group with box statistics.
  `read_region` selects row groups by those statistics, then filters rows and sorts them
  by id, so the raw layer a chunk gets does not depend on the row groups or their order.
- `[tiles] chunk = 8`; `chunks_of` splits each axis into the fewest runs of at most
  `chunk` tiles, so a 10 × 10 km area at 1 km tiles becomes 5 + 5 per axis.

## Goals / Non-Goals

**Goals:**

- Numbers for each item first; an item lands only past its gate.
- Every file byte-identical; no reader of a city or terrain file does anything new.

**Non-Goals:**

- Anything stored differently in a city or terrain file (proposal, Out of scope).

## Decisions

### 1. One bench, two items, each with its own data

`experiments/reading-bench/bench.py` with `--item 1|2`, writing only under
`data/reading-bench/`. The bench reuses the product's fetch writer and bake, so that the
product is untouched until a gate passes. Each item's numbers go into
`data/reading-bench/<item>/results.json` and, summarised, into the change's
`acceptance.md`.

### 2. Item 1: row groups and order

Local copies of the fetched files of Tokyo and the Bangkok area are rewritten with the
fetch's writer at 16 384, 8 192 and 4 096 rows per group, ordered by today's Morton key and
by a Hilbert key on the same grid (a function beside `place_key`). For each copy the bake
runs from a folder holding it (the bench points the bake at the copy) and gives the read
step's time and the rows decoded against the rows kept; the sets are compared with
`tools/compare_bakes.py` (identical by the gate, since rows are sorted by id after
reading). Smaller groups cost Parquet overhead per group: the copies' sizes are recorded
too.

If applied, the overture-fetch delta "Raw rows ordered by place" is written with the
winning order and size, the SQL and the writer follow, and existing fetches stay as they
are: the reader handles any row group size and any order.

### 3. Item 2: chunk size

The areas are baked with copies of `bake.toml` that differ only in `chunk` (8, 12, 16),
into the bench's folder, without the tracer; the sets are compared with the chunk-8 set,
and the time, the resident memory after each chunk and the process's peak are recorded.

A difference between chunk sizes breaks an existing requirement. Change 33's design notes
one possible cause: the distance along a line in the height graph is taken from a
chunk-wide running sum, so its last bits depend on the other lines of the chunk. Item 2
then records the first differing tile and feature and stops; the fix changes bytes and is
the owner's decision.

If applied, `bake.toml`'s `chunk` changes, and the deltas of `tile-bake` ("Size warning":
Tokyo's chunks, memory and time estimates) and `bake-report` ("Estimates against
measurements") are written with the new figures, computed by the warning's formula.

### 4. Vertex steps dropped

Storing a vertex as the step from the previous vertex instead of the offset from the
feature's first vertex might make files smaller, but every reader would then have to add
the steps up for every row. Dropped by the owner's rule of 2026-11-26 (proposal, Why):
the reader does no extra work; the bake may take longer instead.

## Risks / Trade-offs

- [Item 1's gain on the test areas may not carry to larger areas.] → The Bangkok area is
  part of the measurement for that reason.
- [Item 2 trades memory for time.] → The gate bounds the memory; the owner sees both.
