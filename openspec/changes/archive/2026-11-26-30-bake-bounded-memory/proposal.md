# Proposal: 30 bake in bounded memory

## Why

The tile bake works chunk by chunk: a chunk's raw rows, geometry and road network are
released after the chunk, and its tiles are written at once. What the report and the index
need is not released. Until the end of the bake `SetBake` keeps, per layer:

- the outcome of every raw row read by any chunk (its 64-bit key, its outcome code and its
  label codes), so that a row read by two chunks is counted once;
- the keys of every whole feature written so far, so that a feature's figures come from
  the first chunk that writes it;
- every per-feature value behind a median or a percentile (vertices per building before
  and after simplification, vertices per segment, placement errors, grades), and the list
  of ramps steeper than their class allows;
- the index entry of every tile written, as Python objects.

All of it grows with the area. Measured on 2026-11-26 from the log of the 100 × 100 km
Bangkok point set (10 000 tiles in 169 chunks, baked on the owner's machine with the code
of change 26): the memory Python's tracer counted between chunks rose from 7 MiB to
235 MiB while 7.5 million raw rows were read, about 32 bytes per row. The index of that set
is 8.9 MB of JSON. Inside a chunk, the reader of a fetched file reads every row group whose
statistics overlap the chunk's box into one table before it filters the rows: Tokyo's
first chunk read 229 376 building rows from row groups to keep 41 613 (measured
2026-11-26).

Problems this change solves:

- The bake's memory grows with the area, though every tile is finished when its chunk is.
- The reader holds the whole of every overlapping row group at once.

## What Changes

- A raw row's outcome and a whole feature's key are kept only while a chunk later in the
  baking order can still read that row; once the last such chunk is baked, they are added
  to the layer's totals and released. Which chunks can read a row is known from its
  bounding box and the read boxes of the chunks, by the same overlap test the reader uses.
- The per-feature values behind medians and percentiles and the listed items (steep ramps)
  are appended to files in the bake's partial folder as each chunk gives them, and read
  back one figure at a time when the report is finished. Every median, mean, percentile
  and list is computed from the same values in the same order as today.
- Each tile's index entry is appended to a file in the partial folder when the tile is
  written; the index is written from that file at the end in one pass, with the same bytes
  as today.
- The reader filters each row group as it reads it and keeps only the rows that overlap
  the box, then puts them together and sorts them by id as today.
- The report gives after each chunk the number of raw rows and whole features still kept
  waiting for a later chunk.
- Every file the bake writes keeps its bytes, the report included once its run figures
  are left out.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: a new requirement on what is kept between chunks, with the rows kept
  waiting in the report.

## Impact

- Code: `src/citybake_cli/tile_bake.py` (the accumulators, the index, the report),
  `src/citybake_cli/raw_read.py` (the reader and each row's last reading chunk),
  `src/citybake/figures.py` (values and items on disk), `src/citybake/pipeline.py` and the
  raw layer type (carrying each row's last reading chunk), `src/citybake_cli/tile_set.py`
  (the index written from entries one at a time).
- Tests: `tests/test_tile_bake.py`, `tests/test_tile_bake_grid.py`, the figures tests.
- Docs: `docs/ARCHITECTURE.md`, `AGENTS.md` if a command's description changes.
- Builds on change 29 (the process's memory in the report), which must be merged first.

## Out of scope

- The peak of one chunk beyond the reader: the geometry and network of a chunk stay in
  memory while it bakes; that peak depends on the densest chunk, not on the area.
- A strip's index in grid mode when another area is added to it: the strip's existing
  index is still read whole and merged as today.
- The join (change 31); the terrain bake.
- Medians or percentiles computed in another way (histograms, sketches): they would change
  the report's figures.
