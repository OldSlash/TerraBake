## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Same plane as the city file

**Reason**: There is no local plane any more; a terrain file and a city file belong
together when they share a coordinate system and an extent.

**Migration**: Readers compare `system` and `extent_m` ("Same system as the city file").
Every terrain file is baked again.

## ADDED Requirements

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
