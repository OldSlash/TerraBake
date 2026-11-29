# terrain-file-format Specification

## Purpose

Defines the terrain file: a grid of ground heights for one area on the same local plane
as its city file, readable on its own and from its description alone.

## Requirements

### Requirement: One terrain file per area, beside its city file

A terrain file SHALL be one Parquet file: `<area>.terrain.parquet` for an area or a joined
set, beside `<area>.city.parquet`, or `<i>_<j>.terrain.parquet` for one tile of a set,
beside the city tile `<i>_<j>.city.parquet`. Its header SHALL be one JSON object under the
key `cityterrain` in the file's key-value metadata, with `format` `cityterrain` and
`format_version` 0. It SHALL hold no map features.

#### Scenario: Header read

- **WHEN** a terrain file is read
- **THEN** its header has `format` `cityterrain` and `format_version` 0

#### Scenario: Tile file named

- **WHEN** the terrain of the point-mode tile (−2, 3) of a set is written
- **THEN** it is the file `-2_3.terrain.parquet` in the set's folder, beside
  `-2_3.city.parquet`

### Requirement: A regular grid of points

The header SHALL hold `cell_m`, `first_point` (the integers i₀ and j₀), `points_x` and
`points_y`. Point (i, j) SHALL lie at x = i · `cell_m` and y = j · `cell_m` metres from
the origin of the file's system, for i₀ ≤ i < i₀ + `points_x` and j₀ ≤ j < j₀ + `points_y`,
with i₀ = ⌊west / `cell_m`⌋, j₀ = ⌊south / `cell_m`⌋ of `extent_m`, and the last points
SHALL lie on or beyond its east and north edges.

#### Scenario: Grid over a 10 km box

- **WHEN** an area of 10 × 10 km around its anchor is baked at a spacing of 5 m
- **THEN** `first_point` is [−1000, −1000], `points_x` and `points_y` are 2 001, and the
  last point of a row lies at x = 5 000 m

### Requirement: Heights in units

The header SHALL hold `height_unit_m`. A point's height in metres SHALL be its stored
integer times `height_unit_m`, above the vertical datum its source names.

#### Scenario: Height read back

- **WHEN** a point of 812.34 m is written at a unit of 0.1 m
- **THEN** both readers return 8 123 units for it

### Requirement: Blocks of points

The grid SHALL be split into square blocks of `block_m` metres, a whole multiple of
`cell_m`, counted from the system's origin: with k = `block_m` / `cell_m`, block (b, c)
holds the grid's points with ⌊i / k⌋ = b and ⌊j / k⌋ = c. With `block_min` = (b₀, c₀), the
grid's south-west block, its number SHALL be (c − c₀) · `blocks_x` + (b − b₀). Each block
SHALL be one row and one row group, in increasing block number. A terrain tile file SHALL
hold one block instead.

#### Scenario: Last block narrower

- **WHEN** the grid's i runs from −1 000 to 1 000 and k is 400
- **THEN** the block columns run from −3 to 2, the first holding 200 points across and the
  last 201

#### Scenario: Tile file not split

- **WHEN** a terrain tile of 1 000 m at 5 m is written
- **THEN** it has one row group, although its east column lies at a whole multiple of the
  tile edge

### Requirement: Heights stored row-wise as differences

Each row SHALL hold `block` (its number) and `heights`, the block's points from south to
north and in each row from west to east. The first value SHALL be the first point's
height; each other first value of a row SHALL be the difference from the first point of
the row before; every other value SHALL be the difference from the point to its west.

#### Scenario: Decoding a block

- **WHEN** a block of 2 × 2 points holds `heights` [100, 2, 5, -1]
- **THEN** its points read 100 and 102 in the south row and 105 and 104 in the north row

### Requirement: Source of every point

Each row SHALL hold `sources`, one integer per point in the order of `heights`: the
position plus one of the point's source in the header's `sources` list, or 0 for a point
no source covered. A point of source 0 SHALL have height 0.

#### Scenario: Point over the sea

- **WHEN** a point lies where the provider has no data
- **THEN** its source is 0 and its height is 0

### Requirement: Sources and credits in the header

The header SHALL hold `sources`, each with `key`, `name`, `producer`, `kind`
(`bare-earth` or `surface`), `resolution_m`, `datum`, `licence`, `credit` and `points`
(its count of grid points), and `attribution`, the credit line of the sources used. The
sources used SHALL be those of the grid points and of the anchor points; a source that only
anchor points use SHALL be listed with `points` 0.

#### Scenario: Point counts add up

- **WHEN** a terrain file is read
- **THEN** the `points` of its sources plus the points of source 0 equal
  `points_x` · `points_y`

#### Scenario: Anchor from another source

- **WHEN** a terrain tile's grid points all come from one source and an anchor in a
  neighbouring tile lies where only a coarser source has data
- **THEN** the header lists both sources, the coarser with `points` 0, and the attribution
  credits both

### Requirement: Provenance in the header

The header SHALL hold `provider` (its name, its version where it states one, and the date
of the fetch), `tool` (name and version), `settings` (the grid settings used) and
`row_groups` (each block's byte range and the CRC-32 of its data pages).

#### Scenario: Damaged block found

- **WHEN** one byte inside a block's data pages is changed
- **THEN** both readers reject the file with their format error naming that block

### Requirement: Damaged terrain files rejected

A reader SHALL check the Parquet footer, the header, every block's point count against
the grid and every source index against the header before returning anything, and SHALL
reject a file that fails any check with its format error and nothing else.

#### Scenario: Source index out of range

- **WHEN** a point's source is larger than the number of sources in the header
- **THEN** the reader raises its format error naming the block

### Requirement: Canonical dump of a terrain file

The canonical dump of a terrain file SHALL print the header fields in a fixed order and,
per block, its number, its points across and up, the smallest, largest and summed height
in units, the CRC-32 of its decoded heights as 32-bit little-endian integers, and its
point count per source.

#### Scenario: Same dump from both readers

- **WHEN** a terrain file is dumped by each reader
- **THEN** the two outputs are equal byte for byte

### Requirement: Same system as the city file

The header SHALL hold `system` and `extent_m` as the city file of the same area holds
them, and `box`, the box its tiles were fetched for. A reader SHALL tell that a terrain
file and a city file belong together by comparing `system` and `extent_m`.

#### Scenario: Files of one area

- **WHEN** the city file and the terrain file of Tokyo are read
- **THEN** their `system` and `extent_m` are equal

#### Scenario: Files of two areas

- **WHEN** the city file of Tokyo and the terrain file of Osaka are read
- **THEN** their `system` objects differ

### Requirement: Terrain tile files

A terrain tile file SHALL hold the ground of one tile of a set. Its header SHALL hold
`system` as the set's city tiles hold it; a `tile` object with `mode` (`point` or
`grid`), `strip` (an integer, grid mode only), `size_m` (the tile edge in metres), `i` and
`j` as its city tile's; and `extent_m`, the tile's square [i · n, j · n, (i + 1) · n,
(j + 1) · n] in metres from the system's origin, n being the tile edge.

#### Scenario: Tile header read

- **WHEN** the terrain of the point-mode tile (−2, 3) of 1 000 m is read
- **THEN** its header holds `tile.mode` `point`, `tile.size_m` 1000, `tile.i` −2,
  `tile.j` 3 and `extent_m` [−2000, 3000, −1000, 4000]

#### Scenario: Grid tile header read

- **WHEN** the terrain of a grid-mode tile of strip 137 is read
- **THEN** its header holds `tile.mode` `grid` and `tile.strip` 137, and its `system`
  gives the central meridian 137.5° and an origin on the equator

### Requirement: Grid of a terrain tile

The grid of a terrain tile SHALL cover its closed square: `cell_m` SHALL divide the tile
edge n, `first_point` SHALL be (i · n / `cell_m`, j · n / `cell_m`), and `points_x` and
`points_y` SHALL be n / `cell_m` + 1, so that the grid's outer columns and rows lie on the
tile's four borders and a border's points are held by both tiles that share it.

#### Scenario: Tile of 1 km at 5 m

- **WHEN** the terrain of the point-mode tile (−2, 3) of 1 000 m is written at 5 m
- **THEN** its `first_point` is [−400, 600] and its grid holds 201 × 201 points

#### Scenario: Border held twice

- **WHEN** the tiles (0, 0) and (1, 0) of 1 000 m at 5 m are read
- **THEN** the east column of the first and the west column of the second are both the
  points at x = 1 000 m, with indices i = 200 and j from 0 to 200

### Requirement: One block per terrain tile file

A terrain tile file SHALL hold one block, number 0, with every point of its grid:
`block_m` SHALL be the tile edge, `blocks_x` 1 and `block_min` the tile's (i, j). Its one
row SHALL hold the block's heights and sources as "Heights stored row-wise as differences"
and "Source of every point" describe.

#### Scenario: Whole tile in one block

- **WHEN** a terrain tile of 1 000 m at 5 m is read
- **THEN** its block 0 holds 201 × 201 heights and as many sources

### Requirement: Terrain tile header independent of the area

A terrain tile file's header SHALL hold nothing that depends on the area it was baked
for: no `area` field, and as `box` the smallest box in degrees holding the tile's four
corners, computed with the inverse of its system. Its `sources` and `attribution` SHALL be
those of the tile's own points.

#### Scenario: Same header from two areas

- **WHEN** the same grid tile is baked for two areas from the same elevation tiles, the
  same provider version and fetch date, the same settings and the same tool
- **THEN** the two headers are equal

### Requirement: Terrain tile header checked

A reader SHALL refuse a terrain tile file whose `tile.mode` is neither `point` nor `grid`,
whose grid tile has no integer `strip`, whose `cell_m` does not divide `tile.size_m`, or
whose `first_point`, `points_x`, `points_y`, `extent_m` or block fields are not those of
its tile.

#### Scenario: First point that disagrees

- **WHEN** a terrain tile's header gives `tile.i` 2 and a `first_point` other than
  2 · `tile.size_m` / `cell_m`
- **THEN** both readers fail with their format error

### Requirement: Terrain tile belongs to its city tile

A reader SHALL tell that a terrain tile lies under a city tile by comparing their
`system` objects and their `tile` fields `mode`, `strip`, `size_m`, `i` and `j`; the
tile's corner in the city tile's units is not compared, since a terrain file has no
coordinate unit.

#### Scenario: Tile of the same place

- **WHEN** the city tile and the terrain tile (3, −1) of one set are read
- **THEN** their `system` objects and those five fields are equal

#### Scenario: Neighbouring tile

- **WHEN** the city tile (3, −1) and the terrain tile (4, −1) of one set are compared
- **THEN** they differ in `tile.i`

### Requirement: Joined terrain file

A joined terrain file SHALL be an area's terrain file in the format of this specification:
one grid in the set's system over the `extent_m` of the set's joined city file, with the
blocks of "Blocks of points", `block_m` a whole multiple of the tile edge. Its header SHALL
hold the set's `tile_grid` (mode, strip, tile edge) as the joined city file holds it, and
no `tile` object.

#### Scenario: Joined file read

- **WHEN** the joined terrain file of a point set of 1 000 m tiles is read
- **THEN** its header has `tile_grid` with mode `point` and edge 1 000 m and no `tile`
  object, its `system` is the set's, and its blocks are counted from the system's origin

#### Scenario: Block edge across tiles

- **WHEN** a set of 1 000 m tiles is joined with a terrain `block_m` of 1 500 m
- **THEN** the join exits with code 1 and names `block_m` and the tile edge

### Requirement: Grid points around the anchors of the city tile

A terrain tile whose city tile's `cut_anchors` holds an anchor (a distance of 0 or more)
SHALL hold `anchor_heights` and `anchor_sources`, four integers each per such anchor in the
order of `cut_anchors`: the heights in height units and the sources, as `sources` rows hold
them, of the grid points (i, j), (i + 1, j), (i, j + 1) and (i + 1, j + 1), i and j being
the anchor's x and y in metres divided by `cell_m` and rounded down. Without such an anchor
the tile SHALL hold neither field.

#### Scenario: Anchor in the neighbouring tile

- **WHEN** a city tile's piece is cut off the ground and its anchor beyond lies at x =
  1 012.3 m, y = 487.6 m, in the tile east of it, with grid points every 5 m
- **THEN** the terrain tile beside the city tile holds the heights and sources of the grid
  points (202, 97), (203, 97), (202, 98) and (203, 98), equal to those of the same points in
  the east terrain tile

#### Scenario: No anchor beyond

- **WHEN** a city tile's only cut end off the ground holds −1, 0, 0
- **THEN** its terrain tile holds neither field

### Requirement: Anchor without known ground

An anchor where no terrain is baked SHALL hold the source −1 and the height 0 for its four
points, and SHALL be read as no anchor beyond. A point of source 0 SHALL stay a point the
provider has no data for, of height 0, as on the grid.

#### Scenario: Anchor where no terrain is known

- **WHEN** a terrain tile's anchor holds the heights 0, 0, 0, 0 and the sources −1, −1, −1, −1
- **THEN** a reader takes its cut end as one without an anchor beyond, as for −1, 0, 0

#### Scenario: Anchor over the sea

- **WHEN** a terrain tile's anchor holds the heights 0, 0, 0, 0 and the sources 0, 0, 0, 0
- **THEN** a reader takes the anchor's ground height as 0 m

### Requirement: Cells of the anchors

A terrain tile holding `anchor_heights` SHALL also hold `anchor_cells`, two integers per
anchor in the same order: the i and j of the grid point (i, j) of its four, so that a reader
of the tile pair can tell which anchors the terrain tile answers.

#### Scenario: Cell of an anchor

- **WHEN** an anchor lies at x = 1 012.3 m, y = 487.6 m with grid points every 5 m
- **THEN** its two integers in `anchor_cells` are 202 and 97

### Requirement: Anchor points checked by the readers

A reader SHALL refuse a terrain file holding some but not all of `anchor_cells`,
`anchor_heights` and `anchor_sources`, heights and sources of different lengths or of a
length that is not a multiple of four, cells not two per anchor, a source above the number
of the header's sources or below −1, −1 for some but not all four points of an anchor, and a
point of source 0 or −1 whose height is not 0.

#### Scenario: Not baked for one point only

- **WHEN** a terrain tile's anchor holds the sources −1, −1, 0, −1
- **THEN** both readers fail with their format error naming `anchor_sources`

#### Scenario: Heights without sources

- **WHEN** a terrain tile holds `anchor_cells` and `anchor_heights` with eight integers and
  no `anchor_sources`
- **THEN** both readers fail with their format error naming `anchor_sources`

#### Scenario: Anchor points in the dump

- **WHEN** a terrain tile with one anchor is dumped
- **THEN** its header lines hold `anchor_cells.0` and `anchor_cells.1`, `anchor_heights.0`
  to `anchor_heights.3` and `anchor_sources.0` to `anchor_sources.3` with their values

### Requirement: Anchor points of the joined terrain file

A joined terrain file SHALL hold `anchor_cells`, `anchor_heights` and `anchor_sources` for
the anchors of its joined city file's `cut_anchors`, in that order, each anchor with the
values of the terrain tile beside the tile piece whose cut end it is.

#### Scenario: Viaduct leaving the set

- **WHEN** the joined city file of a set holds one cut end off the ground, at the east
  border, with an anchor 2.4 km beyond it
- **THEN** the joined terrain file holds the cell and the four heights and sources of that
  anchor, equal to those of the east terrain tile
