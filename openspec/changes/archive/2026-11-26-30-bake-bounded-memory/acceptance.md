# Acceptance: 30 bake in bounded memory

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/30-bake-bounded-memory` from `lean-bake` at
`26ce3b9` (the merge of change 29), the raw fetches of release `2026-11-18.0` already on the
machine (none was fetched again), the shipped `bake.toml` (point mode, 1 000 m tiles, chunks
of 8 × 8, 3 000 m margin). Every time is one run, measured, without `--trace-memory`.

## Branch and reference (tasks 1.1 to 1.3)

`change/30-bake-bounded-memory` was made from `lean-bake` after change 29's merge; `git log
-1` showed `26ce3b9` and `git status` listed only the OpenSpec changes 30 to 34.

The reference was baked at that tip before any code change: `citybake bake --all`, then
Kobe's and `bangkok-100km`'s bakes (`--areas-dir data/areas-extra`); `data/baked/` was copied
to `data/baked-before/30-bake-bounded-memory/`, and `tools/compare_bakes.py` found the copy
equal (every set, `bangkok-100km` with its 10 000 tiles included, and the joined files and
other folders the bakes do not write).

| Command | Seconds |
|---|---|
| `citybake bake --all` | 130.8 |
| `citybake bake --areas-dir data/areas-extra kobe` | 11.8 |
| `citybake bake --areas-dir data/areas-extra bangkok-100km` | 467.3 |

Per area from the reports (`bake --all` runs the five areas in one process, so the process's
peak of a later area includes the earlier ones; Kobe and Bangkok 100 km ran alone):

| Area | Tiles | Chunks | Bake s | Peak WS GB | Peak private GB | Resident after the chunks GB |
|---|---|---|---|---|---|---|
| Bangkok | 100 | 4 | 25.1 | 0.84 | 1.74 | 0.30 rising to 0.48 |
| Boston | 100 | 4 | 25.0 | 1.17 | 2.05 | 0.50 to 0.61 |
| Kamikōchi | 100 | 4 | 1.5 | 1.17 | 2.05 | 0.50 to 0.58, last 0.50 |
| Osaka | 100 | 4 | 37.3 | 1.35 | 2.26 | 0.57 to 0.77, last 0.69 |
| Tokyo | 100 | 4 | 40.2 | 1.52 | 2.47 | 0.65 to 0.78, last 0.74 |
| Kobe | 100 | 4 | 11.1 | 0.66 | 1.61 | 0.28 rising to 0.42 |
| Bangkok 100 km | 10 000 | 169 | 462.4 | 1.68 | 2.60 | 0.24 after the first, 1.19 at most, 1.14 after the last |

Bangkok 100 km, resident memory after every twelfth chunk (1, 13, ..., 169), GB: 0.24,
0.48, 0.86, 0.55, 0.63, 0.81, 0.74, 0.84, 0.88, 0.93, 1.16, 1.10, 1.08, 1.05, 1.14.

The delta was read against `openspec/specs/tile-bake` and `bake-report` as change 29 left
them: it adds one requirement to `tile-bake` ("Bookkeeping between chunks") and modifies
none, so nothing of change 29's "Run figures" is touched; the rows and features kept waiting
are given in each chunk's `memory` object beside change 29's figures of the process, so that
`tools/compare_bakes.py` leaves them out with the other run figures (the reports before this
change have no such keys). `openspec validate 30-bake-bounded-memory --strict
--no-interactive` passes.

## The reader (tasks 2.1, 2.2)

`read_region` reads the overlapping row groups one at a time (`read_row_group`), filters
each by the box as it is read and concatenates the kept rows before sorting them by id.
`test_reader_row_group_by_row_group` (`tests/test_bake_memory.py`) writes 400 rows in row
groups of 37 and compares, column by column, the table with the one read the old way (every
overlapping group at once, kept in the test module) for three boxes, one of them outside
every row.

Given the read boxes of every chunk in baking order (the tiles' box, and for segments the
box widened by the margin, both computed before the first chunk by `read_boxes`) and the
chunk's number, the read adds a column `last_reader`: the last chunk whose box the row's box
overlaps, by the reader's own four comparisons. `read_chunk` takes it off the table and the
raw layer carries it (`RawLayer.last_reader`, through `raw_from_table` and `joined_raw`) to
`ChunkLayer.last_reader` and, per whole feature, `ChunkLayer.feature_last_reader`.
`test_last_reading_chunk` checks a row inside one chunk, one across a chunk border, one in a
later chunk's margin only (with the widened boxes and without), one touching a border, one
spanning three rows of chunks and one in the last chunk, and that every chunk that reads a
row gives the same value.

## What waits between chunks (tasks 3.1 to 3.3)

`Outcomes` keeps the totals (per outcome code, per label, per tally) and the entries still
waiting (key, code, label and tally codes, last reading chunk); each chunk's rows are merged
with the waiting entries of the same key by the rule of the report (the smallest code, the
earlier entry on a tie, the latest last reader), and every entry whose last reader is the
current chunk or earlier is counted and released. `KeySet` keeps each owned feature's key
with its last reader and releases it in the same way. Every chunk entry's `memory` gives
`waiting_rows` and `waiting_features`.

`test_accounting_as_before` bakes a synthetic Tokyo set with chunks of 2 and of 8 tiles and
feeds every chunk layer also to the accumulators of before this change (kept in the test
module); the set's `layers` and `figures` equal theirs, both counts are 0 after the last
chunk and rows did wait before it. `test_chunk_size_does_not_change_the_report` and
`test_nothing_waits_at_the_end` (`tests/test_tile_bake.py`, the scenario of the delta) pass.

The `Values` and `Items` of each layer's figure trees go to files in the partial folder
(`figures/`, one file per leaf: little-endian doubles or JSON lines) as each chunk gives
them, and `finish` reads one leaf at a time. One departure from the design's file list: the
file handling lives in `src/citybake_cli/figure_store.py`, and `src/citybake/figures.py`
only gains an abstract `Stored` leaf that `combine` joins and `finish` loads, because the
`citybake` library reads and writes no files. `test_stored_values_finish_as_in_memory`
compares, on four fixed seeds, the finished trees of values and items held in memory and on
disk (integers, doubles, booleans, grades with their bound, items with equal ids), and
`test_figure_files_removed_with_the_partial_folder` finds `figures/` and
`index-entries.jsonl` in the partial folder during a bake, and the partial folder gone and the
set unchanged after a bake that fails in its third chunk.

Each tile's index entry is appended to `index-entries.jsonl`; a point set's index is written
from it one entry at a time (`streamed_index_text`, `write_index_streamed` in
`src/citybake_cli/tile_set.py`); grid mode reads the area's entries from the file into the
strip's index as before. `test_streamed_index_equals_json_text` compares the streamed text
with `json_text` on four synthetic indexes (nested settings, non-ASCII names and credits,
empty lists and objects, nulls, booleans, a terrain part beside, no tiles at all) and
`test_index_of_a_set_written_from_its_entries` checks a baked set's index; the grid tests
(`tests/test_tile_bake_grid.py`) pass.

## Verification (tasks 5.1 to 5.3)

The final code baked every test area, Kobe and `bangkok-100km` as in task 1.2 (Bangkok
100 km through a small wrapper that timed `last_readers`, the same command otherwise).
`tools/compare_bakes.py data/baked-before/30-bake-bounded-memory data/baked` printed
"equal": every tile, side file, index and notice of every set, the reports without their
run figures, and the folders the bakes do not write.

| Command | Reference s | After s |
|---|---|---|
| `citybake bake --all` | 130.8 | 130.7 |
| `citybake bake --areas-dir data/areas-extra kobe` | 11.8 | 11.7 |
| `citybake bake --areas-dir data/areas-extra bangkok-100km` | 467.3 | 440.9 |

Per area after the change (reports; `bake --all` in one process as before, so later areas
include earlier peaks), with the most rows and features kept waiting after any chunk:

| Area | Bake s | Peak WS GB | Peak private GB | Resident after the chunks GB | Arrow peak GB | Most rows / features waiting |
|---|---|---|---|---|---|---|
| Bangkok | 25.6 | 0.71 | 1.79 | 0.31 to 0.44 | 0.083 | 41 261 / 19 252 |
| Boston | 25.1 | 1.04 | 2.14 | 0.48 to 0.65, last 0.56 | 0.130 | 56 566 / 25 570 |
| Kamikōchi | 1.4 | 1.04 | 2.14 | 0.50 to 0.56, last 0.50 | 0.034 | 560 / 252 |
| Osaka | 36.8 | 1.20 | 2.26 | 0.60 to 0.75 | 0.148 | 66 775 / 28 248 |
| Tokyo | 39.6 | 1.29 | 2.29 | 0.61 to 0.71, last 0.61 | 0.177 | 72 569 / 27 875 |
| Kobe | 10.9 | 0.57 | 1.62 | 0.26 to 0.35 | 0.071 | 25 212 / 9 612 |
| Bangkok 100 km | 436.1 | 1.17 | 2.09 | 0.23 after the first, 0.82 at most, 0.74 after the last | 0.139 | 141 037 / 67 434 |

Bangkok 100 km against the reference (task 1.2): peak working set 1.68 to 1.17 GB, peak
private bytes 2.60 to 2.09 GB, resident memory after the last chunk 1.14 to 0.74 GB (at most
1.19 to 0.82 GB), Arrow's peak 0.328 to 0.139 GB (the reader holds one row group at a
time), bake 462.4 to 436.1 s. Resident memory after every twelfth chunk (1, 13, ..., 169),
GB: 0.23, 0.41, 0.53, 0.43, 0.53, 0.52, 0.62, 0.66, 0.78, 0.75, 0.79, 0.75, 0.81, 0.72, 0.74;
rows waiting after the same chunks: 35, 5 616, 6 307, 20 033, 72 955, 104 765, 127 434,
133 838, 121 742, 102 089, 81 120, 50 478, 36 674, 26 192, 0; features waiting: 1, 1 688,
1 778, 4 236, 29 032, 52 252, 62 589, 65 576, 58 078, 52 156, 42 098, 27 136, 20 638,
13 560, 0. The waiting rows are those of the rows of chunks next to the one being baked
(the segment margin of 3 km reaches the next row of chunks), so they rise in the dense
middle of the area and fall to 0 at the end. The resident memory still rises from the first
chunks to the middle by about 0.5 GB: the bookkeeping that grew with the area is gone, but
what the process keeps beside it (the allocator's free memory, the tiles' records and
sizes, the waiting rows of the densest part) is not measured apart; this change does not
lower it further.

The last-reader test: 1 183 calls in Bangkok 100 km's bake took 0.236 s of 436.1 s
(0.05 %), measured with `time.perf_counter` around `last_readers`; the design keeps it when
it costs less than a few per cent of the chunk. The `read` step, which now reads group by
group, took 34.2 s against 32.3 s in Bangkok 100 km and 1.64 s against 1.48 s in Tokyo.

### The five checks (task 5.2)

Run after the final bakes, with `data/baked/` as they left it (the conformance and seam
checks read every set there, `bangkok-100km` and the owner's `yerevan` set included):

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 416 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 747 passed, none skipped, 890.6 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

### Not tested (task 5.3)

- Linux: the memory figures and the byte check across systems stay postponed.
- Grid mode on a real area: `data/baked/grid/` was not baked again; grid mode ran in the
  synthetic tests only (`tests/test_tile_bake_grid.py`, the strip index from the entry file).
- A strip shared by several areas, whose existing index is still read whole.
- Areas larger than 100 × 100 km.
- The peak of a single chunk, which this change does not lower beyond the reader: the
  densest chunk still holds its geometry and network.
- Any machine other than this one; every time is one run.
- A failure in the middle of a real bake: only the synthetic bake that fails in its third
  chunk.
- 64-bit key collisions between two different Overture ids: the bookkeeping, as before,
  takes two rows of one key as one; a collision of keys whose rows have different last
  readers would now be counted twice instead of once (not seen; about 10⁻⁶ for ten million
  rows, computed).
