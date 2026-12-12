# Acceptance: 45 world bake prep

Measured on this machine (Windows 11, 24 logical processors, 31 GB of memory, Python 3.14,
disk `D:` with 923 GB free before the change's runs), Overture release 2026-11-18.0 (the
newest the catalogue named on 2026-12-10).

## Branch (task 1.1)

`44-no-tile-index` is not merged into `main`. As the owner ordered, 45 is built on the
branch `change/44-no-tile-index` over 44's uncommitted changes; its own files are listed at
the end, so that the two can be separated when 44 is committed.

## Area given as tiles (tasks 2.1 and 2.2)

`tests/test_area_tiles.py` (14 tests): two tiles listed are exactly the tiles fetched and
baked; point mode, an empty list, a strip of 180 or −181, an entry that is not three whole
numbers, a tile given twice, and `anchor`, `size_m`, `box` or `polygon` beside `tiles` are
refused naming the area and `tiles` (a repeated tile before any network access); every area
file of `areas/` gives the tiles its outline gives at 1 km and 4 km. Described in
`docs/data-layout.md` and `docs/fetch.md`.

## The outline (task 3.1)

Natural Earth 5.1.2 downloaded once into `data/world/natural-earth-5.1.2/`: `ne_10m_land`
10 157 965 B, `ne_10m_minor_islands` 1 320 514 B, `ne_10m_admin_0_countries` 13 287 234 B
(SHA-256 in its manifest). Read on the files: 258 countries; the property naming a country
is `ADM0_A3`, unique over the 258; `ISO_A3` is `-99` for 22 of them, France and Norway
among them, so it cannot be used. The excluded codes exist: `ATA` Antarctica, `SYR` Syria,
`IRQ` Iraq; `JPN` Japan. Land and minor islands make 9 632 polygons.

## Plan and run on synthetic data (tasks 3.2, 3.3, 4.1 to 4.3)

`tests/test_world_plan.py` (21 tests) and `tests/test_world_run.py` (11 tests) on a
synthetic outline and synthetic releases, no network: excluded country, open sea, an island,
tiles and cells from files, skipped tiles, one country (also an excluded one named), an
unknown code, a point line, five bad lines and a cell corner off the grid refused naming the
line with nothing written, an existing plan, a release from a local catalogue, the summary,
a dense block split into pieces holding the same tiles, the smallest block kept over the
limit and named; the download computed for every piece equal to `run.bytes_read` of the
manifest a fetch of the piece writes. The run: two neighbouring pieces equal file by file to
one grid bake of the same tiles, a bridge's anchors on both sides of their border, no raw
data left; progress; a newer release in the catalogue not taken; stopped during a step,
during a fetch (with leftover partial and work folders) and between pieces, and started
again, equal to the uninterrupted run without fetching a piece again; no file outside the
piece's raw folder removed; disk nearly full stopping before the fetch with earlier pieces
done; a deleted tile back with its bytes; four of six tiles baked again from a newer
release carrying it, the others equal or differing only at the seams, `set.json` listing
both releases. The synthetic area has six tiles, so "ten tiles" is tested with four.

## The world plan (task 5.1)

`citybake world plan world` with the shipped `world.toml` and `bake.toml` (default rule,
ATA, SYR and IRQ excluded): 862 s, of which almost all the land rule over the world's
1 036 800 cells (the footers were already cached), no map data fetched.

- 269 025 cells, 9 622 086 tiles of 4 km, 153 953 376 km² of tiles (more than the land,
  since a cell is taken with its coast margin and whole).
- 399 pieces, none over the 15 GB limit; download per piece 0.88 to 14.33 GB, median
  1.72 GB; in all 1 152.67 GB, of which 345.5 GB are the footers every fetch reads
  (0.866 GB each) and 807.2 GB row groups (more than the 590 GB of the ten types, because
  a row group meeting two pieces' boxes is read by both).
- Estimated output 415.7 to 1 909.0 GB (an estimate from `[estimate]`).
- Found on the plan: 9 pieces south of 60° S hold 292 tiles: cells where Natural Earth's land
  outline and its country outline of Antarctica differ, so that a sliver of land is not
  wholly in ATA and the cell is kept. 20 pieces north of 80° N hold 42 026 tiles. Three pieces
  have a block whose west edge is −190° (65, 62 and 17 tiles): tiles of strip −180 whose
  centre lies past the 180th meridian, as a strip's tiles reach past its meridians.

## Trial around Boston (task 5.2)

Plan of `--box -71.3,42.2,-70.8,42.5` (across the meridian −71, the border of strips −72
and −71) with a download limit of 0.9 GB, so that it falls into neighbouring pieces: 6 cells,
255 tiles of 4 km, 4 080 km², 4 pieces of 11, 6, 154 and 84 tiles (1° blocks; a tile goes
to the block of its centre, and 17 tiles of the southern cells have their centre south of
42°), 5.07 GB computed. Each piece was fetched, baked and cleared in turn.

| Run | Workers | Steps | Baking, s | Whole run, s | Worker peak, GB | Parent peak, GB |
|---|---:|---:|---:|---:|---:|---:|
| chunk 8, 4 chunks a step | 8 | 5 | 97.9 | 633 | 2.85 | 5.07 |
| chunk 4, 4 chunks a step | 2 | 9 | 140.8 | 722 | 1.62 | 5.09 |
| chunk 2, 4 chunks a step | 2 | 21 | 170.2 | 760 | 1.09 | 5.03 |
| chunk 8, 1 chunk a step | 2 | 15 | 198.3 | 733 | 2.91 | 5.03 |

The runs with 2 workers ran beside the Japan run on the same machine. The peaks are the
resident memory of a worker's chunk and of the parent process (from the step reports).

- The four grids hold the same tiles, side files, `set.json` and notice, byte for byte
  (`tools/compare_bakes.py`; only the step reports' names differ).
- Download: the fetches of the chunk 8 run read 5.071 GB (their logs), the plan computed
  5.07 GB. Of it, 3.46 GB are the four pieces' footers (0.866 GB each): for small pieces the
  footers are most of the download and most of the time, so pieces should be as large as
  the limit allows.
- Output: 47 575 827 B of city tiles and 5 943 074 B of side files for 4 080 km², 11.7 KB
  per km² of city tiles (13.1 KB with side files), within the `[estimate]` range.
- `tools/check_seams.py` on the chunk 8 grid: 255 tiles, 463 borders checked, 94 open, 0
  failing; 31 060 cut ends, 757 off the ground, all anchors equal.
- Chosen: chunk 4 for 4 km tiles (worker peak 1.62 GB, so 6 to 8 workers fit with the
  parent in 31 GB; chunk 8 would need 2.9 GB a worker in Boston and about 9 GB in the
  densest chunks by the size warning's estimate), and `chunks_per_step = 12` in
  `world.toml`, so that a step holds chunks for every worker.

## Stopped, a tile deleted, a newer release (task 5.3)

- **Stopped during a step.** The same Boston plan, chunk 8 and one chunk a step (15 steps),
  2 workers: the run was killed (`taskkill /T /F`) 10 s into step 3 of piece 3, 457 s after
  it started. Started again, it read piece 3's 70 tiles as done, did not fetch the piece
  again (its raw data was kept), baked steps 3 to 6 and piece 4: 269 s. The time lost is
  the 10 s of the stopped step (step 3 took 22.5 s when baked again). The finished grid
  equals the uninterrupted run's (chunk 8, one chunk a step) file by file, but for the step
  reports' names.
- **A tile deleted.** The tile with the most anchors at its seams, strip −72 tile 9_1172
  (73 cut ends off the ground), was deleted with its side file, and a plan of `--tiles` of
  that one tile was made and run (1 piece, 1.07 GB to fetch, 160 s in all, 4.2 s baking):
  the tile is back with the same bytes, and the grid equals the uninterrupted run's file by
  file. `tools/check_seams.py`: 463 borders, 0 failing, 757 anchors equal.
- **A newer release.** None exists: 2026-11-18.0 is the newest the catalogue names on
  2026-12-10, so baking tiles again from a newer release was tested on synthetic releases
  only (`tests/test_world_run.py`).

## High latitude and the 180th meridian (task 5.4)

Both with the shipped `world.toml` (4 km tiles), chunk 4, 4 workers, into their own grids.

- **Svalbard** (`--box 15.25,78.0,16.0,78.5`, Longyearbyen, 78° N): 6 cells, 75 tiles of
  strip 15, 1 piece, 1.11 GB computed; run in 150 s (1.1 s of it baking). 1 453 buildings and
  654 segments; every tile read back with the reader, its side file and credit line
  (0 failures), none empty. The strip's transverse Mercator at 78° N needed nothing
  particular.
- **Taveuni, Fiji, across 180°** (`--box 179.75,-17.0,180,-16.5 --box
  -180,-17.0,-179.75,-16.5`): 4 cells, 240 tiles, 120 in strip 179 and 120 in strip −180,
  3 pieces (2.79 GB computed); run in 302 s. 8 161 buildings and 642 segments; read back
  with 0 failures, one tile empty (sea). What happens at the meridian: a strip's tiles reach
  past its meridians, so 15 tiles of strip 179 and 15 of strip −180 have a box across 180°
  (279 and 327 features); but each strip's fetch box ends at ±180°, so a tile of strip 179
  holds only features west of the meridian and one of strip −180 only features east of it.
  No tile lies wholly past 180°. Whether a feature that Overture stores across the meridian
  is lost or doubled was not checked feature by feature; no line is joined across strips
  in any case.

## Boston strips in the viewer (task 5.5)

The grid of the stopped-and-resumed run, after its tile −72/9_1172 was baked again, opened
from `python -m http.server` in a headless Edge (`?file=/data/world-trial/trial/grid-stop/
grid/set.json&strip=<k>`, `still=1`); every view ready, no console error. Each picture was
opened and judged against the `visual-acceptance` general checks.

| View | Camera (lon, lat, distance m, heading, tilt) | What it shows | Verdict |
|---|---|---|---|
| strip −72, border of pieces 1 and 3, `&tiles=1` | −71.25859, 42.00302, 3000, 0, 50 | the border at j = 1163 (pieces split by the latitude of a tile's centre) across woods, lakes and streets | pass: streets, water and woods continue across it, nothing missing or doubled |
| strip −72, tile baked again, `&tiles=1` | −71.03885, 42.34445, 2500, 300, 55 | South Boston and Fort Point around tile 9_1172 | pass: buildings standing, no gap at the tile's borders |
| strip −72, tile baked again, close | −71.03885, 42.34445, 900, 300, 60 | the Summer Street bridge over Fort Point Channel | pass: the deck continuous, no dip to the ground or step at a tile border |
| strip −71, `&tiles=1` | −70.98, 42.36, 3000, 270, 50 | Logan airport, Winthrop, the strip's tiles alone | pass |

Not taken: both strips in one view (the viewer opens one strip at a time, so the border
of strips −72 and −71 is seen from one side only); views with terrain (no terrain is baked
by a world run).

## Japan plan (task 6.2)

`citybake world plan japan --country JPN`, shipped `world.toml` (4 000 m tiles), shipped
`bake.toml`: 66 s, the footers of the ten types read once (866 MB of footers, cached in
`data/world/footers/2026-11-18.0/`).

| Piece | Block (W S E N) | Tiles | Download GB |
|---|---|---:|---:|
| japan-0001 | 120 20 130 30 | 3 474 | 1.19 |
| japan-0002 | 130 20 140 30 | 321 | 1.03 |
| japan-0003 | 140 20 150 30 | 1 040 | 0.93 |
| japan-0004 | 150 20 160 30 | 210 | 0.92 |
| japan-0005 | 120 30 130 40 | 1 874 | 1.43 |
| japan-0006 | 130 30 140 40 | 23 208 | 9.91 |
| japan-0007 | 140 30 150 40 | 4 708 | 3.07 |
| japan-0008 | 130 40 140 50 | 726 | 1.16 |
| japan-0009 | 140 40 150 50 | 9 875 | 2.22 |

In all: 45 436 tiles, 726 976 km² of tiles, from 1 082 cells; 9 pieces, 21.87 GB to
download, of which 7.79 GB are the footers every fetch reads; estimated output 2.0 to
9.0 GB (an estimate). No piece is over the 15 GB limit, so none was split below 10°.
Free space: the largest piece needs 9.91 × 1.7 = 16.8 GB of raw data (estimate) with 50 GB
kept free, against 923 GB free on `D:`.

The plan was made again before the run with the bake settings chosen in 5.2 (`[tiles]
chunk = 4`) and `chunks_per_step = 12` (`data/world/japan/`); the pieces, tiles and
downloads are the same.

## Japan run (task 6.3)

`citybake world run japan --workers 6`, into `data/world/baked/grid/`, from 09:31 to 11:59
on 2026-12-10: 8 913 s in all, three processes.

- Stopped on purpose during a fetch: run 1 baked piece 1 (3 474 tiles) and was killed 20 s
  into the fetch of piece 2; run 2 removed the partial fetch and fetched piece 2 again.
- Stopped on purpose during a step: run 2 was killed during step 8 of piece 6, the large
  one (the script waited for step 3 and 30 s more; steps 4 to 7 took 3 to 14 s each). Run 3
  read 1 093 of the piece's 23 208 tiles as done, did not fetch the piece again (its
  complete raw fetch was there) and went on to the end: 37 424 tiles baked by run 3.
- Download: the fetch logs add up to 21 004 MiB (22.02 GB), against 21.87 GB computed: the
  difference is the part of piece 2 fetched before the stop. Piece 6 alone took about
  55 minutes to fetch, 27 of them for its 4.8 GB of buildings (about 3 MB/s from the
  bucket); its raw data was 13.9 GB on disk. Every piece's raw folder was removed, and
  every piece has its marker.
- Time baking: 2 462 s in the 284 step reports (6 workers); the rest of the 8 913 s is
  fetching, mostly piece 6. Steps of sea and countryside took 1 to 10 s, steps in Tokyo and
  Osaka up to 81 s.
- Memory: a worker's chunk peaked at 4.13 GB resident (5.15 GB private). The parent
  process peaked at 21.72 GB in the step after the fetch of piece 6 in the same process:
  that peak is the fetch's (DuckDB ordering 43 million buildings), not the bake's; the steps
  of run 3, which fetched nothing before piece 7, kept the parent at 0.8 to 2.9 GB, and the
  first step after piece 7's fetch shows 17.55 GB for the same reason.
- Output: 45 436 tiles in 26 strips (122 to 145, and 153 and 154 for Minami-Torishima), 2.59 GB in
  the grid folder: 2 223 018 626 B of city tiles, 326 388 422 B of side files, the step
  reports, `set.json` and the notices; 48.9 KB a tile, 3.06 KB per km² of city tiles, at
  the low end of the plan's estimate (2.0 to 9.0 GB).

## Every tile of Japan read back (task 6.4)

Every tile read whole with `citymap.read_city` (its header, every row group's CRC-32, and
`cut_anchors` and `anchorless_rows` checked against the segment layer by the reader), its
header's tile against its strip and file name, its release and tool version, its side file
against its features, and its credit line against the one its side file's datasets give;
then `set.json` and `NOTICE.txt` of the grid against the release and every dataset the
tiles name. 387 s, 45 436 tiles, 0 failures, 0 tiles without a feature. The tiles name six
datasets (OpenStreetMap, Microsoft ML Buildings, doi:10.5281/zenodo.8174931, USGS Lidar,
TomTom, ESA WorldCover); `set.json` lists the same six and the release 2026-11-18.0, and the
notice names all of them. The check is a script of this trial, not a tool of the
repository.

## Seams of Japan (task 6.5)

`tools/check_seams.py data/world/baked/grid`: 157 s, exit 1.

- 45 436 tiles, 87 295 borders checked, 7 154 open (the coast and the plan's edge, where
  the neighbour tile is not in the plan), 1 586 238 cut ends checked, 34 379 of them at
  open borders, 60 345 cut ends off the ground with all 60 345 stored anchors equal to
  those the strip's lines give, none differing beside a missing tile.
- One failing border, two failures: strip 139, tiles −1_998 and 0_998, the border x = 0
  (the strip's central meridian, 139.5° E, 36.09° N), a line of the segments layer (key
  4584932380393834720, a deck at 26 m). In tile −1_998 its piece, a straight piece of two
  vertices 1 100.4 m long, ends on the border at y = 39 953 617 units at 111 269 dm along
  the line; in tile 0_998 the next piece starts on the border at y = 39 953 626, 0.9 m
  away, at 111 265 dm. The two tiles disagree on where the line crosses their border. Not
  investigated further; the likely cause (not checked) is that the two tiles lie in
  different chunks and the line, simplified over each chunk's region, kept other vertices
  near the border. It is a fault of the bake's cutting, not of the world run, and stays
  open.
- Strip borders: not checked; strips are separate systems and no line is joined across
  them.

## Bridges baked again (tasks 6.6 and 6.7)

Tiles whose bridges cross a tile border, chosen from the cut ends off the ground of the
grid: the tile nearest each named bridge that holds such cut ends, and the three tiles with
the most of them.

| Tile | Why | Cut ends off the ground |
|---|---|---:|
| 139/5_986 | Rainbow Bridge, Tokyo | 109 |
| 135/−2_958 | the Hanshin Expressway's bay route at Osaka's port, by the Minato Ohashi (its highest cut end, a deck at 20.4 m, at 135.44212° E, 34.65211° N) | 30 |
| 135/−11_958 | the Akashi Kaikyō Bridge's approach, Kobe (a deck piece of 5.3 km, cut end at 13 m) | 4 |
| 139/6_987 | central Tokyo, the most anchors of the grid | 197 |
| 139/5_987 | central Tokyo | 186 |
| 139/6_988 | central Tokyo | 103 |

The six tiles and their eight neighbours each (36 tiles, 72 city and side files) and the
neighbours' `cut_anchors` and `anchorless_rows` were copied aside first.

- **Baked again from the same release (6.6).** A plan of `--tiles` of the six, run as it
  stood, baked nothing: the grid holds the six from the plan's release, settings and tool
  version, so they count as done. `citybake world run --again` was added for this (every
  tile of the plan baked although done; tested in `tests/test_world_run.py`): 1 288 s, of
  which 24.6 s baking the six and the rest fetching their piece (3 MB/s). Every one of the
  72 files has its bytes from before, and the anchors in the 36 headers are those they
  were. `tools/check_seams.py` after it: as before, one failing border (the one of 6.5).
- **A tile deleted and baked again (6.7).** The Rainbow Bridge's tile 139/5_986 and its side
  file were deleted, and a plan of that tile run (191 s): the 72 files have their bytes from
  before, the 36 headers their anchors. `tools/check_seams.py` after it: 87 295 borders, one
  failing (the one of 6.5), the 60 345 anchors equal.
- **From a newer release:** none exists (2026-11-18.0 is the newest); not tested on real
  data, see "Not tested".

## Bridges in the viewer (task 6.8)

`?file=/data/world/baked/grid/set.json&strip=<k>&window=14000&still=1` from `python -m
http.server` in a headless Edge, before 6.6 and after 6.7; every view ready, no console
error. The pictures after are pixel for pixel those before (0 pixels differ in each of the
four). Each was opened and judged: the deck does not dip to the ground at a tile border, and
the border has no step.

| View | Camera (lon, lat, distance m, heading, tilt) | Before | After |
|---|---|---|---|
| Rainbow Bridge, `&tiles=1` | 139.7631, 35.6365, 2200, 20, 55 | pass: the deck and its loop continuous across the tile border crossing the bay | pass, the same picture |
| Rainbow Bridge, close | 139.7631, 35.6365, 900, 20, 62 | pass: the deck on its piers, level across the border | pass, the same picture |
| Osaka port, bay route, `&tiles=1` | 135.44212, 34.65211, 1800, 300, 55 | pass: the elevated route and its junction continuous across two tile borders | pass, the same picture |
| Osaka port, bay route, close | 135.44212, 34.65211, 700, 300, 62 | pass: the decks on their piers, no dip or step | pass, the same picture |

Not taken: the Akashi Kaikyō Bridge (its deck lies mostly over the strait; the tile holds
only the approach); a view across the failing border of 6.5; views with terrain.

## The failing seam fixed (after 6.5, as the owner ordered)

- **Reproduced.** A piece of 30 tiles around the failing border (strip 139, i −3 to 2, j 996
  to 1000) fetched once and baked twice: with chunks of one tile the same line failed at
  another border (0_997 / 1_997, cut points 1 unit and 733 dm along the line apart); as one
  chunk, no failure. The fault follows the chunks.
- **Cause.** The segments' simplification keeps every vertex where the grade changes
  (`_slope_changes`), and grades come from heights, which a chunk gets right only within
  `margin_m − reach_m` of its tiles. Douglas–Peucker works on the stretches between kept
  vertices, and a stretch of a long deck reached kilometres out of the chunk: two chunks
  beside a border kept other vertices near it, and the line left the border at points up
  to 0.9 m apart.
- **Fix** (`citybake.layers.segments._lattice_crossings`): both vertices of every edge
  crossing a line of the lattice of `[heights] reach_m` (1 400 m) of the system's metres are
  kept, so that every stretch lies within one cell, where both chunks have the same heights.
  The lattice does not depend on the tile edge, so joined lines stay the same at every tile
  edge. Tested in `tests/test_segment_lattice.py` (a vertex protected 4 km away changes what
  is kept near x = 0 without the lattice, nothing with it); four tests that read lines
  straight in degrees as straight in the projection were changed to allow the bend of a
  parallel (0.35 m over 2.5 km), which the kept vertices now hold.
- **The same 30 tiles after the fix:** chunks of one tile and one chunk give the same bytes,
  and `tools/check_seams.py` finds no failure in either.
- **Cost**, the test areas baked again (old files in `data/baked-before/seam-lattice/`):

  | Area | Set folder, bytes | Joined city file, bytes |
  |---|---|---|
  | Bangkok | 23 748 598 → 23 760 383 (+0.050 %) | 4 751 444 → 4 762 047 (+0.223 %) |
  | Tokyo | 30 129 890 → 30 148 784 (+0.063 %) | 6 119 229 → 6 137 893 (+0.305 %) |
  | Osaka | 32 137 948 → 32 151 063 (+0.041 %) | 6 646 958 → 6 659 089 (+0.183 %) |
  | Kamikōchi | 6 269 973 → 6 270 124 (+0.002 %) | 446 424 → 446 507 (+0.019 %) |
  | Boston | 17 918 939 → 17 936 811 (+0.100 %) | 3 727 918 → 3 744 891 (+0.455 %) |
  | The five | 110 205 348 → 110 267 165 (+0.056 %) | |

  Grid strips 135 and 139: 2 235 648 → 2 239 527 B (+0.174 %). Of the 619 city tiles (600
  of the point sets, 19 of the strips) 549 changed, 5 side files and 41 id files (pieces
  that the new vertices cut otherwise), 10 terrain tiles (their anchors come from the city
  tiles) and one notice; everything else has its bytes.
- **Japan baked again with the fix** (`citybake world run japan --again`, 6 workers): the
  run was cut once by the machine shutting down during step 79 of piece 6; 51 files
  written in its last seconds were not on the disk whole (no Parquet footer), and the run
  started again stopped at the first of them. Every tile whose files were written in the
  last minutes before the shutdown (3 944) was deleted, the raw fetch of piece 6 checked
  against its manifest's SHA-256 (all ten types equal), and the run started again: 28 929
  tiles baked in its last part, 3 093 s. `tools/check_seams.py` on the whole grid: 87 295
  borders, 7 154 open, 1 586 302 cut ends, 60 345 off the ground with their anchors equal,
  no failure; the former failing border of 139/−1_998 and 0_998 holds one cut point.
- **Found on the way:** a run survives a stopped process, but not a machine shut down
  before its writes reach the disk: the bake writes no file through to the disk, and a
  run does not check the tiles it counts as done beyond their footer. Not fixed.

## Checks (task 7.1)

Run on the final code of 44 and 45 together (the working tree holds both), after the seam
fix and with the test areas baked again with it.

| Check | Result |
|---|---|
| `ruff format --check` | exit 0, 597 files |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |
| `pytest` | exit 0, 3 069 passed, 1 skipped (`tests/test_graph.py:558`: no set in `data/baked/` holds the road graph), 1 005 s |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 436 passed, 0 failed |

## Not tested (task 7.2)

- The world run: only the plan of the world was made; no piece of it was run but the
  trials and Japan. The download of 1 152.67 GB, the 399 pieces and their output are
  computed or estimated, not measured.
- A newer release than 2026-11-18.0: none exists, so tiles baked again from a newer
  release beside older ones (their seams, `set.json` with two releases) were tested on
  synthetic releases only, and on real data not at all.
- Linux, and any machine but this one: the same bytes on every system were not checked
  for the world run, nor the run lock's `fcntl` branch.
- The fix of the one failing seam of Japan (strip 139, tiles −1_998 and 0_998): found, not
  investigated to its cause, not fixed.
- A process killed outright during a fetch other than piece 2 of Japan, or during the
  ordering step of a fetch; a disk that fills during a piece (the check is before each
  piece only).
- `--country` with several countries, and with an excluded country named, on the real
  outline (tested on the synthetic one only); `--cells` on real data.
- Lines crossing the 180th meridian feature by feature (5.4 counted features per tile
  only); pieces of the world plan south of 60° S and north of 80° N but Svalbard.
- The viewer on a grid of 45 436 tiles beyond the views of 6.8: the folder listing of a
  strip of 5 542 tiles was not timed.
- Terrain for a world run (out of scope).

## Files of this change

New: `src/citybake_cli/world.py`, `world.toml`, `tools/check_seams.py`, `docs/world.md`,
`tests/test_area_tiles.py`, `tests/test_world_plan.py`, `tests/test_world_run.py`,
`tests/world_fixture.py`, `tests/test_check_seams.py`. Changed by this change alone:
`src/citybake_cli/areas.py`, `src/citybake_cli/fetch.py`, `src/citybake_cli/warning.py`,
`src/citybake_cli/serve.py`, `docs/fetch.md`. Changed by both 44 and 45 (the 45 part is the
area of tiles, the `world` command and the documents' world sections):
`src/citybake_cli/commands.py`, `src/citybake_cli/tile_bake.py` (`area_of_fetch` and the
report's km²), `docs/ARCHITECTURE.md`, `docs/bake.md`, `docs/configuration.md`,
`docs/data-layout.md`, `docs/packages.md`, `docs/testing.md`.
