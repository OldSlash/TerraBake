## ADDED Requirements

### Requirement: Golden tile files

`testdata/golden/` SHALL hold small synthetic tile files, each with its expected dump
written by hand: at least a point-mode tile with negative i and j and a grid-mode tile
south of the equator. At least one golden tile file SHALL be assembled in a test from the
specification without the writer. A change of the writer's bytes for a golden tile file
SHALL fail a test.

#### Scenario: Golden tile file reads as written

- **WHEN** each golden tile file is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Everything a tile can hold

- **WHEN** the golden tile files are listed with their contents
- **THEN** together they hold every line layer with cut and uncut lines, cut ends of codes
  1 and 2, a span of one vertex, a key above 2^63, a polygon with edges on the tile's
  border and a building reaching past its tile

### Requirement: Damaged tile variants

For each golden tile file the tests SHALL derive the damaged variants every golden city
file gets, and also a row with a key and no distance and a header whose corner disagrees
with its tile; both readers SHALL reject each with their format error and nothing else.

#### Scenario: Tile variants rejected

- **WHEN** each damaged variant of a golden tile file is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs
