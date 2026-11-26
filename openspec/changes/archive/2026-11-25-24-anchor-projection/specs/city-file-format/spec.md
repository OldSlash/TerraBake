## MODIFIED Requirements

### Requirement: Header facts

Every city file SHALL state: the format name and format version, starting at 0; the
coordinate unit in metres; the block edge in metres and the block grid; the coordinate
system; the area's extent in metres; the box the data was fetched for, in degrees; the
Overture release; the data licence `ODbL-1.0`; the attribution line; the tool name and
version; and the bake settings used.

#### Scenario: Header read

- **WHEN** any city file is read
- **THEN** every fact listed above is present in its header with its value

### Requirement: Units come from the file

A reader SHALL take the coordinate unit, the block edge, the block grid and the
coordinate system from the file's header and SHALL NOT assume default values.

#### Scenario: Unusual unit

- **WHEN** a file written with a unit of 0.25 m is read
- **THEN** coordinates convert to metres with 0.25, and to degrees only through the system
  the header names

### Requirement: Header fields of place and units

The header SHALL hold `format` (string, `citymap`), `format_version` (integer, 0),
`unit_m` and `block_m` (numbers, metres), `system` (object, see "Coordinate system of the
file"), `extent_m` (west, south, east, north of the area in metres from the system's
origin), `box` (west, south, east, north of the box the data was fetched for, degrees),
`block_min` (the column and row of the first block) and `blocks_x` (integer: columns of
the block grid).

#### Scenario: Conversion to degrees

- **WHEN** a vertex is stored as (x, y)
- **THEN** its longitude and latitude are the inverse of the transverse Mercator that
  `system` names, at x × `unit_m` and y × `unit_m` metres; no stored metres per degree
  take part

#### Scenario: Extent of a test area

- **WHEN** the city file of Tokyo is read
- **THEN** its `extent_m` is [−5000, −5000, 5000, 5000], and its `system` names the
  anchor 139.753, 35.685

### Requirement: Common columns

Every row SHALL have the required columns `layer` (INT32, logical INT 8, the layer code),
`block` (INT32, the block index, -1 for the whole-map block), `kind` (INT32, logical
INT 16, 0 unknown), `x0`, `y0` (INT32, the first vertex in units from the system's
origin), `part_sizes` (LIST of INT32, vertices per part), `part_roles` (LIST of INT32,
logical INT 8: 0 outer ring or line part, 1 hole) and `xs`, `ys` (LIST of INT32, each
vertex minus `x0`, `y0`).

#### Scenario: Absolute coordinates

- **WHEN** a feature has `x0` 1200 and `xs` [0, 35, 35]
- **THEN** its vertices' x are 1200, 1235 and 1235

## REMOVED Requirements

### Requirement: Integer coordinates from the corner

**Reason**: Coordinates are counted from the origin of the file's coordinate system, the
area's anchor, not from the box's south-west corner.

**Migration**: Readers take coordinates as they are; a vertex south or west of the anchor
is negative. Every area is baked again.

## ADDED Requirements

### Requirement: Integer coordinates from the system's origin

Geometry SHALL be stored as integer multiples of the coordinate unit, x east and y north,
counted from the origin of the file's coordinate system. Coordinates west or south of the
origin SHALL be negative. A reader SHALL NOT convert them to another system.

#### Scenario: Vertex at the anchor

- **WHEN** a vertex lies at the area's anchor
- **THEN** it is stored as (0, 0)

#### Scenario: Vertex south-west of the anchor

- **WHEN** a vertex lies 120.0 m west and 35.5 m south of the anchor in the file's system,
  with a unit of 0.1 m
- **THEN** it is stored as (−1200, −355)

### Requirement: Coordinate system of the file

`system` SHALL hold `projection` (`transverse-mercator`, EPSG method 9807), `ellipsoid`
(`WGS84`: a = 6 378 137 m, 1/f = 298.257223563), `longitude_of_origin` and
`latitude_of_origin` (degrees: the natural origin, the area's anchor) and `scale_factor`
(1). The system SHALL have no false easting or northing: x is the easting and y the
northing from the natural origin.

#### Scenario: Point on the central meridian

- **WHEN** a point on the meridian of `longitude_of_origin`, 1 000 m north of the origin
  along the meridian, is baked with a unit of 0.1 m
- **THEN** it is stored as (0, 10000)

#### Scenario: Same system twice

- **WHEN** two files are baked from area files with the same anchor
- **THEN** their `system` objects are equal field by field

### Requirement: Block grid from the system's origin

Blocks SHALL be squares of `block_m` counted from the system's origin: a feature's block
has column c = ⌊x / B⌋ and row r = ⌊y / B⌋ of its bounding-box centre in units, B being
the block edge in units. With `block_min` = (c₀, r₀), the block of the extent's south-west
corner, its index SHALL be (r − r₀) · `blocks_x` + (c − c₀). Row groups SHALL follow the
Morton curve of (c − c₀, r − r₀).

#### Scenario: Blocks of a 10 km area

- **WHEN** an area of 10 × 10 km around its anchor is baked with blocks of 2 km
- **THEN** `block_min` is [−3, −3] and `blocks_x` is 6, and a building whose box centre
  lies at (−4 999, 4 999) m has block column −3, row 2 and index 30
