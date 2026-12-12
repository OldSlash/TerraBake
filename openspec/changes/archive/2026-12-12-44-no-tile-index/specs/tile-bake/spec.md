# Spec Delta

## ADDED Requirements

### Requirement: What a set was baked with

A point set's folder and the grid folder SHALL each hold one `set.json` giving the mode,
the system and anchor (point), the tile edge and unit, and in its `city` part the datasets
credited and, for a point set, the release, the tile header settings, the layers and the
tool, for the grid the releases of its tiles. It SHALL list no tile and no area, and hold
no time.

#### Scenario: Tokyo's set
- **WHEN** Tokyo's 1 000 m point set has been baked
- **THEN** its `set.json` holds the fields above, and neither it nor any other file of the
  set lists the tiles

#### Scenario: A larger set
- **WHEN** two sets baked with the same settings hold 36 and 100 tiles of the same
  datasets
- **THEN** their `set.json` files differ only in the anchor and the system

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

## MODIFIED Requirements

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

- **WHEN** `citybake bake tokyo` is run with the shipped settings
- **THEN** `data/baked/tokyo/tiles/` holds 100 city files and 100 side files, named from
  `-5_-5` to `4_4`, and `data/baked/tokyo/` holds `set.json`, the notice and the report

#### Scenario: Terrain tiles kept

- **WHEN** a set folder holds terrain tiles and `terrain.NOTICE.txt`, and its city is
  baked again
- **THEN** the terrain tiles, their notice and report and the terrain part of `set.json`
  are unchanged, and every city file is the new bake's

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

### Requirement: Chunks in parallel processes

`citybake bake --workers N` SHALL bake up to N chunks at once in separate processes, one
chunk per process at a time, and SHALL take their results in baking order; without the
flag N is 1 and the bake runs in one process. The number of workers SHALL NOT change any
byte of any file the bake writes but the report's run figures.

#### Scenario: Same set with four workers

- **WHEN** Tokyo's point set is baked with `--workers 1` and with `--workers 4`
- **THEN** every tile, side file, `set.json` and the notice have the same SHA-256 in both
  sets, and the reports are equal once their run times and memory figures are left out

#### Scenario: A worker fails

- **WHEN** the bake of one chunk fails in a worker
- **THEN** the command exits with code 1 naming the chunk, the other workers are stopped,
  and the set is left as it was before the bake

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

## REMOVED Requirements

### Requirement: Grid tiles the same from every area

**Reason**: Tiles of the grid may come from different releases, settings and tool
versions, so only tiles of the same inputs are compared.

**Migration**: See 'Grid tiles of the same inputs have the same bytes' and 'Grid tiles
replaced by a new bake'.

### Requirement: Index of a set

**Reason**: A list of every tile grows with the map and nothing needs it.

**Migration**: Read the tile files; what they were baked with is in `set.json`.

### Requirement: One index shared with the terrain

**Reason**: There is no index.

**Migration**: The city bake and the terrain bake each rewrite only their own part of
`set.json`.
