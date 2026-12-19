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
