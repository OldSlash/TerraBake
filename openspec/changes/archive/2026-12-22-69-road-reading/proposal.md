# Proposal

## Why

Segments are the slowest layer of a bake, and much of that work is thrown away or done twice.
Measured on Tokyo with one worker (release build, point mode, 4 chunks, 13.41 s in all):

- the segments alone take 7.07 s, 5.34 s of it reading and transforming;
- a chunk decodes every column of 222 160 to 238 544 segment rows and uses 63 625 to 88 483 of
  them (29 to 41 %); of the buildings, chunk 0 uses 41 613 of 229 376 rows;
- the four chunks use about 315 000 segment rows between them, and the same area as one chunk
  152 435, because each chunk reads the network within 3 km of its tiles;
- the JSON text of a segment's flags is parsed up to four times, that of its levels and widths
  twice.

## What Changes

- A chunk tests a row's box before it decodes the row's other columns, for every raw type.
- The JSON columns of a segment are parsed once.
- Chunks baked at the same time read and parse the segments they share once, if that proves
  worth its memory by the measure the design sets; otherwise this part is left out.
- No byte of a tile, side file, `set.json` or notice changes, and no figure of a report but its
  run times and memory.

Out of scope: one height solution for several chunks (the design says why); the chunk size, the
margin and the reach of the height rules; the raw files' layout; the encoding of tiles; the
terrain.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None: what a bake writes and reports stays the same.

## Impact

- `native/raw.rs`, `native/network.rs`, and `native/pipeline.rs` if the shared reading is kept.
- `docs/bake.md` and `docs/bake-layers.md`, where they say how a chunk reads its rows.
- No new dependency: the filter is part of the `parquet` crate in use.
