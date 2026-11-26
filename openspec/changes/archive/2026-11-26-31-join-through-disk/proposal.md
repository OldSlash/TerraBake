# Proposal: 31 join through disk

## Why

`citybake join` reads every tile of a set into memory, decoded, joins each layer over all
of them, builds the whole joined file in a byte buffer and only then writes it; its module
says so ("Everything is held in memory"). Measured on 2026-11-26 from the join reports of
change 26 (Python's tracer, which does not count NumPy, Shapely and Arrow memory outside
Python's allocator): Tokyo 344 MB for a joined file of 6.1 MB, Osaka 384 MB for 6.6 MB,
Bangkok 269 MB for 4.7 MB. The memory grows with the set: the 100 × 100 km Bangkok set
(333 MB of tiles) was never joined; at the same ratio it would need some 15 to 20 GB
(estimate).

The terrain join (change 28) is held in memory the same way: it builds the area's whole
grid of points as three arrays (64-bit heights, 64-bit source keys, a flag per point)
before it encodes. A 10 × 10 km area at a 5 m cell is 2 001 × 2 001 points, about 70 MB
in those arrays; 100 × 100 km would be 20 001 × 20 001 points, about 7 GB before encoding
(computed from the array sizes).

Problems this change solves:

- The join's memory grows with the area of the set, though its output is written in
  blocks that each depend on a few tiles only.
- The same holds for the terrain join.

## What Changes

- The city join runs in three passes:
  1. A light pass over the tiles in the set's order (by j, then i): each tile's SHA-256
     is checked as today, and only what decides which pieces belong together is kept: per
     line piece its key, per polygon piece its stretches on tile borders, per layer the
     row counts. From that the join knows every group of pieces and the last tile holding
     one of its pieces.
  2. A pass over the tiles in the same order: features that are not joined (buildings,
     trees, road points, uncut lines, polygons on no shared border) go straight to a
     temporary file; pieces of a group wait in memory until the group's last tile is
     read, then the group is joined by today's rules and its features go to the temporary
     file, each with its block and the keys that decide its place in the file.
  3. Per layer, per block in the file's order: the block's features are read back, put in
     the format's order, and written as the block's row group. The header goes in last, as
     the format keeps it in the file's footer.
- The city file writer gains a form that writes row group by row group into a file; the
  existing form that returns bytes stays and gives the same bytes.
- The terrain join holds one block of the joined grid at a time: a first pass reads the
  tiles' source lists, a second fills, checks and encodes each block from its tiles and
  writes it; the edge rows of the tiles already read are kept for the check against
  their neighbours.
- The join reports give the most pieces kept waiting and the process's memory as change 29
  defines it.
- Every joined file, notice, report (but for run figures) and id file keeps its bytes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-join`: a new requirement that the join holds one tile, the waiting pieces and one
  block at a time, with the waiting pieces in the report.
- `bake-terrain`: a new requirement that the terrain join holds one block of the grid at a
  time.

## Impact

- Code: `src/citybake_cli/join.py`, `src/citybake/tiles/join.py` (the join of one group
  and the order keys, reused from today's functions), `src/citymap/writer.py` (writing by
  row groups), `src/citybake_cli/terrain_join.py`, `src/citymap/terrain.py` (writing by
  blocks).
- Tests: `tests/test_join.py`, `tests/test_joined_format.py`, `tests/test_terrain_tiles.py`,
  the writer tests, `tests/test_seams.py` (which joins sets).
- Docs: `docs/ARCHITECTURE.md`; the docstring of `src/citybake_cli/join.py`.
- Builds on change 29 (memory figures); independent of change 30 but branched after it.

## Out of scope

- Any change to how pieces are joined, how polygons are merged or how features are
  ordered: the joined file stays byte-identical.
- A joined file of a whole grid strip or of several areas.
- The size of one feature: a group whose pieces are all held at once (a large lake, a long
  river) is held whole, as its join needs it whole.
- The viewer, which reads joined files as before.
