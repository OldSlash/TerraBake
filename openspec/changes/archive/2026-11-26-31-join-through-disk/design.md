# Design: 31 join through disk

## Context

Read at `161615b`:

- `build_joined` (`src/citybake_cli/join.py`) checks the set, reads every tile with
  `read_city` and its side files, then `join_set` joins layer by layer over all tiles
  (`join_layer`), puts each layer into blocks (`in_blocks`), credits the features, and
  `city_bytes` encodes the whole file in a `BytesIO`.
- Tiles are taken in the index's order by (j, i) (`_by_tile`); a layer's input rows are
  numbered over the tiles in that order, then by row.
- `join_layer` copies buildings, trees and road points; joins line pieces per key
  (`_Lines.join`: the uncut rows first in row order, then the runs of each key in key
  order); merges polygons through a union-find over the pieces' stretches on shared tile
  borders (`_join_polygons`: groups by their smallest row, a group of one piece copied, a
  group whose union fails copied as its pieces, the copied rows sorted, then the merged
  polygons in group order).
- `in_blocks` gives every feature its block from its bounding box (`assign_blocks`, the
  whole-map block for one wider or taller than a block) and sorts by `lexsort` over (the
  whole-map flag, the block's Morton code, the Morton code inside the block, the first
  input row); `lexsort` is stable, so features equal in all four keep the join's order.
- `city_bytes` writes one row group per run of (layer, block), records each group's range
  and CRC-32 from the sink's position, puts the header with the group list in the file's
  key-value metadata and checks the ranges against the written metadata.
- `join_terrain` (`src/citybake_cli/terrain_join.py`) fills three arrays of the whole grid
  from the tiles in (j, i) order, checks every point two tiles share, and `terrain_bytes`
  writes the blocks in number order (rows of blocks from south to north, each from west
  to east), counting points per source for the header.

## Goals / Non-Goals

**Goals:**

- Memory set by one tile, the groups not yet complete and one block, not by the set.
- Every output byte as today.

**Non-Goals:**

- New join rules, a new order, a new file layout.

## Decisions

### 1. Pass 1: what decides the groups

For each tile in (j, i) order: read the file's bytes once, check its SHA-256 and header as
`read_tiles` does today, then decode only what pass 1 needs, through a reader option that
reads chosen layers and columns (the format holds each layer in its own row groups):

- line layers: `line_key` and its nulls; the global row of each keyed piece;
- polygon layers: the geometry, to take `border_edges` with the tile's (i, j), then drop it;
- every layer: its row count, so that global row numbers are known; the column set, so
  that the joined file's schema is known before it is opened.

Lines: the keyed pieces as two arrays (key, global row), sorted by key; per key the last
tile holding one of its pieces. Polygons: the union-find of today run over the border
stretches of all tiles (the same `by_line` sweep, in the same sorted order), giving every
piece its group's root (its smallest row) and every group its last tile. Memory: about 16
bytes per keyed line piece and per polygon piece on a border, plus the stretches on
borders.

### 2. Pass 2: groups joined when complete

The tiles are read again in the same order, whole, with their side files of sources and,
with `--ids`, their id files. Per layer:

- a feature that is not joined (buildings, trees, road points, an uncut line, a polygon
  piece alone in its group) is final at once;
- a piece of a group waits in memory, with its global row, sources and id, until the
  group's last tile has been read; then the group is joined by today's code: the line
  pieces of one key through `_Lines` on just those pieces, a polygon group through
  `_merge_group` (and kept as its pieces when that fails, as today).

A final feature gets its block (`assign_blocks` on its geometry alone, the same rule), its
Morton code inside the block, its first input row and its join position, the key that
reproduces today's stable order: (0, row) for a copied feature, (1, key, run) for a joined
line, (1, root, polygon) for a merged polygon. Sorting by (whole-map flag, block code,
local code, first row, join position) gives exactly today's `lexsort` result, since today
the copied features precede the joined ones and each class is in that order.

Final features go to a spill file per layer in the join's partial folder
(`data/baked/<area>.join-partial/`, removed on success and on failure), as Arrow IPC record
batches, one batch per tile and block, with the block's batch offsets kept in memory (a
few per tile). The figures of today (pieces joined, groups merged, kept unmerged, copied,
written) and the credits are summed as groups complete; they are counts, so the order of
summing does not matter. The report gives the most pieces waiting at once.

Alternative: one pass that joins a group as soon as no piece can still come. Rejected: a
line's parts may lie in tiles that do not touch (a part outside the set between two parts
inside it), so only a full list of a key's pieces says when it is complete.

### 3. Pass 3: blocks written in the file's order

The joined file's schema and layer list come from pass 1. A writer `CityWriter` in
`src/citymap/writer.py` opens a `ParquetWriter` on a file with today's options, takes one
(layer, block) slice at a time (`_check` on it, one row group, range and CRC-32 from the
sink position as today, the CRC computed on the bytes as they pass through a small sink
wrapper), and on `close(header)` adds the header with the group list and checks the ranges
as `_verify_ranges` does. `city_bytes` becomes `CityWriter` over a `BytesIO` with all
layers, so both forms share one code path and give the same bytes (a test compares them on
the golden files).

Per layer in code order, per block in the format's block order (the whole-map block last),
the block's batches are read, sorted by the keys of decision 2, written, and released;
with `--ids` the ids go to the id file in the same order. The header (attribution from the
credits, the extent, the blocks) is written at the end, so nothing in it waits for data
that comes later.

### 4. The terrain join by rows of blocks

Pass 1 reads every terrain tile in (j, i) order, checks its SHA-256 and its system, takes
its source list (the names in order of first appearance, as today) and checks every point
it shares with a tile already read, keeping only the north edge row of each tile of the
current tile row and the east edge column of the previous tile. Pass 2 builds the joined
grid one row of blocks at a time: the band of points of that row, filled from the tiles
that touch it (a tile whose north edge lies in the band gives that row only), then each
block of the band is encoded and written in number order; the source counts, the highest
and lowest height and the points in no tile are summed band by band. `terrain_bytes`
becomes a writer like `CityWriter` with the same checks per block, and the old form
writes through it.

Memory: one band of the grid, about (points per block row) × (points across) × 17 bytes
(estimate for a 100 km wide set, blocks of 2 km at 5 m: 400 × 20 001 points, about
140 MB), against the whole grid today.

### 5. Reading twice

Both joins read every tile twice. Alternative: keep pass 1's whole decode for pass 2.
Rejected: that is the memory this change removes. The time of both passes is measured in
the tasks against today's join.

## Risks / Trade-offs

- [Order differences in a corner case: two features equal in every sort key but the join
  position.] → The join position reproduces today's order by construction; the byte
  comparison of every test area and the synthetic tests (a multi-part piece whose parts end
  in two merged polygons) check it.
- [A long feature holds its pieces until its last tile.] → Reported as the most pieces
  waiting; a feature is held whole today too.
- [More disk writes and reads.] → The spill is about the size of the joined file
  uncompressed, in the join's partial folder; timed in the tasks.
- [Two writers' code paths.] → One path: the byte form is the file form over a buffer.
