## ADDED Requirements

### Requirement: Tile files

A tile file SHALL be a city file holding one tile. Its header SHALL hold a `tile` object:
`mode` (`point` or `grid`), `strip` (an integer, grid mode only), `size_m` (the tile edge
in metres), `i` and `j` (integers) and `corner` (the tile's south-west corner in units: i
and j times the edge). Coordinates SHALL be counted from the system's origin as in every
city file, so that a reader places a tile by its coordinates alone.

#### Scenario: Tile header read

- **WHEN** the point-mode tile (−2, 3) of 1 000 m written with a unit of 0.1 m is read
- **THEN** its header holds `tile.mode` `point`, `tile.size_m` 1000, `tile.i` −2,
  `tile.j` 3 and `tile.corner` [−20000, 30000]

#### Scenario: Grid tile header read

- **WHEN** a grid-mode tile of strip 139 is read
- **THEN** its header holds `tile.mode` `grid` and `tile.strip` 139, and its system
  fields give the central meridian 139.5° and an origin on the equator

#### Scenario: Coordinates from the origin

- **WHEN** a vertex lies at the south-west corner of tile (−2, 3) of 1 000 m
- **THEN** it is stored as (−20000, 30000), not as (0, 0)

### Requirement: One block per tile file

A tile file SHALL hold one block, index 0, that is the tile: `block_m` SHALL be the tile
edge, `block_min` [i, j], `blocks_x` 1 and `extent_m` the tile's square in metres, and the
file SHALL have no whole-map block. Every feature of the tile SHALL be in block 0, a
building reaching past the tile included.

#### Scenario: Building wider than the tile

- **WHEN** a tile holds a building wider than the tile
- **THEN** the building is in block 0

### Requirement: Tile header independent of the area

A tile file's header SHALL hold nothing that depends on the area it was baked for: no
`area` field, and as `box` the smallest box in degrees that holds the tile's four corners,
computed with the inverse of the file's system.

#### Scenario: Same header from two areas

- **WHEN** the same grid tile is written while tiling two different areas of the same
  release with the same settings and tool
- **THEN** the two headers are equal

### Requirement: Tile header checked

A reader SHALL refuse a tile file whose `tile.mode` is neither `point` nor `grid`, whose
grid tile has no integer `strip`, whose edge is not a whole number of units, or whose
`corner` is not i and j times the edge in units.

#### Scenario: Corner that disagrees

- **WHEN** a tile file's header gives `i` 2 and a corner x other than twice the edge in
  units
- **THEN** both readers fail with their format error

### Requirement: Line piece columns

The segment, water line and wall layers (codes 2, 4 and 7) MAY add four columns:
`line_key` (INT64, logical unsigned INT 64), `piece_start_dm` (INT32, logical unsigned
INT 32), `cut_start` and `cut_end` (INT32, logical unsigned INT 8). A tile file SHALL hold
all four in every line layer it has; a line layer without them SHALL be read as lines that
were not cut.

#### Scenario: Area file without the columns

- **WHEN** a file baked for one area holds segments without these columns
- **THEN** both readers read every segment as a line that was not cut

#### Scenario: Columns in a tile

- **WHEN** a tile file holds water lines
- **THEN** its water line rows carry all four columns

### Requirement: Meaning of the line piece columns

`line_key` and `piece_start_dm` SHALL be null on a line that was not cut, and set on every
piece of a cut line: the line's key and the distance of the piece's first vertex from the
line's start in decimetres. `cut_start` and `cut_end` SHALL code what ends at the piece's
first and last vertex: 0 the line's own end, 1 a cut at an added point, 2 a cut at a
vertex of the line.

#### Scenario: Piece read back

- **WHEN** a road piece with key 15387582661660835866, distance 5 000 dm, cut start 1 and
  cut end 0 is written and read
- **THEN** both readers return exactly those four values

#### Scenario: Uncut line in a tile read back

- **WHEN** a wall in a tile file that was not cut is read
- **THEN** both readers return a null key, a null distance and both cut codes 0

### Requirement: Line pieces checked by the readers

A reader SHALL refuse a row in which exactly one of `line_key` and `piece_start_dm` is
null, and SHALL read `line_key` as an unsigned 64-bit integer without passing it through
floating point.

#### Scenario: Key without a distance

- **WHEN** a row holds a key and a null distance
- **THEN** both readers fail with their format error naming the row group

#### Scenario: Key above 2^63

- **WHEN** a piece's key is 18351268143890333129
- **THEN** both readers return exactly that integer

### Requirement: Spans of one vertex at a cut end

A span whose first and last vertex are the same SHALL lie at a cut end of code 2 and SHALL
mean that a span of its kind and value begins or ends exactly at that vertex: inside the
piece when the piece also holds a longer span of that kind and value reaching the vertex,
otherwise in the neighbouring tile. Readers SHALL return it like any span.

#### Scenario: Tunnel beginning on the border

- **WHEN** a piece ends at a cut of code 2 and holds a tunnel span of its last vertex
  alone and no longer tunnel span reaching that vertex
- **THEN** the tunnel begins exactly at that vertex, in the neighbouring tile

### Requirement: Border edges of polygons in tile files

In a tile file, an edge of a polygon of the water, green or land use layers whose two ends
lie on the same border line of the tile (x equal to the corner's x or to it plus the edge
in units, or y likewise) SHALL be the tile's border, not a shore or an outline. No column
marks it.

#### Scenario: Border edge found

- **WHEN** a reader finds an edge of a water polygon with both ends on the tile's east
  border line
- **THEN** it takes the edge for the tile's border

### Requirement: Line pieces in the dump

The dump SHALL print the four line piece columns like other layer columns, as `attr`
lines in name order, a null as `null`.

#### Scenario: Piece in the dump

- **WHEN** a piece with key 4099652992400148496, distance 5 000 dm, cut start 1 and cut
  end 0 is dumped
- **THEN** its lines include `attr cut_end 0`, `attr cut_start 1`,
  `attr line_key 4099652992400148496` and `attr piece_start_dm 5000`

#### Scenario: Uncut line in a tile dumped

- **WHEN** a line of a tile file that was not cut is dumped
- **THEN** its lines include `attr line_key null` and `attr piece_start_dm null`

## MODIFIED Requirements

### Requirement: Water lines are line parts

The water line layer (code 4) SHALL store its lines as parts of role 0 and its kind code
in the common column `kind`; it adds no column of its own besides the four line piece
columns. The water polygon layer (code 3) SHALL store `kind` 0.

#### Scenario: Water dump

- **WHEN** a canal line of a file without the line piece columns is dumped
- **THEN** its feature line ends with `kind 3` and it has no `attr` lines

#### Scenario: Water line in a tile dumped

- **WHEN** a canal line of a tile file is dumped
- **THEN** its feature line ends with `kind 3` and its only `attr` lines are the four line
  piece columns

### Requirement: Dump values

In the dump a number that is an integer below 2^53 in absolute value SHALL be written in
decimal; any other number as `f64:` and the 16 lower-case hexadecimal digits of its IEEE
754 binary64 bits, most significant first; a string as a JSON string escaping only `"`,
`\` and characters below U+0020 (`\b \f \n \r \t`, others `\u00xx`); and `true`,
`false`, `null` as such. The column `line_key` SHALL be written in decimal at any size.

#### Scenario: Float in the header

- **WHEN** the header holds `unit_m` 0.1
- **THEN** the dump holds the line `header unit_m f64:3fb999999999999a`

#### Scenario: Key in the dump

- **WHEN** a piece's key is 18351268143890333129
- **THEN** the dump holds the line `attr line_key 18351268143890333129`, not an `f64:`
  value
