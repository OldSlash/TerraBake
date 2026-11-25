## MODIFIED Requirements

### Requirement: Readers agree on every file

A conformance test SHALL dump every golden file, every baked city file in `data/baked/`,
and the city tiles of every tile set there (every tile of a set of up to 100 tiles, 100
tiles drawn with a fixed seed from a larger one) with both readers and SHALL fail when the
two dumps differ, naming the file and the first differing line.

#### Scenario: Disagreement found

- **WHEN** the two readers differ on one vertex of one file
- **THEN** the test fails and shows the file name and the first line that differs

#### Scenario: Tile sets checked

- **WHEN** `data/baked/` holds Tokyo's set of 100 tiles and a set of 10 000 tiles
- **THEN** all 100 tiles of Tokyo and the same 100 tiles of the large set on every run are
  dumped by both readers and compared

## ADDED Requirements

### Requirement: Golden joined file

`testdata/golden/` SHALL hold a small synthetic joined file with its dump written by hand,
holding a `tile_grid`, a line cut at the set's border, a line joined at every cut, a
polygon with an edge on the set's border, a negative `block_min` and the whole-map block.
Its damaged variants SHALL include a header with both `tile` and `tile_grid`.

#### Scenario: Golden joined file reads as written

- **WHEN** the golden joined file is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Joined variants rejected

- **WHEN** each damaged variant of the golden joined file is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs
