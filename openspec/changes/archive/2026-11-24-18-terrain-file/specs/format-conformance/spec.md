## ADDED Requirements

### Requirement: Independent reader of terrain files

The viewer's folder SHALL hold a reader of the terrain file in JavaScript, written from
the terrain format specification and sharing no code with the Python packages, running
unchanged in a browser and under Node.

#### Scenario: Terrain file read under Node

- **WHEN** `node viewer/tools/dump.mjs` is given a terrain file
- **THEN** it prints the terrain file's canonical dump and exits with code 0

### Requirement: Both readers dump terrain files

`citybake dump <file>` and `node viewer/tools/dump.mjs <file>` SHALL recognise a terrain
file by its header key and print its canonical dump; on a damaged terrain file each SHALL
print one error line naming the block where it can and exit with code 1.

#### Scenario: Damaged terrain file

- **WHEN** either command is run on a terrain file with a truncated footer
- **THEN** it prints one error line and exits with code 1

### Requirement: Golden terrain files

`testdata/golden/` SHALL hold small synthetic terrain files with hand-written dumps,
covering every header field, a negative height, a point of source 0, two sources, and a
last block narrower than the others. At least one SHALL be assembled in a test from the
specification without the writer. A change of the writer's bytes for a golden terrain
file SHALL fail a test.

#### Scenario: Golden terrain file reads as written

- **WHEN** each golden terrain file is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

### Requirement: Damaged terrain variants

For each golden terrain file the tests SHALL derive the same kinds of damaged variants as
for city files, and both readers SHALL reject each with their format error and nothing
else.

#### Scenario: Truncated terrain file

- **WHEN** a golden terrain file is cut at any byte of its footer
- **THEN** each reader raises its format error, with no other error, crash or hang

### Requirement: Readers agree on every terrain file

The conformance test SHALL also dump every golden terrain file and every baked terrain
file present with both readers and fail when the dumps differ, naming the file and the
first differing line.

#### Scenario: Baked terrain files checked

- **WHEN** `data/baked/` holds terrain files and `pytest` runs
- **THEN** each of them is dumped by both readers and the dumps are compared
