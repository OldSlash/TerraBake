# tile-bake Specification

## Purpose

Bakes an area into a set of tiles that meet exactly at their edges: the settings, the
chunks and their margin, the files a set consists of and where they go, the grid strips
shared by every area, the warning before a fetch or bake, and what a tile must not depend
on.

## Requirements

### Requirement: Tile settings

`bake.toml` SHALL hold `[tiles]` with `mode` (`point` or `grid`, default `point`), `size_m`
(the tile edge in metres, default 1000), `margin_m` (metres, default 3000) and `chunk` (a
whole number of tiles per chunk side, default 8). Any other key, another mode, an edge or
chunk not above 0, or a margin below 0 SHALL stop the command before anything is read,
naming the key.

#### Scenario: Defaults

- **WHEN** `bake.toml` has no `[tiles]` table
- **THEN** the bake uses point mode, 1 000 m tiles, a 3 000 m margin and chunks of 8 × 8
  tiles

#### Scenario: Unknown key

- **WHEN** `[tiles]` holds `overlap_m = 50`
- **THEN** the command exits with code 1 naming `tiles.overlap_m` and writes nothing

#### Scenario: Chunk not whole

- **WHEN** `[tiles]` sets `chunk = 2.5`
- **THEN** the command exits with code 1 naming `tiles.chunk`

### Requirement: Output settings

`bake.toml` SHALL hold `[output]` with `join` (default false) and `keep_tiles` (default
false). Without `join` the bake writes the tile set. With `join` it also writes the joined
file and keeps the set only with `keep_tiles`. With `join`, a block edge that is not a
whole number of tile edges SHALL stop the command before anything is read.

#### Scenario: Tiles by default

- **WHEN** an area is baked with the shipped `bake.toml`
- **THEN** its tile set is written and no joined file

#### Scenario: Joined file with the tiles kept

- **WHEN** an area is baked with `join = true` and `keep_tiles = true`
- **THEN** both its tile set and its joined file are written

#### Scenario: Block edge not a whole number of tiles

- **WHEN** `join = true`, `[format] block_m = 2000` and `[tiles] size_m = 1500`
- **THEN** the command exits with code 1 naming `format.block_m` and `tiles.size_m`

### Requirement: Every tile of the area baked whole

The bake SHALL write every tile of the area by the rules of `tile-grid`: in point mode the
tiles of the area's anchor, in grid mode the tiles of every strip the area reaches. No
feature SHALL be cut at the area's outline; a tile's content SHALL depend on its square
alone.

#### Scenario: Test area in 1 km tiles

- **WHEN** Tokyo, 10 × 10 km around its anchor, is baked in point mode with 1 000 m tiles
- **THEN** its set holds the 100 tiles with i and j from −5 to 4

#### Scenario: Road leaving a polygon area

- **WHEN** a road crosses the outline of a polygon area in the middle of a tile
- **THEN** that tile holds the road up to the tile's border, not up to the outline

#### Scenario: Grid area

- **WHEN** Tokyo is baked in grid mode with 1 000 m tiles
- **THEN** every tile lies in strip 139 and is a square of that strip's system

### Requirement: Chunks

On each axis the range of the area's tiles (per strip in grid mode) SHALL be split into
the fewest runs of at most `chunk` tiles, longer runs first and differing by at most one
tile; a chunk is a run of columns by a run of rows and holds the area's tiles in it.
Chunks SHALL be taken in baking order, rows of chunks from south to north, each row from
west to east.

#### Scenario: Chunks of a test area

- **WHEN** a 10 × 10 km area around its anchor is baked with 1 000 m tiles and chunks of 8
- **THEN** it is baked in four chunks of 5 × 5 tiles, tiles −5 to −1 and 0 to 4 on each
  axis

#### Scenario: Chunks of a large area

- **WHEN** an area of 100 × 100 km is baked with 1 000 m tiles and chunks of 8
- **THEN** each axis is split into nine runs of 8 tiles and four of 7, 169 chunks

### Requirement: Tiles do not depend on the chunks or the raw order

The bytes of a tile and of its side files SHALL NOT depend on the chunk size, on the order
in which chunks are baked, or on the order of the rows in the raw files.

#### Scenario: Chunks of 2 and 8 tiles

- **WHEN** a synthetic area of 6 × 6 tiles with roads, bridges, ramps, lakes and buildings
  across tile and chunk borders is baked with chunks of 2 and of 8 tiles
- **THEN** every tile has the same SHA-256 in both sets

#### Scenario: Raw rows shuffled

- **WHEN** the same synthetic fetch is written once ordered by place and once in a seeded
  random order, and both are baked
- **THEN** every tile has the same SHA-256 in both sets

### Requirement: The margin does not change the tiles

The default margin SHALL be wide enough that a wider one changes no tile. The check SHALL
bake an area of 6 × 6 km around the anchor of each test area and of Kobe in point mode
with 1 000 m tiles, from the area's fetch with a margin of 6 000 m, once with a margin of
3 000 m and once with 6 000 m, and compare the SHA-256 of every tile and side file.

#### Scenario: Margins of 3 and 6 km

- **WHEN** the 6 × 6 km area around Tokyo's anchor is baked with margins of 3 000 m and of
  6 000 m from the same fetch
- **THEN** every tile and side file has the same SHA-256 in both sets

### Requirement: No trace of the run in a tile

A tile's header `settings` SHALL hold the bake settings without `[tiles]` and `[output]`;
its mode and edge are its `tile` object. The margin, the chunk size, the output choice and
the layers baked SHALL be recorded in `set.json` and the report only.

#### Scenario: Header settings of a tile

- **WHEN** a tile of a set baked with a margin of 6 000 m is read
- **THEN** its header's `settings` names neither the margin nor the chunk nor `join`

### Requirement: Point set files

A point set of an area SHALL be written as `data/baked/<area>/tiles/<i>_<j>.city.parquet`
per tile, with `<i>_<j>.sources.parquet` beside it and, with `--ids`, `<i>_<j>.ids.tsv`,
and `set.json`, `NOTICE.txt` and `report.json` in `data/baked/<area>/`. A new city bake
SHALL replace these city files only; terrain files in the folder SHALL stay.

#### Scenario: Tokyo baked

- **WHEN** `terrabake bake tokyo` is run with the shipped settings
- **THEN** `data/baked/tokyo/tiles/` holds 100 city files and 100 side files, named from
  `-5_-5` to `4_4`, and `data/baked/tokyo/` holds `set.json`, the notice and the report

#### Scenario: Terrain tiles kept

- **WHEN** a set folder holds terrain tiles and `terrain.NOTICE.txt`, and its city is
  baked again
- **THEN** the terrain tiles, their notice and report and the terrain part of `set.json`
  are unchanged, and every city file is the new bake's

### Requirement: Sources of every tile feature

Each tile's `.sources.parquet` SHALL give, for every feature of the tile in file order, its
layer code, its index in the layer, the dataset of its first source and every dataset its
credited rows name, so that credits can be recomputed from the tiles alone.

#### Scenario: Side file agrees with the header

- **WHEN** a tile's side file is read
- **THEN** it has one row per feature of the tile, and the datasets it names are exactly
  those credited in the tile header's attribution line

### Requirement: Grid tiles in strip folders

Grid tiles SHALL be written as `data/baked/grid/<strip>/<i>_<j>.city.parquet` with their
side files, shared by every area. A strip folder SHALL hold tiles and their side and id
files, and its terrain's report; the grid folder SHALL hold one `set.json` and one
`NOTICE.txt` for all strips; the report of a run goes to
`data/baked/grid/<area>.report.json`.

#### Scenario: Two areas in one strip

- **WHEN** two areas in strip 135 are baked in grid mode one after the other
- **THEN** `data/baked/grid/135/` holds the tiles of both, and `data/baked/grid/` holds
  one `set.json` and one `NOTICE.txt`

### Requirement: No partial set

A bake SHALL write its tiles, side files, notice and report into a partial folder and move
them into place, replacing the previous city files, only when every chunk is done. A point
set's city part of `set.json` SHALL be removed before the files move and written after
them. A failed bake SHALL leave the set or strip folder as it was and no partial folder
behind; no bake SHALL remove a file of another part.

#### Scenario: Failure in a chunk

- **WHEN** the bake of an area fails in its third chunk
- **THEN** the command exits with code 1, `data/baked/<area>/` holds the files of the
  previous bake unchanged, and no partial folder is left

### Requirement: Size warning

Before any network access of a fetch and before a bake reads any raw row, the command SHALL
print to standard error, for each area, one line `terrabake: warning:` with the area's km²,
the tiles and chunks, the workers, the estimated peak memory and time of the bake, and the
distortion at the farthest edge, and SHALL then continue. No area SHALL be refused for its size.

#### Scenario: Warning for Tokyo

- **WHEN** `terrabake bake tokyo` runs with the shipped settings on a machine with eight
  processors or more
- **THEN** standard error holds a warning with 100.0 km², 100 tiles in 4 chunks, 8 workers,
  the memory and the time of "Estimates in the warning", both marked as estimates, and
  0.03 cm per km at 5.0 km from the central meridian, and the bake goes on

#### Scenario: Large area goes on

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched or baked
- **THEN** the warning gives 10 000 tiles in 169 chunks and 3.1 cm per km at 50.0 km, and
  the command goes on

### Requirement: Estimates in the warning

The estimates SHALL come from bakes of a test area measured with the workers inside a chunk,
named in the line. For W workers the time SHALL be that of one worker times S + (1 − S) / W, S
being the part that further workers do not shorten, and the peak SHALL be the memory of the
process, plus that of the largest chunk, plus a fixed memory for each worker after the first.
`docs/reports.md` SHALL give every figure with the bake it comes from.

#### Scenario: Estimate of a chunk

- **WHEN** the chunk is 8 × 8 tiles of 1 000 m and the margin 3 000 m
- **THEN** its memory and its time with one worker are each a figure per km² times the 64 km² of
  its tiles plus a figure per km² times the 196 km² of its network

#### Scenario: Estimate with workers

- **WHEN** an area of four chunks is estimated with 1 and with 8 workers
- **THEN** the second time is S + (1 − S) / 8 of the first, and the second peak is the first
  plus seven times the fixed memory of a worker

#### Scenario: More chunks, the same memory

- **WHEN** two areas whose largest chunks are equal, one of 4 and one of 169 chunks, are
  estimated with 8 workers
- **THEN** both estimates give the same peak

#### Scenario: The panel's check

- **WHEN** the panel checks a bake of an area with the same settings and workers
- **THEN** it shows the line the command prints

### Requirement: Distortion figure

The distortion SHALL be x² / (2R²) with R = 6 371 km, in centimetres per kilometre, for
the largest east–west distance x of a tile corner from the system's central meridian.
When it exceeds half the coordinate unit per kilometre (5 cm at 0.1 m), the warning SHALL
say so.

#### Scenario: Wide point area

- **WHEN** a point area 140 km wide is fetched with a unit of 0.1 m
- **THEN** the warning gives 6.0 cm per km at 70.0 km, says that this exceeds half the
  coordinate unit per kilometre, and the fetch goes on

### Requirement: Shared tile edges pair exactly

For every border two tiles of a set share, chunk borders included, line pieces ending on
it from one side SHALL start on it from the other at the same point, key, cut code and
height, with a distance not smaller and matching spans of one vertex; the polygons of each
layer and kind SHALL meet it at the same points, but for a crossing rounded onto a tile
corner and an outline lying on the border line before the cut.

#### Scenario: Every border of a test area

- **WHEN** the 1 000 m point set of each test area and Kobe, and every set in
  `data/baked/`, is checked by `cargo test`
- **THEN** every shared border passes, and a failure names the two tiles, the layer and the
  point

### Requirement: No feature twice

A building, road point or tree SHALL lie in exactly one tile of a set.

#### Scenario: Buildings counted once

- **WHEN** the buildings of all tiles of a set are compared by their geometry and columns
- **THEN** no two tiles hold the same building, and their number equals the buildings the
  report counts as written

### Requirement: A large point set

An area of 100 × 100 km SHALL bake in chunks with a memory peak per chunk that does not
grow with the area, and its report SHALL give the time, every chunk's peak and the sizes.

#### Scenario: Bangkok 100 × 100 km

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched and baked as a point
  set with the shipped settings
- **THEN** the bake finishes on the owner's machine, writes 10 000 tiles, and its report
  gives the total time, each chunk's time and memory peaks, and the bytes per layer and in
  total

### Requirement: Bookkeeping between chunks

Between chunks the bake SHALL keep, of what a chunk gives for the report, only the
outcomes of raw rows and the keys of whole features that a chunk later in the baking order
reads too, and SHALL add the rest to the set's totals and release it. Per-feature values
for medians and percentiles and listed items SHALL wait on disk, not in memory. The report
SHALL give after each chunk the raw rows and whole features kept waiting.

#### Scenario: Nothing waits at the end

- **WHEN** any set is baked
- **THEN** its report gives for every chunk the rows and features kept waiting, and both
  are 0 after the last chunk

#### Scenario: Same report as before

- **WHEN** each test area and Kobe is baked by this change's code and by the code before it
- **THEN** every tile, side file, index and notice has the same SHA-256, and the reports
  are equal once their run times and memory figures are left out

#### Scenario: Bangkok 100 × 100 km

- **WHEN** the 100 × 100 km area around Bangkok's anchor is baked as a point set
- **THEN** the bake finishes on the owner's machine, and its report gives the resident
  memory and the rows and features kept waiting after each of its 169 chunks, which the
  change's record compares with the resident memory after each chunk of the bake before
  this change

### Requirement: Workers inside a chunk

`terrabake bake` SHALL bake one chunk at a time, in baking order, and SHALL share the work
inside the chunk among up to N workers, N being the value of `--workers`, else `[run] workers`
of the bake settings, else 8; without the flag N SHALL NOT exceed the number of processors the
system reports. The browser build SHALL use one worker, or with threads at most 4. The number of
workers SHALL NOT change any byte of any file the bake writes but the report's run figures.

#### Scenario: Same set with four workers

- **WHEN** Tokyo's point set is baked with `--workers 1`, with 4 and with 8
- **THEN** every tile, side file, `set.json` and the notice have the same SHA-256 in all three
  sets, and the reports are equal once their run times and memory figures are left out

#### Scenario: A worker fails

- **WHEN** a worker fails in a chunk
- **THEN** the command exits with code 1 naming the chunk, the other workers are stopped,
  and the set is left as it was before the bake

#### Scenario: The same message whatever the workers

- **WHEN** two rows of a chunk cannot be read and the area is baked with 1 and with 8 workers
- **THEN** both bakes name the row that comes first in the reading order

#### Scenario: Workers from the settings

- **WHEN** `bake.toml` sets `[run] workers` to 2 and an area is baked without `--workers`
- **THEN** the report gives 2 workers, and no other file the bake writes names the setting

#### Scenario: Flag before the settings

- **WHEN** the same area is baked with `--workers 3`
- **THEN** the report gives 3 workers

### Requirement: Seams completed after the chunks

After the last chunk, the bake SHALL give every cut end that needs an anchor its anchor on
the line through its own tiles and the tiles already in the output folder, from what the
chunks return of their pieces and the segment layers of those other tiles alone. A tile
whose anchors change SHALL get only its header rewritten, the bytes before its footer
kept; another bake's tile goes through the partial folder.

#### Scenario: Tile corrected at a chunk border

- **WHEN** a chunk writes a tile whose deck leaves the chunk off the ground and lands in
  the next chunk
- **THEN** after the last chunk the tile's header holds the landing, its bytes before the
  footer are those the chunk wrote

#### Scenario: Neighbour area completes a seam

- **WHEN** an area is baked into a strip folder beside another area's tiles, and a viaduct
  of the other area's edge tile is cut off the ground at their common border
- **THEN** that tile's header is rewritten with the viaduct's anchor in the new area's
  tiles, and a failed bake leaves it as it was

### Requirement: Terrain of the strip brought up to date

As its last step in grid mode, the city bake SHALL rewrite only the header of every
terrain tile of the strip beside a city tile it wrote or rewrote that no longer answers
that city tile's anchors, through the partial folder: each anchor's four points kept where
the header holds them, else taken with their sources from the strip's terrain tile holding
them, else as not baked (source −1). The bake SHALL never stop for an anchor's terrain.

#### Scenario: Terrain of a neighbour brought up to date

- **WHEN** an area is baked with its terrain into a strip, and then the city alone of an
  area beside it, whose seams give the first area's edge tile a deck's anchor in a tile
  without terrain
- **THEN** the first area's terrain tile beside that city tile answers its anchors again,
  that anchor's four points of source −1 and the others' from the first area's terrain,
  only its header has changed

### Requirement: Terrain part after the city bake

When a terrain tile whose anchors the city bake rewrote lists a source more, that source
SHALL join the tile's point counts with 0, the terrain sources of `set.json`, and the
grid's `terrain.NOTICE.txt`, without reading another terrain tile.

#### Scenario: Source added by an anchor

- **WHEN** the city bake gives a terrain tile an anchor whose points come from another
  area's terrain tile with a source the tile did not list
- **THEN** the tile lists that source with `points` 0, and the grid's terrain notice
  credits it

### Requirement: What a set was baked with

A point set's folder and the grid folder SHALL each hold one set.json giving the mode, the system and anchor (point), the tile edge and unit, and in its city part the datasets credited and, for a point set, the release, tile header settings, layers and tool, for the grid the releases of its tiles. It SHALL list no tile and no area and hold no time.

#### Scenario: Tokyo's set

- **WHEN** the city tiles of Tokyo have been baked
- **THEN** set.json holds the metadata above while the folder index contains the coordinates

#### Scenario: A larger set

- **WHEN** two point sets with different tile counts are baked from the same datasets and settings
- **THEN** their set.json files differ only in the anchor and the system

### Requirement: Grid tiles of the same inputs have the same bytes

A grid tile baked from the same release, tile header settings and tool version as a tile
of that square already in the grid folder SHALL have the same bytes once the seams of both
are completed over the grid's tiles. A bake that gives such a tile other bytes, after the
seams of both are completed, SHALL stop before moving anything into place, naming the tile
and both SHA-256.

#### Scenario: Same tiles from two areas
- **WHEN** the 6 × 6 km area around a test area's anchor and a diamond-shaped polygon area
  inside it are baked in grid mode with 1 000 m tiles from the test area's fetch, each
  into its own output folder
- **THEN** every tile of the diamond has the same bytes before its footer as the larger
  area's tile of the same strip, i and j, and its header differs at most in `cut_anchors`
  and `anchorless_rows` at cut ends whose line leaves the diamond's tiles

#### Scenario: Two areas in either order
- **WHEN** two overlapping areas are baked in grid mode into one output folder, once in
  one order and once in the other
- **THEN** both folders hold the same tiles with the same SHA-256

### Requirement: Grid tiles replaced by a new bake

A grid tile baked from another release, other tile header settings or another tool version
than the tile of that square already in the grid folder SHALL replace it, and the grid's
`set.json` SHALL list the release. Tiles of different releases MAY lie side by side.

#### Scenario: Newer release replaces
- **WHEN** an area baked from one release is baked again from a newer release into the
  same grid folder
- **THEN** every tile of the area carries the newer release, `set.json` lists both
  releases, and the bake does not stop

#### Scenario: A tile beside an older one
- **WHEN** one tile is baked again from a newer release and its neighbours are not
- **THEN** only that tile's bytes change but for the headers of neighbours whose anchors
  the seams step completes

### Requirement: Tiles found by their files

No command SHALL write or read a list of tiles. The tiles of a point set are the city
files of its `tiles/` folder, those of a strip the city files of its folder, and a tile's
i and j are its file name.

#### Scenario: No index
- **WHEN** an area is baked in point mode and in grid mode into an empty folder
- **THEN** no `index.json` exists anywhere in it

### Requirement: Grid folder without its set.json refused

A grid bake into a folder whose strips hold city tiles and that has no `set.json` SHALL be
refused before reading any raw row, saying to bake into an empty folder. A grid bake with
another tile edge or unit than the grid's SHALL be refused likewise, naming both.

#### Scenario: Strips baked before
- **WHEN** a grid bake runs into a folder holding strip tiles and no `set.json`
- **THEN** it exits with code 1 and writes nothing

### Requirement: Seam agreement across independent runs
For adjacent tiles of one strip with matching inputs, release, grid and settings, the completed shared border SHALL give the same cut points, line keys, heights, cut codes, span continuity and resolved anchors whether baked together, in either order or after a restart. Comparisons SHALL use stored integer coordinates. The existing polygon edge exceptions and strip boundaries remain unchanged.

#### Scenario: A deck crosses a piece boundary
- **WHEN** the same elevated crossing is baked as one piece, as two pieces in both orders and with a stop between them
- **THEN** after seam completion each result passes the shared-edge check and the paired ends and anchors match the uninterrupted reference

#### Scenario: Displaced crossing
- **WHEN** the cut endpoint on one side of a completed shared line is displaced by one stored coordinate unit as measured from its neighbour
- **THEN** the seam check reports both tile addresses, the layer, the line key and both positions

#### Scenario: Missing neighbour
- **WHEN** a cut end has no adjacent tile in the selected grid
- **THEN** the checker records the boundary as open and does not fabricate a matching endpoint

### Requirement: Warn before discarding enabled tile fields

A point city bake with any enabled extra field, automatic joining and tile retention disabled SHALL warn before baking, identify a way to keep the data and include the warning in its report. The panel SHALL display the warning and seek confirmation before submitting that bake.

#### Scenario: Discarded optional fields
- **WHEN** a point bake enables street names with automatic join and removal of tiles
- **THEN** the CLI warns on standard error and the report identifies how to retain the fields

#### Scenario: Cancel in the panel
- **WHEN** the user declines the prompt
- **THEN** no area is saved and no run is submitted

#### Scenario: Safe combinations
- **WHEN** the run retains tiles, uses a grid, enables no extra fields or only performs a separate join
- **THEN** the loss warning is absent

### Requirement: Tile folder without an index

A bake SHALL write into a tile folder no file that lists its tiles, and SHALL write files of
the same names for the same area and settings on every run.

#### Scenario: Same names from both bakers

- **WHEN** Kamikōchi is baked twice in point mode into two empty folders
- **THEN** the two folders hold files of the same names, and neither holds
  `tile-index.json`

### Requirement: Memory of the workers

The bake SHALL hold the rows and the network of one chunk at a time, whatever the number of
workers. With the default workers the peak working set of a bake SHALL be at most 120 % of its
peak with one worker, measured on this project's machine as the median of three bakes of each
of the five test areas.

#### Scenario: Peak of Tokyo

- **WHEN** Tokyo's point set is baked three times with `--workers 1` and three times with
  `--workers 8`
- **THEN** the median `process_peak_resident` with 8 workers is at most 1.2 times that with 1
