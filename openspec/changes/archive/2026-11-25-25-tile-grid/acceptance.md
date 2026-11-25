# Acceptance: 25 tile grid

Measured on 2026-11-25 on the owner's Windows 11 machine, branch `change/25-tile-grid`
(from `tile-map` after change 24 was merged, at `50f7788`), the city files of change 24's
bake (release `2026-11-18.0`).

## Branch (tasks 1.1, 1.2)

The branch was made from the tip of `tile-map`; `git status` listed only the OpenSpec
changes not yet committed. The deltas already named change 24's header fields and
projection; its MODIFIED requirements ("Water lines are line parts", "Dump values") are
the current main text plus this change's additions. One gap was closed: change 24 asks every
header for `extent_m` and `block_min`, which this change's tile requirements predate; "One
block per tile file" now says that a tile's `block_min` is [i, j] and its `extent_m` the
tile's square. `openspec validate 25-tile-grid --strict` passes.

## Tile grid, cutting lines, areas, buildings and points (tasks 2 to 4)

`src/citybake/tiles/` (`grid.py`, `cut.py`, `clip.py`, `tiling.py`) with
`tests/test_tiles_grid.py`, `test_tiles_cut.py`, `test_tiles_clip.py`,
`test_tiles_tiling.py`, the helpers `tests/tile_fixture.py` and the test-only joiner
`tests/tile_join.py`. Every scenario the tasks name is a test of that name: 2.1 and 2.2
(Edge of 1 000 m, Edge that is not whole, Anchor at a corner, Longitude on a strip border,
Longitude 180, South of the equator, Same tile from two areas, 10 km box in 1 km and in
2 km tiles, Contact along an edge only, Area across a strip border); 3.1 to 3.4 (Halfway
crossing, Negative halfway crossing, Vertex on the border, a randomized test on 5 seeds
that cutting each edge from both ends gives the exact `Fraction` point; Same end on both
sides, Line through a tile corner, Line along an edge, Switchback, Line inside one tile, Key
from the id, Distances in order, Uncut line, Cut inside an edge, Cut at a vertex on the
border, Line ending on a border; Bridge span starting exactly on an edge, Span across a cut
inside an edge, Two equal spans meeting, Deck across a border, Ramp ending before a border;
Round trip on random lines on 12 seeds with spans, heights, multi-part water lines and
closed wall rings); 4.1 to 4.4 (Polygon covering a whole tile, Ring touching an edge at one
vertex, Hole across an edge, Polygon leaving and coming back, Two lakes meeting, Border
points kept, Lake cut by a border; MultiPolygon building with parts in two tiles, Centre on
a west edge, Overhang to the east, Crossing on an east edge, Tree on a corner, Every point
once, Building across a strip border, Road across a strip border; Same tile twice, Empty
tile, Same header from two areas; Every edge case at once, one synthetic area of 25 tiles
cut in point mode and in grid mode (strip 139) with both sides of every shared border
compared).

Choices made where the design left room, each in the code and the docs:

- **Two seam problems of GEOS the design did not foresee**, found by a random-polygon test:
  the union at grid 1 can snap a crossing within half a unit of a border onto it, changing
  one side of the seam, so a union that changes the border stretches its pieces cover is not
  used and the pieces of that kind stay unmerged in that tile and are counted; and
  Douglas–Peucker between two vertices on one border line could lay an outline along the
  border, so such a stretch keeps its vertex farthest from the line. This departs from "Areas
  merged per kind" for those tiles only, in favour of "Seams agree from both sides". Also,
  `set_precision` alone failed with a topology error on one clipped ring running along the
  border and back; invalid rings go through `make_valid` with the method `structure` first.
- Seam differences that rounding leaves by construction, as the design accepts: a crossing
  rounded onto a tile corner (25 times in 9 428 random shared borders) and an outline crossing
  a border by less than half a unit (none in the test seeds, 18 in 143 709 borders of a larger
  stress run).
- A crossing of a polygon ring is taken from the ring's own edge, never from an edge an
  earlier border line shortened (the two tiles could disagree by a unit otherwise).
- Equal spans are merged on every line, cut or not. An added point that ends up inside a piece
  (two crossings within a unit of a corner) is no cut and is removed. A feature whose edges
  all belong to one tile stays whole, so a line ending exactly on a border is not cut.
- A merged polygon stands for the smallest input id. Coordinates must lie within ±2^29 units.
- Both readers refuse a line layer with only some of the four piece columns, and the writer
  refuses piece columns in some line layers of a file but not in all (beyond the spec's list
  of refusals, needed for its key and distance check).

Measured by the library on Tokyo's 1 km tiles: every cut end met its start (6 491 segment
ends, 84 water line ends, 65 wall ends) and polygon coverage agreed on every shared border;
the same for Osaka at 1 km and Kamikōchi at 500 m. The test-only joiner rebuilt every line of
Tokyo cut at 500 m except one segment whose 3-unit part lies on the area's north edge, in a
tile outside the area's tiles.

## Format, readers and golden files (task 5)

`src/citymap/` (`schema.py`: the piece columns of layers 2, 4 and 7, `tile_error`;
`types.py`: `LayerArrays.nulls`; `writer.py`, `reader.py`, `dump.py`), `viewer/reader.js`
(the key as a BigInt, `tileError`), `tests/handmade_parquet.py` (optional INT32 and INT64
columns with definition levels and the unsigned logical types), `tests/golden_cities.py`, new
`tests/test_tile_format.py` (57 tests) and additions to `viewer/reader.test.mjs`. Golden tile
files: `tile_point` (point mode, tile (−2, −3) of 1 000 m, written by the writer), `tile_grid`
(grid mode, strip 139, tile (3, −4) of 500 m south of the equator, unit 0.25 m, written by the
writer), `tile_handmade` (point mode, tile (−2, 3), corner [−20000, 30000], assembled without
the writer), each with a hand-checked dump (distances along the vertices, cut points as exact
fractions, byte ranges, header order, float bits, Morton order from the tile's corner); the
JavaScript dumper gives byte-identical dumps, and `node viewer/tools/dump.mjs` and `citybake
dump` agree on all three. Damaged variants in `testdata/damaged/`: a key without a distance and
a corner that disagrees, for each of the three. Every scenario of 5.1 to 5.4 is a test in
pytest and, where 5.3 asks, in node under the same name; the bytes of every existing golden
city file are unchanged, and a change of the writer's bytes for a golden tile file fails a
test. The readers do not check the cut code values, that a one-vertex span lies at a code-2
end, a grid tile's system against its strip, or a tile's `block_m`, `block_min`, `blocks_x`
and `extent_m` against its `tile` object; these are rules of the writing side.

## Measurement (tasks 6.1 to 6.4)

6.1: the five test areas were baked with `--ids` by change 24; Kobe was baked again with
`--ids` and its city file's SHA-256 did not change; every id list has one id per feature of
its city file (Bangkok 265 228, Tokyo 332 015, Osaka 376 220, Kamikōchi 632, Boston 168 849,
Kobe 94 476). 6.2: `experiments/tile-bench/bench.py` with `tests/test_tile_bench.py` (a run on
the golden `segments` city in a temporary folder at 50 m and 100 m, and `--help`); its command
is in `AGENTS.md`. 6.3: run with the machine otherwise idle, 1 min 52 s for the five test
areas and Kobe after. Every figure below is from `data/tile-bench/<area>/results.json`.

Machine: Windows-11-10.0.26300-SP0, Intel64 Family 6 Model 198 Stepping 2, GenuineIntel, 24 logical CPUs, Python 3.14.4; commit 50f7788 (the tip of `tile-map` with this change's work tree on top); inputs: the city files and id lists of change 24's bake, release 2026-11-18.0.

| Area | Edge (m) | Tiles (empty) | Bytes | Against one file | Piece columns (bytes, share) | Cut (s) | Write (s) |
|---|---|---|---|---|---|---|---|
| tokyo (one file) | – | 1 | 5 937 009 | 1 | – | – | 4.21 |
| tokyo | 500 | 400 (0) | 16 931 184 | 2.852 | 843 785 (5.0 %) | 3.77 | 5.81 |
| tokyo | 1000 | 100 (0) | 8 602 104 | 1.449 | 315 415 (3.7 %) | 2.57 | 4.96 |
| tokyo | 2000 | 36 (0) | 6 394 104 | 1.077 | 148 050 (2.3 %) | 2.24 | 4.54 |
| osaka (one file) | – | 1 | 6 482 229 | 1 | – | – | 4.99 |
| osaka | 500 | 400 (0) | 17 456 009 | 2.693 | 800 677 (4.6 %) | 4.11 | 6.35 |
| osaka | 1000 | 100 (0) | 9 154 818 | 1.412 | 291 992 (3.2 %) | 2.83 | 5.57 |
| osaka | 2000 | 36 (0) | 6 945 653 | 1.071 | 134 754 (1.9 %) | 2.52 | 5.26 |
| kamikochi (one file) | – | 1 | 331 041 | 1 | – | – | 0.06 |
| kamikochi | 500 | 400 (0) | 3 938 871 | 11.898 | 153 654 (3.9 %) | 0.51 | 0.61 |
| kamikochi | 1000 | 100 (0) | 1 384 458 | 4.182 | 67 257 (4.9 %) | 0.18 | 0.23 |
| kamikochi | 2000 | 36 (0) | 647 174 | 1.955 | 32 308 (5.0 %) | 0.09 | 0.11 |
| boston (one file) | – | 1 | 3 563 996 | 1 | – | – | 2.01 |
| boston | 500 | 400 (0) | 13 183 850 | 3.699 | 722 573 (5.5 %) | 3.24 | 3.58 |
| boston | 1000 | 100 (0) | 5 946 044 | 1.668 | 272 858 (4.6 %) | 2.18 | 2.49 |
| boston | 2000 | 36 (0) | 4 003 616 | 1.123 | 126 787 (3.2 %) | 1.93 | 2.24 |
| bangkok (one file) | – | 1 | 4 596 444 | 1 | – | – | 3.11 |
| bangkok | 500 | 400 (0) | 15 164 542 | 3.299 | 775 391 (5.1 %) | 3.42 | 4.45 |
| bangkok | 1000 | 100 (0) | 7 114 222 | 1.548 | 277 019 (3.9 %) | 2.15 | 3.45 |
| bangkok | 2000 | 36 (0) | 5 000 448 | 1.088 | 125 600 (2.5 %) | 1.88 | 3.32 |
| kobe (one file) | – | 1 | 2 214 457 | 1 | – | – | 1.22 |
| kobe | 500 | 400 (0) | 9 552 628 | 4.314 | 483 765 (5.1 %) | 1.3 | 2.2 |
| kobe | 1000 | 100 (0) | 4 116 707 | 1.859 | 181 037 (4.4 %) | 0.78 | 1.49 |
| kobe | 2000 | 36 (0) | 2 583 926 | 1.167 | 83 974 (3.2 %) | 0.61 | 1.33 |

Bytes per layer against the one file's (row group bytes):

| Area | Edge (m) | buildings | segments | water_areas | water_lines | green_areas | trees | walls | land_use | road_points |
|---|---|---|---|---|---|---|---|---|---|---|
| tokyo | 500 | 1.204 | 1.999 | 5.495 | 5.662 | 5.752 | 5.153 | 4.895 | 3.094 | 4.755 |
| tokyo | 1000 | 1.047 | 1.32 | 2.166 | 2.532 | 1.997 | 2.202 | 2.271 | 1.442 | 1.777 |
| tokyo | 2000 | 1.002 | 1.113 | 1.084 | 1.245 | 1.065 | 1.089 | 1.154 | 1.042 | 1.048 |
| osaka | 500 | 1.18 | 2.142 | 6.701 | 8.59 | 5.588 | 5.616 | 4.665 | 2.941 | 5.37 |
| osaka | 1000 | 1.04 | 1.348 | 2.431 | 3.864 | 1.965 | 2.302 | 2.324 | 1.418 | 1.955 |
| osaka | 2000 | 1.002 | 1.116 | 1.126 | 1.878 | 1.062 | 1.094 | 1.156 | 1.04 | 1.061 |
| kamikochi | 500 | 1.879 | 4.362 | 1.744 | 3.888 | 20.857 | – | – | 6.047 | – |
| kamikochi | 1000 | 1.424 | 2.126 | 1.44 | 2.016 | 6.533 | – | – | 2.694 | – |
| kamikochi | 2000 | 1.094 | 1.215 | 1.073 | 1.2 | 2.858 | – | – | 1.447 | – |
| boston | 500 | 1.408 | 2.089 | 5.788 | 5.506 | 4.073 | 3.438 | 4.724 | 3.162 | 4.52 |
| boston | 1000 | 1.091 | 1.338 | 2.452 | 2.683 | 1.707 | 1.697 | 2.287 | 1.466 | 1.759 |
| boston | 2000 | 1.004 | 1.107 | 1.308 | 1.444 | 1.059 | 1.062 | 1.159 | 1.042 | 1.046 |
| bangkok | 500 | 1.258 | 2.316 | 4.518 | 7.441 | 5.06 | 3.492 | 4.417 | 3.396 | 6.396 |
| bangkok | 1000 | 1.053 | 1.384 | 1.824 | 2.579 | 2.048 | 1.724 | 2.043 | 1.535 | 2.226 |
| bangkok | 2000 | 1.002 | 1.119 | 1.002 | 1.205 | 1.075 | 1.062 | 1.15 | 1.057 | 1.08 |
| kobe | 500 | 1.408 | 2.657 | 5.359 | 5.727 | 8.324 | 2.97 | 3.581 | 4.024 | 4.308 |
| kobe | 1000 | 1.1 | 1.463 | 2.476 | 2.289 | 2.663 | 1.849 | 2.134 | 1.735 | 1.908 |
| kobe | 2000 | 1.005 | 1.121 | 1.256 | 1.171 | 1.215 | 1.117 | 1.149 | 1.086 | 1.106 |

Lines cut and buildings past their tile:

| Area | Edge (m) | Segments cut (share, pieces) | Water lines cut (share, pieces) | Walls cut (share, pieces) | Buildings past their tile | Largest overhang (m) |
|---|---|---|---|---|---|---|
| tokyo | 500 | 10102 of 72092 (14.0 %, 23608) | 113 of 316 (35.8 %, 293) | 78 of 904 (8.6 %, 190) | 11494 | 165.5 |
| tokyo | 1000 | 5239 of 72092 (7.3 %, 11741) | 67 of 316 (21.2 %, 151) | 49 of 904 (5.4 %, 114) | 5868 | 165.5 |
| tokyo | 2000 | 2960 of 72092 (4.1 %, 6537) | 38 of 316 (12.0 %, 81) | 23 of 904 (2.5 %, 57) | 3045 | 94.4 |
| osaka | 500 | 8798 of 67170 (13.1 %, 19830) | 42 of 95 (44.2 %, 208) | 107 of 1067 (10.0 %, 241) | 12834 | 278.0 |
| osaka | 1000 | 4424 of 67170 (6.6 %, 9642) | 35 of 95 (36.8 %, 116) | 57 of 1067 (5.3 %, 126) | 6469 | 278.0 |
| osaka | 2000 | 2483 of 67170 (3.7 %, 5333) | 29 of 95 (30.5 %, 76) | 39 of 1067 (3.7 %, 89) | 3188 | 278.0 |
| kamikochi | 500 | 147 of 381 (38.6 %, 495) | 60 of 117 (51.3 %, 212) | – | 7 | 25.9 |
| kamikochi | 1000 | 100 of 381 (26.2 %, 263) | 38 of 117 (32.5 %, 115) | – | 3 | 7.8 |
| kamikochi | 2000 | 67 of 381 (17.6 %, 158) | 25 of 117 (21.4 %, 69) | – | 2 | 7.8 |
| boston | 500 | 9012 of 54951 (16.4 %, 20429) | 45 of 103 (43.7 %, 149) | 83 of 677 (12.3 %, 191) | 5208 | 306.8 |
| boston | 1000 | 4648 of 54951 (8.5 %, 10134) | 27 of 103 (26.2 %, 72) | 43 of 677 (6.3 %, 96) | 2570 | 306.8 |
| boston | 2000 | 2527 of 54951 (4.6 %, 5415) | 18 of 103 (17.5 %, 43) | 26 of 677 (3.8 %, 56) | 1182 | 306.8 |
| bangkok | 500 | 6660 of 42948 (15.5 %, 15568) | 264 of 605 (43.6 %, 752) | 592 of 3121 (19.0 %, 1508) | 11240 | 232.7 |
| bangkok | 1000 | 3449 of 42948 (8.0 %, 7718) | 167 of 605 (27.6 %, 388) | 335 of 3121 (10.7 %, 817) | 5773 | 164.9 |
| bangkok | 2000 | 2022 of 42948 (4.7 %, 4396) | 107 of 605 (17.7 %, 235) | 143 of 3121 (4.6 %, 351) | 2832 | 147.7 |
| kobe | 500 | 3470 of 22888 (15.2 %, 8123) | 185 of 461 (40.1 %, 562) | 41 of 407 (10.1 %, 92) | 3388 | 376.2 |
| kobe | 1000 | 1781 of 22888 (7.8 %, 4025) | 112 of 461 (24.3 %, 280) | 25 of 407 (6.1 %, 55) | 1728 | 376.2 |
| kobe | 2000 | 1028 of 22888 (4.5 %, 2258) | 68 of 461 (14.8 %, 159) | 11 of 407 (2.7 %, 22) | 873 | 376.2 |

Against the proposal's estimates from assignment without cutting: Tokyo's tiles take 1.08×,
1.45× and 2.85× its one file at 2 km, 1 km and 500 m, against about 1.06×, 1.3× and 2.5×
estimated; the difference is the piece columns, the cut points and the polygons clipped and
simplified in each tile. The share of segments cut at 1 km (6.6 % Osaka to 8.5 % Boston in the cities, 26.2 % in
Kamikōchi) agrees with the 7.2 to 8.6 % and 27 % estimated.
The four piece columns take 3.7 % of Tokyo's 1 km tiles, well below the +11 % estimated for
keys on every line: the key and distance are null on lines that were not cut. The largest
overhang at 1 km is 165.5 m in Tokyo, 278.0 m in Osaka, 306.8 m in Boston and 376.2 m in Kobe,
against the estimate's largest of 377 m in Kobe. 6.4: every 1 km tile of Tokyo and Kamikōchi
(200 files) dumped with both readers: no dump differs.

## Verification (tasks 7.1 to 7.3)

7.1, run after the merge of both parts:

- `ruff format --check`: 356 files already formatted, exit 0.
- `ruff check`: all checks passed, exit 0.
- `pyright`: 0 errors, 0 warnings, exit 0.
- `pytest`: 890 passed, exit 0.
- `node --test "viewer/**/*.test.mjs"`: 208 tests, 208 passed, exit 0.

7.2 is postponed, not done: the owner decided on 2026-11-25 that no change installs Linux for
the byte check (`AGENTS.md`); "Hashes compared" is untested on a second system.

Not tested (7.3):

- Linux, and so the same tiles on a second system.
- Grid mode on real data; areas across a strip border on real data and the width of the band
  both strips hold; areas across the 180th meridian (refused).
- Tiles baked from raw data, chunks, margins and heights over a margin (change 26); joining
  polygons, and joining lines beyond the tests' round trip.
- Drawing tiles (change 27); terrain tiles (change 28).
- Tile edges other than 500 m, 1 km and 2 km on real data; the time a reader takes to place
  tiles; Rust.
