# native-byte-parity Specification

## Purpose

Make native and Python bakes interchangeable by verifying that the same inputs produce identical distributable map files, side tables, set descriptors and notices.

## Requirements

### Requirement: Cross-engine reproducibility
A native bake SHALL reproduce the Python reference's distributable files for identical inputs, settings and area definitions, including city and terrain maps, source tables, identifiers, set descriptors and notices.

#### Scenario: Paired output
- **WHEN** a reference and native set are compared
- **THEN** the relative paths and the SHA-256 of every distributable file match

#### Scenario: A different encoding
- **WHEN** a native tile decodes to the same values but has a different SHA-256
- **THEN** the byte comparison fails and identifies the tile

### Requirement: Equivalent distance settings
The native baker SHALL encode supported physical settings as the reference floating-point values regardless of integer or decimal spelling and preserve integer controls.

#### Scenario: Integral block size
- **WHEN** the same whole block distance is supplied as an integer and a decimal
- **THEN** native tile, join, notice and descriptor bytes match their Python counterparts

### Requirement: Rows read for a chunk

A native bake SHALL read for a chunk every raw row the reference reads for it: the rows
whose box meets the box in degrees of the border of the chunk's rectangle widened by the
read margin, the border taken at points at most 100 m apart. It SHALL check that the fetch
covers its tiles and margin by a box taken the same way.

#### Scenario: Chunk across the strip's meridian

- **WHEN** a grid chunk 32 km wide is centred on its strip's central meridian at 47° N, and
  a building 7 m across has its box from 2 m to 9 m south of the middle of the chunk's north
  edge
- **THEN** the native tile holds the building and has the bytes of the reference's tile

#### Scenario: Test areas unchanged

- **WHEN** the five test areas are baked in point mode and their strips in grid mode by the
  native baker before and after it meets this requirement
- **THEN** every city, source and identifier file has the bytes it had

### Requirement: Header settings in the reference's form

The native baker SHALL write into a file's header the settings the reference writes for the
same settings file: the same keys and values, the infrastructure types once each in the
reference's order, and no key the reference does not write.

#### Scenario: Infrastructure types in another order

- **WHEN** a settings file lists the infrastructure types in another order than the shipped
  file and one of them twice
- **THEN** the native and the reference tiles, set descriptor and notice have the same bytes

### Requirement: Coordinates beyond the cut's range refused

The native bake SHALL stop, as the reference does, when a coordinate it would cut lies at
or beyond 2^29 units from the origin of the file's system, and SHALL write no tile.

#### Scenario: Unit too small for the grid

- **WHEN** a grid tile at 47° N is baked with a coordinate unit of 0.001 m, so that its
  northing is over 2^29 units
- **THEN** both bakers stop with an error naming the range of the coordinates, and neither
  writes a tile

### Requirement: Native joins where the reference joins

The native join SHALL join every set the reference joins and SHALL stop where the reference
stops: it SHALL join the city of an area that has no terrain tiles, also in a grid whose
`set.json` has a terrain part, and it SHALL join a terrain raster of any size the reference
joins, a band of blocks at a time.

#### Scenario: Area without terrain in a grid with terrain

- **WHEN** a grid holds the terrain of one area and the city of another without terrain
  tiles, and the second area is joined by both bakers
- **THEN** both write its joined city file, with the same bytes, and neither stops for a
  terrain tile

#### Scenario: Joined raster over 100 million points

- **WHEN** two terrain tiles at opposite corners of a grid of 10 001 by 10 001 points are
  joined by both bakers
- **THEN** both write the joined terrain file, with the same bytes

### Requirement: Native city join in the reference's edge cases

The native city join SHALL give the reference's rows where pieces of a line lie at the same
distance and where a part of a polygon group has no area, and SHALL stop as the reference
does where two different nodes fall on one joined vertex.

#### Scenario: Pieces at the same distance

- **WHEN** two pieces of a cut line start at the same distance and one of them is the piece
  the line goes on with
- **THEN** the native joined file holds the line as one row, as the reference's does, with
  the same bytes

#### Scenario: Part without area

- **WHEN** a polygon group to be merged holds a part without area
- **THEN** both bakers drop that part and merge the rest, and the joined files are equal

#### Scenario: Two nodes on one vertex

- **WHEN** a tile gives two different nodes for one vertex of a line to be joined
- **THEN** both bakers stop when they read the tile, with the same message, and neither
  writes the joined file

### Requirement: Block and tile edge checked with the settings

The native baker SHALL refuse, when it reads the settings and before any data is read, a
block edge that is not a whole number of tile edges when a join is asked for, as the
reference does.

#### Scenario: Block of 1 500 m over tiles of 1 000 m

- **WHEN** the settings ask for a join with `block_m = 1500` and tiles of 1 000 m
- **THEN** both bakers stop naming `block_m` before reading the fetch, and write nothing

### Requirement: Native terrain bake stops and warns as the reference

The native terrain bake SHALL stop where the reference stops and warn where it warns: it
SHALL stop before writing when the area has no city files, SHALL refuse to add to a strip
tiles the reference would keep apart, and SHALL give the reference's warning, report entry
and terminal lines for a spacing finer than the data.

#### Scenario: Terrain without the city

- **WHEN** an area's terrain is baked into an output folder that holds neither its city
  tiles nor its joined city file
- **THEN** both bakers stop naming the area and the city bake command, and write nothing

#### Scenario: Spacing finer than the data

- **WHEN** an area is baked at a spacing finer than the resolution of its elevation data
- **THEN** the native report holds the reference's entry for it and the terminal shows the
  reference's lines

#### Scenario: Strip holding tiles of another spacing

- **WHEN** a strip holds terrain tiles of 2 m spacing and an area is baked into it at 4 m
- **THEN** both bakers stop naming the strip, and the strip's tiles are as they were

### Requirement: Native terrain tiles equal for copied sources

A native terrain tile SHALL list the sources that only copied anchor points name in the
reference's order, and SHALL match a source name, clip a latitude and name the tile a bake
stops for as the reference does.

#### Scenario: Two sources the fetch lacks

- **WHEN** the anchors of two tiles of one chunk take their points from terrain tiles naming
  two sources this area's fetch does not list
- **THEN** the native terrain tiles have the bytes of the reference's

#### Scenario: Tile not covered

- **WHEN** an area is widened past its terrain fetch and baked by both bakers
- **THEN** both stop naming the same elevation tile

### Requirement: Other tiles of a strip read by their footer

The native terrain bake SHALL read, of a terrain tile of the strip it did not write, only
what its header needs, and SHALL write the same files as a bake that reads the tiles whole.

#### Scenario: Strip of 500 tiles

- **WHEN** one area of four tiles is baked into a strip that holds 500 terrain tiles of
  other areas
- **THEN** the files written equal those of the bake before this requirement, and the bytes
  read from the other tiles are those of their footers

### Requirement: Native height settings as the reference's

The native baker SHALL accept and refuse the values of `[heights]` as the reference does,
and SHALL count a line as light by the thickness of its deck against `deck_thickness_m`, as
the reference does.

#### Scenario: Low bridge of 0

- **WHEN** the settings give `low_bridge_m = 0`
- **THEN** both bakers bake, and their tiles have the same bytes

#### Scenario: Light deck as thick as a road's

- **WHEN** `light_deck_thickness_m` equals `deck_thickness_m` and a footbridge crosses a
  railway
- **THEN** the footbridge has the same heights in both bakers' tiles

### Requirement: Native segments kept and dropped as the reference's

The native bake SHALL drop a segment whose geometry is not one line and a rule whose
stretch is not a pair of numbers, SHALL mark a link where the reference marks one, and
SHALL keep as it was a closed line that simplification would reduce to its two ends.

#### Scenario: Segment of two parts

- **WHEN** a raw segment holds two lines
- **THEN** neither baker writes a row for it, and their tiles have the same bytes

#### Scenario: Stretch of three numbers

- **WHEN** a width rule of a segment gives a stretch of three numbers
- **THEN** both bakers bake the segment without that rule, with the same bytes

#### Scenario: Loop of two metres

- **WHEN** a closed service road two metres across is baked with a tolerance of one metre
- **THEN** both bakers write the road with the vertices it had

### Requirement: Native knees and humps at the reference's distances

The native bake SHALL place the vertex of a knee or of a hump at the distance the reference
places it, rounded as the reference rounds it.

#### Scenario: Hump on a long deck

- **WHEN** a deck 5 km long gets a hump where it crosses a railway, on a line whose vertices
  do not lie on whole units
- **THEN** the hump's vertex and those of its knees have the same coordinates in both
  bakers' tiles

### Requirement: Native layers in the reference's edge cases

The native bake SHALL give the reference's rows for crossing markings, for water lines and
walls of several parts, for buildings baked with a least area of 0, for a building part
that simplification splits, and for a row whose first source names no dataset.

#### Scenario: Marking the reference calls other

- **WHEN** a crossing has `crossing:markings` of `dashes:x`
- **THEN** both bakers write the marking "other", and their tiles have the same bytes

#### Scenario: Wall of three parts, the second dropped

- **WHEN** a wall of three parts, whose second part is shorter than the bake keeps, is cut
  at a tile border in its third part
- **THEN** the pieces start at the same distances in both bakers' tiles

#### Scenario: Building with a bow-tie outline and no least area

- **WHEN** a building whose outline crosses itself is baked with `min_area_m2 = 0`
- **THEN** both bakers treat it alike, and their tiles have the same bytes

### Requirement: Native tiles of an outline across strips

The native baker SHALL choose for an area whose outline crosses strips the tiles the
reference chooses: the outline cut at each strip's meridians first, and points added along
its edges after.

#### Scenario: Outline 1 000 km long across three strips

- **WHEN** an area's outline runs 1 000 km from south to north and across three strips
- **THEN** both bakers list the same tiles for each strip

### Requirement: Raw column of a type the native bake does not read

The native bake SHALL stop, naming the raw file and the column, when a column it reads has
an Arrow type it does not read, and SHALL NOT take its values as empty.

#### Scenario: Class stored as large text

- **WHEN** a raw building file stores `class` as large UTF-8 text
- **THEN** the native bake stops naming `building.parquet` and `class`, and writes nothing

### Requirement: Native reports equal the reference's

The native baker SHALL write city, terrain and join reports that hold the reference's keys
and values for the same inputs and settings, differing only in the tool's name and in the
run's own figures (times, memory peaks and the geodesic check).

#### Scenario: Reports of a paired bake

- **WHEN** the five test areas are baked by both bakers in point mode and in grid mode, with
  terrain and joins
- **THEN** every report of the native bake equals the reference's report after `tool.name`
  and the run's own figures are left out

#### Scenario: Counts of whole features

- **WHEN** a building or a wall is cut into pieces by tile borders
- **THEN** both bakers count its data source and its height source once

### Requirement: A strip without a tile left out

The native baker SHALL leave out, as the reference does, a strip that the area's outline
crosses without covering any of its tiles, and bake the area's other strips.

#### Scenario: Outline touching a strip

- **WHEN** an area's outline crosses into a strip but covers none of its tiles
- **THEN** both bakers list the same tiles, write the same files, and neither stops

### Requirement: A tile counted as the reference counts it

The native baker SHALL count a tile of an area when the interior of the outline's part,
rounded to units, meets the interior of the tile's square (DE-9IM `T********`), as the
reference does.

#### Scenario: Part rounded to a line

- **WHEN** an area's part in a strip rounds to a line inside one tile
- **THEN** both bakers list that tile and write the same files

### Requirement: An outline without a tile stops alike

The native baker SHALL stop on an area whose outline meets no tile with the reference's
message, `area <name>: its outline meets no tile`, and write nothing.

#### Scenario: Point-mode outline on a tile edge

- **WHEN** a point-mode area's outline rounds to a point on a tile edge
- **THEN** both bakers stop with that message, the program's prefix left out, and neither
  writes a file
