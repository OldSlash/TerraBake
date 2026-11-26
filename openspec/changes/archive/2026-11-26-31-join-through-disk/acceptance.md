# Acceptance: 31 join through disk

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), Python 3.14, branch `change/31-join-through-disk` from `lean-bake` at
`39e73e7` (the merge of change 30), the raw and terrain fetches already on the machine, the
shipped `bake.toml` and `terrain.toml`. Every time is one run, measured, without
`--trace-memory`.

## Branch and reference (tasks 1.1 to 1.3)

`change/31-join-through-disk` was made from `lean-bake` after change 30's merge; `git log
-1` showed `39e73e7` and `git status` listed only the OpenSpec changes 31 to 34.

The joins with `--ids` need sets baked with `--ids`, and the sets on the machine had no id
files, so the reference was made in two steps, both with the code at `39e73e7` (run from a
copy of `src/` extracted with `git archive`, so that the code could be changed while the
reference ran; `citybake_cli.__file__` was checked to come from the copy): every test area,
Kobe and `bangkok-100km` baked again with `--ids` (126.4 s, 12.0 s and 426.2 s), then the
joins timed below. `data/baked/` was copied to `data/baked-before/31-join-through-disk/`
after the joins with `--ids`; the joins without `--ids` were run next and their joined files
copied to `data/baked-before/31-join-through-disk-noids/`. The copy holds every joined city
and terrain file with its notice and report, and the id files.

| Command | Seconds |
|---|---|
| `citybake join --all --ids` (five areas, city and terrain) | 51.7 |
| `citybake join --ids --areas-dir data/areas-extra kobe` | 7.3 |
| `citybake join --all` | 48.9 |
| `citybake join --areas-dir data/areas-extra kobe` | 6.7 |

The joins with `--ids`, per area from the reports (city join; the terrain join's own report
gives its time only; `join --all` joins the five areas in one process, so the process's peak
of a later area includes the earlier ones):

| Area | City join s | read / join / blocks / encode s | Peak WS GB | Peak private GB | Terrain join s |
|---|---|---|---|---|---|
| Bangkok | 5.8 | 1.83 / 0.51 / 0.11 / 3.08 | 0.40 | 1.28 | 5.3 |
| Boston | 4.4 | 1.58 / 0.52 / 0.05 / 2.01 | 0.40 | 1.41 | 4.2 |
| Kamikōchi | 1.0 | 0.86 / 0.04 / 0.00 / 0.06 | 0.40 | 1.42 | 3.3 |
| Osaka | 8.0 | 2.02 / 0.47 / 0.16 / 4.93 | 0.56 | 1.58 | 5.5 |
| Tokyo | 7.1 | 1.91 / 0.56 / 0.13 / 4.20 | 0.56 | 1.61 | 4.9 |
| Kobe | 2.8 | 1.34 / 0.17 / 0.03 / 1.20 | 0.21 | 1.05 | 3.6 |

The deltas were read against `openspec/specs/tile-join` and `bake-terrain`, which changes
29 and 30 did not touch: each delta adds one requirement and modifies none. The join
report's new figure, the most pieces kept waiting, goes into the report's `memory` object,
which the scenario "Same joined files as before" leaves out with the run figures.
`openspec validate 31-join-through-disk --strict --no-interactive` passes.

## Writers and reader (tasks 2.1 to 2.3)

`CityWriter` (`src/citymap/writer.py`) writes a city file into a binary stream one row group
at a time: the schema comes from `LayerSpec`s (each layer's code and the names of its
columns), each row group's byte range and CRC-32 from the bytes as they pass to the stream
(`ByteSink`, a counting wrapper the Parquet writer writes through), and `close(header)`
adds the header. `city_bytes` is `CityWriter` over a buffer, and `verify_file` checks the
ranges and CRC-32 of a written file one row group at a time. `TerrainWriter`
(`src/citymap/terrain.py`) does the same for terrain files block by block, with the checks
of the whole grid per block; `terrain_bytes` is `TerrainWriter` over a buffer.
`read_city` takes `layers` and `columns`.

Every golden file in `testdata/golden/` (13 city and 6 terrain files) was compared with the
bytes its builder in `tests/golden_cities.py` and `tests/golden_terrains.py` gives, before
the change and after each writer change: all equal. `tests/test_join_disk.py` checks that
`CityWriter` over a file, given each layer block by block, gives `city_bytes`' bytes (the
full and the segments golden layers), that `TerrainWriter` over a file gives
`terrain_bytes`' bytes, and that `read_city` with `layers` and `columns` gives the arrays
of a whole read on every golden city file. `tests/test_citymap.py`,
`tests/test_tile_format.py`, `tests/test_joined_format.py`, `tests/test_terrain.py` and
`tests/test_conformance.py` pass.

## The city join in three passes (tasks 3.1 to 3.3)

Pass 1 (`plan_join`), pass 2 (`_Join`) and pass 3 (`_write_file`) in
`src/citybake_cli/join.py` as design decisions 1 to 3 say, on the group functions of
`src/citybake/tiles/join.py` (`join_line_keys` and `merge_polygon_group` run the code the
join in memory runs on one key or one group; `polygon_roots` groups the pieces by the same
sweep; `block_keys` gives each feature its block and the keys of `in_blocks`' order). The
refusal tests of `tests/test_join.py` pass unchanged.

Three departures from the design's wording, none of them in what is written:

- The spill holds pickled records (per block: the features as a layer, their first input
  rows, join positions, Morton codes inside the block and ids) rather than Arrow IPC
  batches; the records are the join's own and are read back by their offsets.
- The join position is a feature's position inside its merged group (0 for every other
  feature): only polygons of one merged group can be equal in the block, the Morton code and
  the first input row (every input row belongs to exactly one feature otherwise), and those
  keep the order the merge gave them, as the stable sort of the join in memory kept them.
- The design's synthetic case "a multi-part piece whose parts end in two merged polygons"
  does not come out of a bake: the tile cut gives every part of a clipped polygon a row of
  its own (`test_a_polygon_cut_into_two_parts_in_one_tile` bakes a U-shaped lake whose legs
  alone lie in a tile and finds two rows there). That test joins it as in memory, and
  `test_ties_follow_the_join_position` checks the tie-break on the spill directly with two
  polygons equal in every key.

The join in memory of before this change is kept in `tests/join_reference.py` (its read,
join and credit code copied from `39e73e7`). `tests/test_join_disk.py` bakes synthetic sets
and compares the joined file and id file byte for byte with it: a river cut into pieces in
twenty tiles of one column with a lake from four tiles, with and without `--ids` (most
pieces waiting at most 24, the river's and the lake's); the U-shaped lake; and a 4 × 4 km
set of every layer (the synthetic Tokyo rows), with and without `--ids`. `pytest
tests/test_join.py tests/test_joined_format.py tests/test_seams.py tests/test_join_disk.py`
passes (129 tests, `test_seams.py` baking and joining small sets of the real fetches).

## The terrain join by rows of blocks (task 4.1)

`join_terrain` (`src/citybake_cli/terrain_join.py`) as design decision 4 says. The old
`join_terrain` is kept in `tests/join_reference.py`. `tests/test_join_disk.py` drops the
middle tile (0, 0) of a synthetic 1 km set of 100 terrain tiles and joins it with blocks of
one tile, of three and of the whole set: joined file and notice byte-identical to the join in
memory, the reports equal but for `total_seconds`. It also raises one height on the border
of tile (1, 0) with tile (0, 0), with blocks of one tile so that the point lies on a block
border: both joins exit naming tile (1, 0) and point I = 20, J = 3, and no joined terrain
file is written. `pytest tests/test_terrain_tiles.py tests/test_terrain_seams.py` passes.

## Docs (task 5.1)

`docs/ARCHITECTURE.md` describes the three passes of the join, the spill, what is held at
once and the report's `most_pieces_waiting`, `CityWriter`, `verify_file`, `TerrainWriter`
and `read_city`'s `layers` and `columns`, and the terrain join's two passes; a decision row
records the change. `AGENTS.md` says the same in its join command. Neither names a file
outside git besides `AGENTS.md`.

## Verification (tasks 6.1 to 6.4)

The joins of task 1.2 were run again with the code of this change, timed;
`tools/compare_bakes.py` compared `data/baked-before/31-join-through-disk` with `data/baked`
after the joins with `--ids` ("equal": every joined city and terrain file, notice, id file
and report without its run figures, and every set, untouched), and the joined files of the
joins without `--ids` with `data/baked-before/31-join-through-disk-noids` ("equal").

| Command | Reference s | After s |
|---|---|---|
| `citybake join --all --ids` | 51.7 | 57.3 |
| `citybake join --ids --areas-dir data/areas-extra kobe` | 7.3 | 8.1 |
| `citybake join --all` | 48.9 | 55.8 |
| `citybake join --areas-dir data/areas-extra kobe` | 6.7 | 8.0 |

City joins with `--ids`, from the commands' log lines, seconds before and after: Bangkok 5.8
and 7.3, Boston 4.4 and 5.7, Kamikōchi 1.0 and 1.1, Osaka 8.0 and 9.5, Tokyo 7.1 and 8.6,
Kobe 2.8 and 3.6. The joins without `--ids`, from the reports of the reference and of now
(`join --all` joins the five areas in one process, so a later area's peak includes the
earlier ones; Kobe ran alone):

| Area | City join s before | after | Peak WS GB before | after | Peak private GB before | after | Most pieces waiting | Terrain join s before | after |
|---|---|---|---|---|---|---|---|---|---|
| Bangkok | 5.2 | 7.3 | 0.40 | 0.14 | 1.27 | 1.04 | 786 | 5.4 | 5.4 |
| Boston | 3.9 | 5.5 | 0.40 | 0.19 | 1.40 | 1.17 | 879 | 4.3 | 4.3 |
| Kamikōchi | 0.5 | 1.1 | 0.40 | 0.20 | 1.43 | 1.18 | 222 | 3.3 | 3.5 |
| Osaka | 7.3 | 9.2 | 0.56 | 0.20 | 1.59 | 1.20 | 814 | 5.5 | 5.5 |
| Tokyo | 6.5 | 8.3 | 0.56 | 0.21 | 1.60 | 1.26 | 1 113 | 4.9 | 5.0 |
| Kobe | 2.3 | 3.6 | 0.21 | 0.13 | 1.04 | 0.98 | 475 | 3.6 | 3.8 |

The city join is 1 to 2 s slower per area: every tile is read twice (the `read` step, 1.5
to 2.5 s now) and every final feature goes through the spill (the `blocks` step, 0.4 to
0.9 s against 0.03 to 0.16 s). Its peak working set fell to a third or a half.

**Bangkok 100 × 100 km (task 6.2).** `citybake join --ids --areas-dir data/areas-extra
bangkok-100km` finished: 309.5 s for the command, 308.4 s in the report (read 192.8, join
13.5, blocks 23.2, encode 62.5), peak working set 0.63 GB, peak private bytes 1.45 GB, most
pieces waiting 6 190; the joined file is 112 319 109 bytes (4 457 503 buildings, 861 540
segments from 972 103 pieces, 9 903 water areas, 9 521 water lines, 13 293 green areas,
19 970 trees, 4 086 walls, 29 010 land use areas, 18 944 road points; every line layer's
pieces add up), and its id file 295 MB. Before this change it was never joined (the
proposal's estimate was some 15 to 20 GB).

`pytest tests/test_conformance.py -k bangkok-100km` ran 101 checks: the 100 tiles of the
set drawn by the conformance check pass, and the check of the joined file fails, not in the
file but in the viewer's reader under Node: its canonical dump of a file this large runs out
of Node's default heap ("JavaScript heap out of memory"), and with
`NODE_OPTIONS=--max-old-space-size=24000` it fails on V8's largest string ("Invalid string
length"), as the dump is built as one string. The Python reader reads the whole file with
every check of the format (each row group's range and CRC-32) in 11.4 s and gives the counts
above. So that the conformance and seam checks over `data/baked/` can run, the joined
Bangkok 100 km file, its notice, report and id file were moved to `data/baked-large/`
after these figures were taken.

The five checks (task 6.3), after these joins, with the joined Bangkok 100 km file moved out
of `data/baked/` (every other set and joined file there, the owner's `yerevan` included):

| Check | Exit | Result |
|---|---|---|
| `ruff format --check` | 0 | 419 files already formatted |
| `ruff check` | 0 | All checks passed |
| `pyright` | 0 | 0 errors, 0 warnings |
| `pytest` | 0 | 2 772 passed, none skipped, 907.2 s |
| `node --test "viewer/**/*.test.mjs"` | 0 | 310 passed |

### Not tested (task 6.4)

- Linux; any machine other than this one; every time is one run.
- A joined grid strip of several areas.
- The terrain join of an area larger than the test areas: no such terrain was fetched; the
  140 MB of a row of blocks for a 100 km wide set is an estimate from the array sizes.
- Sets larger than 100 × 100 km.
- The joined Bangkok 100 km file through the viewer's reader (its canonical dump does not
  fit in one V8 string) and in the viewer; through the Python reader only.
- A join that fails in pass 2 or 3 on real data (the partial folder's removal ran in the
  synthetic refusal tests and in no real failure).
- When several tiles of a set are damaged in different ways, the join now names the first
  problem in the order of its passes, which can be another tile's than before (pass 1 checks
  every tile's header, side file and id file before any join, as before; a malformed line
  piece or polygon group is now found when its group completes rather than layer by layer).
