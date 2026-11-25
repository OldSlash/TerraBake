## ADDED Requirements

### Requirement: Extent of a tile file

A tile file's `extent_m` SHALL be its tile's square in metres from the system's origin:
[i·n, j·n, (i+1)·n, (j+1)·n] for edge n, whatever features reach past it. A reader SHALL
refuse a tile file whose `extent_m` is not that square.

#### Scenario: Extent of a tile

- **WHEN** the point-mode tile (−2, 3) of 1 000 m is read
- **THEN** its `extent_m` is [−2000, 3000, −1000, 4000]

#### Scenario: Extent that disagrees

- **WHEN** a tile file's header gives tile (0, 0) of 1 000 m and `extent_m`
  [0, 0, 2000, 1000]
- **THEN** both readers fail with their format error

### Requirement: Joined files

A file joined from tiles SHALL hold no `tile` object and SHALL hold `tile_grid`: `mode`
(`point` or `grid`), `strip` (an integer, grid mode only) and `size_m` (the tile edge in
metres, a whole number of units). Its `extent_m` SHALL lie on tile borders and its
`block_m` SHALL be a whole number of tile edges.

#### Scenario: Joined header read

- **WHEN** the joined file of Tokyo's 1 000 m point set is read
- **THEN** its header holds `tile_grid.mode` `point` and `tile_grid.size_m` 1000, no
  `tile`, and `extent_m` [−5000, −5000, 5000, 5000]

### Requirement: Joined header checked

A reader SHALL refuse a file that holds both `tile` and `tile_grid`, a `tile_grid` whose
mode is neither `point` nor `grid`, a grid one without an integer `strip`, an edge that is
not a whole number of units, an `extent_m` off the tile borders, or a `block_m` that is not
a whole number of tile edges.

#### Scenario: Both objects

- **WHEN** a header holds a `tile` object and a `tile_grid` object
- **THEN** both readers fail with their format error

#### Scenario: Blocks across tiles

- **WHEN** a joined file's `tile_grid.size_m` is 1500 and its `block_m` 2000
- **THEN** both readers fail with their format error

### Requirement: Border edges of polygons in joined files

In a joined file, an edge of a polygon of the water, green or land use layers whose two
ends lie on the same tile grid line (x or y a whole multiple of the tile edge in units)
SHALL be the border of the set, not a shore or an outline. No column marks it.

#### Scenario: Forest at the set's border

- **WHEN** a reader finds an edge of a forest polygon of a joined file with both ends at
  x = 50000 and a tile edge of 10 000 units
- **THEN** it takes the edge for the set's border

### Requirement: Line pieces in joined files

A joined file SHALL hold the four line piece columns in every line layer it has: a line
joined at every cut, or never cut, with a null key and distance and both cut codes 0; a
line still cut at the set's border with its key, the distance of its first vertex and its
cut codes.

#### Scenario: Line cut at the set's border

- **WHEN** a road of a joined file leaves the set at its east border
- **THEN** both readers return its key, its distance and `cut_end` 1 or 2

#### Scenario: Line joined at every cut

- **WHEN** a road that crossed two inner borders is read from a joined file
- **THEN** both readers return a null key and distance and both cut codes 0

## MODIFIED Requirements

### Requirement: Meaning of the line piece columns

`line_key` and `piece_start_dm` SHALL be null on a line that was not cut, and set on every
piece of a cut line: the line's key and the position of the piece's first vertex along
the line before simplification and rounding, from the line's start, in decimetres.
`cut_start` and `cut_end` SHALL code what ends at the piece's first and last vertex: 0 the
line's own end, 1 a cut at an added point, 2 a cut at a vertex of the line.

#### Scenario: Piece read back

- **WHEN** a road piece with key 15387582661660835866, distance 5 000 dm, cut start 1 and
  cut end 0 is written and read
- **THEN** both readers return exactly those four values

#### Scenario: Uncut line in a tile read back

- **WHEN** a wall in a tile file that was not cut is read
- **THEN** both readers return a null key, a null distance and both cut codes 0
