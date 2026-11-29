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
the layers baked SHALL be recorded in the set's index and report only.

#### Scenario: Header settings of a tile

- **WHEN** a tile of a set baked with a margin of 6 000 m is read
- **THEN** its header's `settings` names neither the margin nor the chunk nor `join`

### Requirement: Point set files

A point set of an area SHALL be written as `data/baked/<area>/tiles/<i>_<j>.city.parquet`
per tile, with `<i>_<j>.sources.parquet` beside it and, with `--ids`, `<i>_<j>.ids.tsv`,
and `index.json`, `NOTICE.txt` and `report.json` in `data/baked/<area>/`. A new city bake
SHALL replace these city files only; terrain files in the folder SHALL stay.

#### Scenario: Tokyo baked

- **WHEN** `citybake bake tokyo` is run with the shipped settings
- **THEN** `data/baked/tokyo/tiles/` holds 100 city files and 100 side files, named from
  `-5_-5` to `4_4`, and `data/baked/tokyo/` holds the index, the notice and the report

#### Scenario: Terrain tiles kept

- **WHEN** a set folder holds terrain tiles and `terrain.NOTICE.txt`, and its city is baked
  again
- **THEN** the terrain tiles, their notice and report and the index's terrain part are
  unchanged, and every city file is the new bake's

### Requirement: Sources of every tile feature

Each tile's `.sources.parquet` SHALL give, for every feature of the tile in file order, its
layer code, its index in the layer, the dataset of its first source and every dataset its
credited rows name, so that credits can be recomputed from the tiles alone.

#### Scenario: Side file agrees with the header

- **WHEN** a tile's side file is read
- **THEN** it has one row per feature of the tile, and the datasets it names are exactly
  those credited in the tile header's attribution line

### Requirement: Index of a set

`index.json` SHALL give, common to every part, the mode, the system, the anchor (point) or
strip (grid), the tile edge and the unit, and in its `city` part the release, the tile
header settings, the margin, the chunk size, the layers, the tool and version, the fetched
box, the largest building overhang, and per tile its i and j, file, bytes, SHA-256,
features per layer, overhang, credit line and datasets. No time.

#### Scenario: Index read

- **WHEN** the index of Tokyo's set is read
- **THEN** its city part lists 100 tiles, and each tile's bytes and SHA-256 equal those of
  its file

#### Scenario: Largest overhang

- **WHEN** the largest building overhang among a set's tiles is 377 m
- **THEN** the city part gives 377 for the set and each tile's own overhang beside it

### Requirement: One index shared with the terrain

The city bake SHALL rewrite only the common fields and the `city` part of `index.json`,
through a temporary file and a rename, keeping every other part but for the `terrain`
part's entries of the terrain tiles whose anchors it rewrote, and their credits. When the
index holds another part and its mode, anchor or strip, tile edge or unit differ from the
city bake's, the bake SHALL stop before reading any raw row, naming the field.

#### Scenario: Terrain baked first

- **WHEN** a set's index holds only a terrain part and the city of the area is baked with
  the same tiles
- **THEN** the index holds both parts, the terrain part unchanged

#### Scenario: Another tile edge beside terrain

- **WHEN** a set's index holds a terrain part for 1 000 m tiles and the city bake runs with
  500 m tiles
- **THEN** the bake exits with code 1 naming the tile edge and writes nothing

### Requirement: Grid tiles in strip folders

Grid tiles SHALL be written as `data/baked/grid/<strip>/<i>_<j>.city.parquet` with their
side files, shared by every area. Each strip folder SHALL hold one `index.json`, listing
every tile in it and the areas baked into it, and one `NOTICE.txt` built from all its
tiles; the report of a run goes to `data/baked/grid/<area>.report.json`.

#### Scenario: Two areas in one strip

- **WHEN** two areas in strip 135 are baked in grid mode one after the other
- **THEN** `data/baked/grid/135/index.json` lists the tiles of both and names both areas

### Requirement: Grid tiles the same from every area

A grid tile baked for any area SHALL have the same bytes once its strip folder holds the
same tiles. A bake that gives a tile already in its strip folder other bytes, after the seams
of both are completed over the strip's tiles, SHALL stop before moving anything into place,
naming the tile and both SHA-256. A bake whose release, tile header settings, layers, tile
edge or tool version differ from the strip's index SHALL be refused before reading any raw
row.

#### Scenario: Same tiles from two areas

- **WHEN** the 6 × 6 km area around a test area's anchor and a diamond-shaped polygon area
  inside it are baked in grid mode with 1 000 m tiles from the test area's fetch, each into
  its own output folder
- **THEN** every tile of the diamond has the same bytes before its footer as the larger
  area's tile of the same strip, i and j, and its header differs at most in `cut_anchors` and
  `anchorless_rows` at cut ends whose line leaves the diamond's tiles

#### Scenario: Two areas in either order

- **WHEN** two overlapping areas are baked in grid mode into one output folder, once in one
  order and once in the other
- **THEN** both folders hold the same tiles with the same SHA-256

#### Scenario: Another release refused

- **WHEN** strip 139 holds tiles of release `2026-11-18.0` and an area is baked there from
  another release
- **THEN** the bake exits with code 1 naming the strip, both releases and the folder, and
  writes nothing

### Requirement: No partial set

A bake SHALL write its tiles, side files, notice and report into a partial folder and move
them into place, replacing the previous city files and then the index's city part, only
when every chunk is done. A failed bake SHALL leave the set or strip folder as it was and
no partial folder behind; no bake SHALL remove a file of another part.

#### Scenario: Failure in a chunk

- **WHEN** the bake of an area fails in its third chunk
- **THEN** the command exits with code 1, `data/baked/<area>/` holds the files of the
  previous bake unchanged, and no partial folder is left

### Requirement: Size warning

Before any network access of a fetch and before a bake reads any raw row, the command SHALL
print to standard error, for each area, one line `citybake: warning:` with the area's km²,
the tiles and chunks, the estimated memory per chunk and time, and the distortion at the
farthest edge, and SHALL then continue. No area SHALL be refused for its size.

#### Scenario: Warning for Tokyo

- **WHEN** `citybake bake tokyo` runs with the shipped settings
- **THEN** standard error holds a warning with 100.0 km², 100 tiles in 4 chunks, about
  0.37 GB per chunk and about 74 s, both marked as estimates, and 0.03 cm per km at 5.0 km
  from the central meridian, and the bake goes on

#### Scenario: Large area goes on

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched or baked
- **THEN** the warning gives 10 000 tiles in 169 chunks and 3.1 cm per km at 50.0 km, and
  the command goes on

### Requirement: Estimates in the warning

The estimates SHALL come from the densest test area's measured bake, named in the line:
per km² of a chunk's tiles 6.29 MB and 0.146 s for every layer but segments, per km² of a
chunk's tiles widened by the margin 1.79 MB and 0.123 s for segments (Osaka, 100 km²: the
bake of 2026-11-24, 26.9 s, 0.68 GB in Python and 0.13 GB in Arrow; its segment layer
alone on 2026-11-25, 12.3 s and 0.18 GB).

#### Scenario: Estimate of a chunk

- **WHEN** the chunk is 8 tiles of 1 000 m and the margin 3 000 m
- **THEN** the memory estimate is 6.29 MB times 64 km² plus 1.79 MB times 196 km², about
  0.75 GB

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
  `data/baked/`, is checked by `pytest`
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

### Requirement: Chunks in parallel processes

`citybake bake --workers N` SHALL bake up to N chunks at once in separate processes, one
chunk per process at a time, and SHALL take their results in baking order; without the
flag N is 1 and the bake runs in one process. The number of workers SHALL NOT change any
byte of any file the bake writes but the report's run figures.

#### Scenario: Same set with four workers

- **WHEN** Tokyo's point set is baked with `--workers 1` and with `--workers 4`
- **THEN** every tile, side file, the index and the notice have the same SHA-256 in both
  sets, and the reports are equal once their run times and memory figures are left out

#### Scenario: A worker fails

- **WHEN** the bake of one chunk fails in a worker
- **THEN** the command exits with code 1 naming the chunk, the other workers are stopped,
  and the set is left as it was before the bake

### Requirement: Seams completed after the chunks

After the last chunk, the bake SHALL give every cut end that needs an anchor its anchor on
the line through its own tiles and the tiles already in the output folder, from what the
chunks return of their pieces and the segment layers of those other tiles alone. A tile
whose anchors change SHALL get only its header rewritten, the bytes before its footer kept,
and its index entry updated; another bake's tile goes through the partial folder.

#### Scenario: Tile corrected at a chunk border

- **WHEN** a chunk writes a tile whose deck leaves the chunk off the ground and lands in the
  next chunk
- **THEN** after the last chunk the tile's header holds the landing, its bytes before the
  footer are those the chunk wrote, and the index gives its new size and SHA-256

#### Scenario: Neighbour area completes a seam

- **WHEN** an area is baked into a strip folder beside another area's tiles, and a viaduct of
  the other area's edge tile is cut off the ground at their common border
- **THEN** that tile's header is rewritten with the viaduct's anchor in the new area's tiles,
  the strip's index gives its new size and SHA-256, and a failed bake leaves it as it was

### Requirement: Terrain of the strip brought up to date

As its last step in grid mode, the city bake SHALL rewrite only the header of every terrain
tile of the strip beside a city tile it wrote or rewrote that no longer answers that city
tile's anchors, through the partial folder: each anchor's four points kept where the header
holds them, else taken with their sources from the strip's terrain tile holding them, else
as not baked (source −1). The bake SHALL never stop for an anchor's terrain.

#### Scenario: Terrain of a neighbour brought up to date

- **WHEN** an area is baked with its terrain into a strip, and then the city alone of an area
  beside it, whose seams give the first area's edge tile a deck's anchor in a tile without
  terrain
- **THEN** the first area's terrain tile beside that city tile answers its anchors again,
  that anchor's four points of source −1 and the others' from the first area's terrain, only
  its header has changed, and the strip index's terrain part gives its new SHA-256

### Requirement: Terrain part after the city bake

For each terrain tile whose anchors the city bake rewrote, the strip index's `terrain` part
SHALL give its new size, SHA-256 and credit line; when the tile lists a source more, that
source SHALL join the tile's point counts with 0, and the part's credit line and
`terrain.NOTICE.txt` SHALL be rebuilt from every terrain tile's sources.

#### Scenario: Source added by an anchor

- **WHEN** the city bake gives a terrain tile an anchor whose points come from another
  area's terrain tile with a source the tile did not list
- **THEN** the tile lists that source with `points` 0, the terrain part's credit line and
  the strip's terrain notice credit it, and the tile's entry counts it with 0 points
