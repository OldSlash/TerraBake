# Spec Delta

## MODIFIED Requirements

### Requirement: Independent reader

The repository SHALL hold a second reader of the city file in JavaScript, in the viewer's
folder, written from the format specification and sharing no code with the native crates.
It SHALL run unchanged in a browser and under Node.

#### Scenario: No shared code

- **WHEN** the viewer's folder is searched for imports
- **THEN** nothing in it imports from outside `viewer/`

#### Scenario: Same module in both places

- **WHEN** the reader is loaded by the viewer page and by the Node dump tool
- **THEN** both load the same file without a build step

### Requirement: Both readers print the canonical dump

The native side SHALL print the canonical dump with `citybake dump <file>`, and the
JavaScript side with `node viewer/tools/dump.mjs <file>`.

#### Scenario: Dump to standard output

- **WHEN** either command is run on a city file
- **THEN** it writes the canonical dump to standard output and exits with code 0

#### Scenario: Damaged file

- **WHEN** either command is run on a damaged file
- **THEN** it prints one error line naming the block where it can and exits with code 1

### Requirement: Independent reader of terrain files

The viewer's folder SHALL hold a reader of the terrain file in JavaScript, written from
the terrain format specification and sharing no code with the native crates, running
unchanged in a browser and under Node.

#### Scenario: Terrain file read under Node

- **WHEN** `node viewer/tools/dump.mjs` is given a terrain file
- **THEN** it prints the terrain file's canonical dump and exits with code 0

### Requirement: Readers agree on every terrain file

The conformance test SHALL also dump every golden terrain file and every baked terrain
file present, the terrain tiles in the sets' folders under `data/baked/` included, with
both readers and fail when the dumps differ, naming the file and the first differing line.

#### Scenario: Baked terrain files checked

- **WHEN** `data/baked/` holds terrain files and `cargo test` runs
- **THEN** each of them is dumped by both readers and the dumps are compared

#### Scenario: Terrain tiles checked

- **WHEN** `data/baked/kamikochi/tiles/` holds terrain tiles and `cargo test` runs
- **THEN** each terrain tile there is dumped by both readers and the dumps are compared

### Requirement: Seams of baked terrain sets

For every terrain set under `data/baked/` the tests SHALL check that every border shared
by two of its tiles holds the same heights and source keys from both sides, and, where the
set's joined terrain file is present, that every tile's points equal the joined grid's. A
difference SHALL fail the test, naming the tiles and the point.

#### Scenario: Baked set checked

- **WHEN** `data/baked/` holds Kamikōchi's terrain set and its joined terrain file and
  `cargo test` runs
- **THEN** every shared border of the set and every tile against the joined grid is
  compared, and the test passes

#### Scenario: Golden neighbours

- **WHEN** the two golden terrain tiles that share a border are read
- **THEN** their shared column holds the same heights and source keys

### Requirement: Anchors of baked sets

For every set under `data/baked/` that holds terrain tiles, the tests SHALL check that each
terrain tile's anchor cells are those of its city tile's anchors, that the four points of
every anchor lying in a tile of the set equal that tile's grid points, and that the anchors of
every cut end are those its line through the set's tiles gives. A difference SHALL fail the
test, naming the tiles and the anchor.

#### Scenario: Baked set checked

- **WHEN** `data/baked/` holds Tokyo's city and terrain set and `cargo test` runs
- **THEN** every anchor of every tile is checked against its terrain tile, against the
  terrain tile that holds it and against the line through the set, and the test passes
