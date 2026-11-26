## MODIFIED Requirements

### Requirement: Readers agree on every terrain file

The conformance test SHALL also dump every golden terrain file and every baked terrain
file present, the terrain tiles in the sets' folders under `data/baked/` included, with
both readers and fail when the dumps differ, naming the file and the first differing line.

#### Scenario: Baked terrain files checked

- **WHEN** `data/baked/` holds terrain files and `pytest` runs
- **THEN** each of them is dumped by both readers and the dumps are compared

#### Scenario: Terrain tiles checked

- **WHEN** `data/baked/kamikochi/tiles/` holds terrain tiles and `pytest` runs
- **THEN** each terrain tile there is dumped by both readers and the dumps are compared

## ADDED Requirements

### Requirement: Golden terrain tile files

`testdata/golden/` SHALL hold small synthetic terrain tile files with hand-written dumps:
at least a point-mode tile with negative i and j, a grid-mode tile south of the equator,
and two tiles that share a border. At least one SHALL be assembled in a test from the
specification without the writer. A change of the writer's bytes for a golden terrain tile
SHALL fail a test.

#### Scenario: Golden terrain tile reads as written

- **WHEN** each golden terrain tile is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

### Requirement: Damaged terrain tile variants

For each golden terrain tile the tests SHALL derive the damaged variants every golden
terrain file gets, and also a header whose `first_point` disagrees with its tile, one with
n / `cell_m` points across instead of n / `cell_m` + 1, and a grid tile without `strip`;
both readers SHALL reject each with their format error and nothing else.

#### Scenario: Terrain tile variants rejected

- **WHEN** each damaged variant of a golden terrain tile is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs

### Requirement: Seams of baked terrain sets

For every terrain set under `data/baked/` the tests SHALL check that every border shared
by two of its tiles holds the same heights and source keys from both sides, and, where the
set's joined terrain file is present, that every tile's points equal the joined grid's. A
difference SHALL fail the test, naming the tiles and the point.

#### Scenario: Baked set checked

- **WHEN** `data/baked/` holds Kamikōchi's terrain set and its joined terrain file and
  `pytest` runs
- **THEN** every shared border of the set and every tile against the joined grid is
  compared, and the test passes

#### Scenario: Golden neighbours

- **WHEN** the two golden terrain tiles that share a border are read
- **THEN** their shared column holds the same heights and source keys
