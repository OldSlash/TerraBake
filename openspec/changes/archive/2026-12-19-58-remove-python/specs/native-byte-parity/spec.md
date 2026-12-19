# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Header settings in the reference's form`
- TO: `### Requirement: Header settings as the bake reads them`

- FROM: `### Requirement: Native joins where the reference joins`
- TO: `### Requirement: Joins of a city without terrain and of large rasters`

- FROM: `### Requirement: Native city join in the reference's edge cases`
- TO: `### Requirement: City join edge cases`

- FROM: `### Requirement: Native terrain bake stops and warns as the reference`
- TO: `### Requirement: Terrain bake stops and warnings`

- FROM: `### Requirement: Native terrain tiles equal for copied sources`
- TO: `### Requirement: Terrain sources of copied anchor points`

- FROM: `### Requirement: Native height settings as the reference's`
- TO: `### Requirement: Height settings accepted`

- FROM: `### Requirement: Native segments kept and dropped as the reference's`
- TO: `### Requirement: Segments kept and dropped`

- FROM: `### Requirement: Native knees and humps at the reference's distances`
- TO: `### Requirement: Knees and humps at rounded distances`

- FROM: `### Requirement: Native layers in the reference's edge cases`
- TO: `### Requirement: Layer edge cases`

- FROM: `### Requirement: Native tiles of an outline across strips`
- TO: `### Requirement: Tiles of an outline across strips`

- FROM: `### Requirement: Native reports equal the reference's`
- TO: `### Requirement: Reports count whole features`

- FROM: `### Requirement: A tile counted as the reference counts it`
- TO: `### Requirement: A tile counted by the interiors`

- FROM: `### Requirement: An outline without a tile stops alike`
- TO: `### Requirement: An outline without a tile stops`

## REMOVED Requirements

### Requirement: Cross-engine reproducibility

**Reason**: There is no second baker to reproduce; the Python baker is removed.
**Migration**: A bake is compared with the native baker's own recorded outputs
(`native-test-suite`, "Expected outputs recorded from the native baker").

## MODIFIED Requirements

### Requirement: Equivalent distance settings

The baker SHALL encode a physical setting as the same floating-point value whether the
settings file spells it as an integer or as a decimal, and SHALL keep integer controls such
as the compression level as integers.

#### Scenario: Integral block size

- **WHEN** an area is baked and joined once with `block_m = 2000` and once with
  `block_m = 2000.0`
- **THEN** the tiles, the joined file, the notice and the set descriptor of both bakes have
  the same bytes

### Requirement: Rows read for a chunk

A bake SHALL read for a chunk every raw row whose box meets the box in degrees of the border
of the chunk's rectangle widened by the read margin, the border taken at points at most
100 m apart. It SHALL check that the fetch covers its tiles and margin by a box taken the
same way.

#### Scenario: Chunk across the strip's meridian

- **WHEN** a grid chunk 32 km wide is centred on its strip's central meridian at 47° N, and
  a building 7 m across has its box from 2 m to 9 m south of the middle of the chunk's north
  edge
- **THEN** the tile holds the building

#### Scenario: Test areas unchanged

- **WHEN** the five test areas are baked in point mode and their strips in grid mode before
  and after a change to how a chunk's rows are read
- **THEN** every city, source and identifier file has the bytes it had, unless the change
  says which rows it adds or drops

### Requirement: Header settings as the bake reads them

The baker SHALL write into a file's header each setting it reads, with its value, the
infrastructure types once each in the order of the type table, and no key it does not read.

#### Scenario: Infrastructure types in another order

- **WHEN** a settings file lists the infrastructure types in another order than the shipped
  file and one of them twice
- **THEN** the tiles, set descriptor and notice have the bytes of a bake with the shipped
  file

### Requirement: Coordinates beyond the cut's range refused

The bake SHALL stop when a coordinate it would cut lies at or beyond 2^29 units from the
origin of the file's system, and SHALL write no tile.

#### Scenario: Unit too small for the grid

- **WHEN** a grid tile at 47° N is baked with a coordinate unit of 0.001 m, so that its
  northing is over 2^29 units
- **THEN** the bake stops with an error naming the range of the coordinates and writes no
  tile

### Requirement: Joins of a city without terrain and of large rasters

The join SHALL join the city of an area that has no terrain tiles, also in a grid whose
`set.json` has a terrain part, and SHALL join a terrain raster of any size, a band of blocks
at a time.

#### Scenario: Area without terrain in a grid with terrain

- **WHEN** a grid holds the terrain of one area and the city of another without terrain
  tiles, and the second area is joined
- **THEN** its joined city file is written, and the join does not stop for a terrain tile

#### Scenario: Joined raster over 100 million points

- **WHEN** two terrain tiles at opposite corners of a grid of 10 001 by 10 001 points are
  joined
- **THEN** the joined terrain file is written, its points outside the two tiles without
  data

### Requirement: City join edge cases

The city join SHALL write a line as one row where two of its pieces start at the same
distance and one of them is the piece the line goes on with, SHALL drop a part without area
of a polygon group and merge the rest, and SHALL stop where a tile gives two different
nodes for one joined vertex.

#### Scenario: Pieces at the same distance

- **WHEN** two pieces of a cut line start at the same distance and one of them is the piece
  the line goes on with
- **THEN** the joined file holds the line as one row

#### Scenario: Part without area

- **WHEN** a polygon group to be merged holds a part without area
- **THEN** the join drops that part and merges the rest

#### Scenario: Two nodes on one vertex

- **WHEN** a tile gives two different nodes for one vertex of a line to be joined
- **THEN** the join stops when it reads the tile, naming it, and writes no joined file

### Requirement: Block and tile edge checked with the settings

The baker SHALL refuse, when it reads the settings and before any data is read, a block edge
that is not a whole number of tile edges when a join is asked for.

#### Scenario: Block of 1 500 m over tiles of 1 000 m

- **WHEN** the settings ask for a join with `block_m = 1500` and tiles of 1 000 m
- **THEN** the bake stops naming `block_m` before reading the fetch, and writes nothing

### Requirement: Terrain bake stops and warnings

The terrain bake SHALL stop before writing when the output folder holds neither the area's
city tiles nor its joined city file, SHALL refuse to add to a strip tiles of another
provider, fetch date, spacing, height unit, settings or tool, and SHALL warn on standard
error and in the report's `finer_than_data` for a spacing finer than the data.

#### Scenario: Terrain without the city

- **WHEN** an area's terrain is baked into an output folder that holds neither its city
  tiles nor its joined city file
- **THEN** the bake stops naming the area and the city bake command, and writes nothing

#### Scenario: Spacing finer than the data

- **WHEN** an area is baked at a spacing finer than the resolution of its elevation data
- **THEN** the report holds a `finer_than_data` entry for it and standard error holds the
  warning lines

#### Scenario: Strip holding tiles of another spacing

- **WHEN** a strip holds terrain tiles of 2 m spacing and an area is baked into it at 4 m
- **THEN** the bake stops naming the strip, and the strip's tiles are as they were

### Requirement: Terrain sources of copied anchor points

A terrain tile SHALL list after the sources of its own points the sources that only copied
anchor points name, in the same order on every bake. A bake that needs an elevation tile
the fetch did not ask for SHALL stop naming the first such tile in (x, y) order that the
chunk's points still without a height read.

#### Scenario: Two sources the fetch lacks

- **WHEN** the anchors of two tiles of one chunk take their points from terrain tiles naming
  two sources this area's fetch does not list
- **THEN** both terrain tiles list the two sources, and baking them again gives the same
  bytes

#### Scenario: Tile not covered

- **WHEN** an area is widened past its terrain fetch and baked
- **THEN** the bake stops naming the first elevation tile the chunk's points need that the
  fetch lacks

### Requirement: Other tiles of a strip read by their footer

The terrain bake SHALL read, of a terrain tile of the strip it did not write, only what its
header needs, and SHALL write the same files as a bake that reads the tiles whole.

#### Scenario: Strip of 500 tiles

- **WHEN** one area of four tiles is baked into a strip that holds 500 terrain tiles of
  other areas
- **THEN** the files written equal those of a bake that reads the other tiles whole, and the
  bytes read from the other tiles are those of their footers

### Requirement: Height settings accepted

The bake SHALL ask a value above 0 only of the grades and of `reach_m` in `[heights]`, so
that `low_bridge_m = 0` bakes, and SHALL count a line as light only when its deck is thinner
than `deck_thickness_m`.

#### Scenario: Low bridge of 0

- **WHEN** the settings give `low_bridge_m = 0`
- **THEN** the bake writes its tiles

#### Scenario: Light deck as thick as a road's

- **WHEN** `light_deck_thickness_m` equals `deck_thickness_m` and a footbridge crosses a
  railway
- **THEN** the footbridge is not counted as light, and its deck has the height a road deck
  would have there

### Requirement: Segments kept and dropped

The bake SHALL drop a segment whose geometry is not one line and a rule whose stretch is
not a pair of numbers, SHALL mark a segment as a link where its subclass is not given and a
road flag entry lists `is_link`, and SHALL keep as it was a closed line that simplification
would reduce to its two ends.

#### Scenario: Segment of two parts

- **WHEN** a raw segment holds two lines
- **THEN** no row is written for it

#### Scenario: Stretch of three numbers

- **WHEN** a width rule of a segment gives a stretch of three numbers
- **THEN** the segment is baked without that rule

#### Scenario: Loop of two metres

- **WHEN** a closed service road two metres across is baked with a tolerance of one metre
- **THEN** the road is written with the vertices it had

### Requirement: Knees and humps at rounded distances

The bake SHALL round the distance along the line of an added knee or hump to six decimals
before it places the vertex.

#### Scenario: Hump on a long deck

- **WHEN** a deck 5 km long gets a hump where it crosses a railway, on a line whose vertices
  do not lie on whole units
- **THEN** the hump's vertex and those of its knees lie at the rounded distances, and baking
  again gives the same bytes

### Requirement: Layer edge cases

The bake SHALL take a crossing's marking from the first of `crossing:markings`, `crossing`
and `crossing_ref` that has a value, SHALL count the parts it drops in the distance a water
line or wall piece starts at, SHALL never repair a building, SHALL leave out of the
simplified form a building part that simplification splits, and SHALL give no first dataset
to a row whose first source names none.

#### Scenario: Marking the reference calls other

- **WHEN** a crossing has `crossing:markings` of `dashes:x`
- **THEN** its marking is written as "other"

#### Scenario: Wall of three parts, the second dropped

- **WHEN** a wall of three parts, whose second part is shorter than the bake keeps, is cut
  at a tile border in its third part
- **THEN** the pieces start at distances that count the dropped part

#### Scenario: Building with a bow-tie outline and no least area

- **WHEN** a building whose outline crosses itself is baked with `min_area_m2 = 0`
- **THEN** it is written with its outline as read, unrepaired

### Requirement: Tiles of an outline across strips

When it chooses an area's tiles, the baker SHALL cut the area's outline at each strip's
meridians first and add points along its edges after.

#### Scenario: Outline 1 000 km long across three strips

- **WHEN** an area's outline runs 1 000 km from south to north and across three strips
- **THEN** each strip's list of tiles equals the recorded list of the test suite

### Requirement: Reports count whole features

The baker's city, terrain and join reports SHALL count a whole feature once, by the chunk
that first writes it, and a building, a point or an infrastructure feature by every chunk
that writes it; the labels of every raw row read, the height figures and, with the road
graph on, the graph figures of each chunk's network.

#### Scenario: Reports of a paired bake

- **WHEN** a case of the test suite is baked, or the five test areas are baked in point
  mode and in grid mode with terrain and joins before and after a change
- **THEN** every report, without the run's own figures, equals the recorded one, unless the
  change says which figures it alters

#### Scenario: Counts of whole features

- **WHEN** a building or a wall is cut into pieces by tile borders
- **THEN** its data source and its height source are counted once

### Requirement: A strip without a tile left out

The baker SHALL leave out a strip that the area's outline crosses without covering any of
its tiles, and bake the area's other strips.

#### Scenario: Outline touching a strip

- **WHEN** an area's outline crosses into a strip but covers none of its tiles
- **THEN** the tiles of the other strips are baked, and the bake does not stop

### Requirement: A tile counted by the interiors

The baker SHALL count a tile of an area when the interior of the outline's part, rounded to
units, meets the interior of the tile's square (DE-9IM `T********`).

#### Scenario: Part rounded to a line

- **WHEN** an area's part in a strip rounds to a line inside one tile
- **THEN** that tile is listed and baked

### Requirement: An outline without a tile stops

The baker SHALL stop on an area whose outline meets no tile with the message
`area <name>: its outline meets no tile`, and write nothing.

#### Scenario: Point-mode outline on a tile edge

- **WHEN** a point-mode area's outline rounds to a point on a tile edge
- **THEN** the bake stops with that message after the program's prefix, and writes no file
