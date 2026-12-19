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
