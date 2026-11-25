# terrain-file-format Specification

## Purpose

Defines the terrain file: a grid of ground heights for one area on the same local plane
as its city file, readable on its own and from its description alone.

## Requirements

### Requirement: One terrain file per area, beside its city file

A terrain file SHALL be one Parquet file named `<area>.terrain.parquet`. Its header SHALL
be one JSON object under the key `cityterrain` in the file's key-value metadata, with
`format` `cityterrain` and `format_version` 0. It SHALL hold no map features.

#### Scenario: Header read

- **WHEN** a terrain file is read
- **THEN** its header has `format` `cityterrain` and `format_version` 0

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
SHALL be one row and one row group, in increasing block number.

#### Scenario: Last block narrower

- **WHEN** the grid's i runs from −1 000 to 1 000 and k is 400
- **THEN** the block columns run from −3 to 2, the first holding 200 points across and the
  last 201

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
(its point count), and `attribution`, the credit line of the sources used.

#### Scenario: Point counts add up

- **WHEN** a terrain file is read
- **THEN** the `points` of its sources plus the points of source 0 equal
  `points_x` · `points_y`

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
