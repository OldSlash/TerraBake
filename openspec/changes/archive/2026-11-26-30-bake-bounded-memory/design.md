# Design: 30 bake in bounded memory

## Context

Read at `161615b` in `src/citybake_cli/tile_bake.py`, `src/citybake/pipeline.py`,
`src/citybake/figures.py` and `src/citybake_cli/raw_read.py`:

- `bake_chunk` returns per layer a `ChunkLayer`: per raw row its key (`keys_of` of the
  Overture id, in the raw layer's row order), its outcome code, labels and tallies; per
  whole feature its key (`keys[source_index]`) and whether a tile of the chunk holds it;
  and `summarise(owned)`, the figures of any subset of the features.
- `LayerTotals.add` passes the rows to `Outcomes`, which gathers them and every 2²⁰ rows
  compacts them to one entry per key: the smallest code, an earlier entry winning a tie
  (`lexsort` is stable and the kept entries come first). For deduplicated layers it marks
  as owned the written features whose key `KeySet` has not seen, adds their keys to the
  set and combines `summarise(owned)` into the figure tree. Both structures live until the
  report is finished.
- A figure tree's `Values` leaves are concatenated over chunks (`combine`) and summarised
  by `finish`; `Items` lists are concatenated and sorted by `finish`.
- `write_tile` keeps a `TileRecord` per tile; `_city_part` sorts the entries by (j, i) and
  `write_index` writes the index with `json_text` (sorted keys, indent 1,
  `ensure_ascii=False`).
- `read_region` reads all overlapping row groups with `read_row_groups`, then filters by
  the box and sorts by id.
- Chunks are baked in rows from south to north, each row from west to east
  (`chunks_of`), and the read box of every chunk is known before the first one is read
  (`region_box` of the chunk's tiles, widened by the margin for segments).

## Goals / Non-Goals

**Goals:**

- What stays in memory between chunks depends on the rows near chunks not yet baked, not
  on everything read so far.
- Every output byte stays as it is, the report's figures included.

**Non-Goals:**

- Lowering the peak of baking one chunk (its geometry and network), beyond the reader.
- The grid strip index merge (proposal, Out of scope).

## Decisions

### 1. Each raw row's last reading chunk

Before the first chunk, the bake lists every chunk's read box per raw type: the tiles' box
for every type, the box widened by the margin for the segment type. `read_region` takes
that list and the number of the chunk it reads for, and, before it drops `bbox`, gives
every kept row the number of the last chunk in baking order whose box overlaps the row's
bounding box, by the same four comparisons it filters with. The raw layer carries that
array beside its columns (through `joined_raw`), and `ChunkLayer` gets it as
`last_reader` per raw row; whole features take the value of their source row.

Because the test is the reader's own, a row that a later chunk will read is exactly a row
whose last reader is later than the current chunk: no row is released early, none is kept
for a chunk that will not read it.

Cost: per chunk, one pass over the later chunks' boxes for the rows read (at most 168
boxes for 169 chunks, four NumPy comparisons each). Its time is measured in the tasks.

Alternative: release everything of a chunk at once and count a row in the chunk that holds
the centre of its box. Rejected: a segment can be written by a chunk that does not hold
its box's centre, and its outcome is "written" when any chunk writes it, so the counts
would change.

### 2. Outcomes and owned features released when final

`Outcomes` keeps two parts: the totals (counts per outcome code, per label value, per
tally) and the waiting entries (key, code, labels, tallies, last reader), sorted by key.
On each chunk, the chunk's rows are merged with the waiting entries of equal key by the
rule of today (the smallest code; the earlier entry on a tie); then every entry whose last
reader is the current chunk or earlier goes into the totals and leaves the waiting part.
The set's figures (`read`, `written`, `dropped`, label counts, tallies) are sums of the
totals, so they equal today's counts over the compacted entries.

`KeySet` keeps a key only until its feature's last reader is baked: a written feature's
key is added with its last reader, and keys whose last reader is the current chunk or
earlier are dropped after the chunk. A later chunk that writes the same feature finds the
key and does not own it, as today.

The report gives after each chunk `waiting_rows` (all layers) and `waiting_features`.

### 3. Values and items on disk, finished one at a time

A `Values` leaf is not concatenated in memory: `combine` appends its float64 array to a
file in the partial folder named by the leaf's path in the tree (`figures/<layer>/<path>.f64`,
raw little-endian doubles, chunk after chunk), and the tree keeps a handle naming the
file, the count and `how`/`bound`. `Items` are appended as JSON lines the same way. At the
end, `finish` reads one leaf's file, computes the summary with the same NumPy calls as
today on the array in the same order, and drops it before reading the next. The values
are written and read as raw doubles, so every bit comes back.

The peak at the end is the largest single leaf: eight bytes per feature of the layer with
the most features (estimate for the 100 × 100 km Bangkok set: a few million buildings,
some tens of MB), against all leaves of all layers held together from the first chunk to
the end today.

Alternative: fixed-step histograms or quantile sketches in memory. Rejected: they change
the medians and percentiles the report gives.

### 4. Index entries on disk

`write_tile` appends the tile's entry to `index-entries.jsonl` in the partial folder, one
`json.dumps(entry, sort_keys=True, ensure_ascii=False)` per line, and keeps in memory only
(j, i), the byte offset of its line and its overhang. At the end the index writer emits
the same text as `json_text` of today's index: the keys of every level in sorted order,
every value but the tile list through `json.dumps(indent=1, sort_keys=True,
ensure_ascii=False)` at its depth, and the tile list entry by entry in (j, i) order, each
read from its offset, parsed and dumped at its depth (one level of indent more per level,
as the encoder does). A test compares the writer's bytes with `json_text` on synthetic
indexes with nested values and non-ASCII names.

Point mode writes the index this way. Grid mode adds the new entries to a strip's existing
index as today (it reads that index whole); only the entries of the area being baked are
taken from the file.

### 5. The reader filters row group by row group

`read_region` reads the overlapping row groups one at a time (`read_row_group`), filters
each by the box, keeps the filtered table and releases the group, then concatenates the
kept tables and sorts them by id. The rows and their order are the same as filtering the
concatenation, so the raw layer is the same. The Arrow peak becomes the kept rows plus one
row group (at most 16 384 rows) instead of every overlapping group.

Read to decide: `read_region` and the fetch's row groups of at most 16 384 rows ordered by
the Morton code of their box centre ("Raw rows ordered by place"); the count of Tokyo's
first chunk (229 376 rows read, 41 613 kept).

## Risks / Trade-offs

- [The last-reader test costs time per chunk.] → Vectorised over rows; measured in the
  tasks and kept only if it costs less than a few per cent of the chunk.
- [Long features keep a row waiting for many chunks.] → They are few; the waiting counts
  in the report show it.
- [Files in the partial folder add disk writes.] → A few bytes per row and per feature;
  the folder is removed with the partial folder, on success and on failure as today.
- [The streaming index writer could differ from `json_text` in a corner case.] → The
  writer test, and the index's SHA-256 against the reference in every test area.
