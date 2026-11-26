## MODIFIED Requirements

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

## ADDED Requirements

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
