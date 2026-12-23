# format-conformance Specification

## Purpose

Proves that the city file format can be read from its description alone: a second reader
in another language, golden files with hand-written dumps, and a check that both readers
agree on every file.

## Requirements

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

The native side SHALL print the canonical dump with `terrabake dump <file>`, and the
JavaScript side with `node viewer/tools/dump.mjs <file>`.

#### Scenario: Dump to standard output

- **WHEN** either command is run on a city file
- **THEN** it writes the canonical dump to standard output and exits with code 0

#### Scenario: Damaged file

- **WHEN** either command is run on a damaged file
- **THEN** it prints one error line naming the block where it can and exits with code 1

### Requirement: Golden files

`testdata/` SHALL hold small synthetic city files, each with its expected dump written by
hand, covering every header field, a polygon with a hole, a feature with several outer
rings, a feature in the whole-map block and an unknown code. At least one golden file
SHALL be assembled in a test directly from the specification, without the writer.

#### Scenario: Golden file reads as written

- **WHEN** each golden file is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Bytes of a golden file change

- **WHEN** a change to the writer alters the bytes it produces for a golden city
- **THEN** a test fails, because a change of bytes is a change of the format

### Requirement: Damaged variants

For each golden file the tests SHALL derive damaged variants: truncated at every byte of
the header and at sampled bytes beyond, one changed byte per block, and counts set out of
range. Both readers SHALL reject each variant with their error and nothing else.

#### Scenario: Both readers reject

- **WHEN** a damaged variant is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs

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

### Requirement: Independent reader of terrain files

The viewer's folder SHALL hold a reader of the terrain file in JavaScript, written from
the terrain format specification and sharing no code with the native crates, running
unchanged in a browser and under Node.

#### Scenario: Terrain file read under Node

- **WHEN** `node viewer/tools/dump.mjs` is given a terrain file
- **THEN** it prints the terrain file's canonical dump and exits with code 0

### Requirement: Both readers dump terrain files

`terrabake dump <file>` and `node viewer/tools/dump.mjs <file>` SHALL recognise a terrain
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
file present, the terrain tiles in the sets' folders under `data/baked/` included, with
both readers and fail when the dumps differ, naming the file and the first differing line.

#### Scenario: Baked terrain files checked

- **WHEN** `data/baked/` holds terrain files and `cargo test` runs
- **THEN** each of them is dumped by both readers and the dumps are compared

#### Scenario: Terrain tiles checked

- **WHEN** `data/baked/kamikochi/tiles/` holds terrain tiles and `cargo test` runs
- **THEN** each terrain tile there is dumped by both readers and the dumps are compared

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
  `cargo test` runs
- **THEN** every shared border of the set and every tile against the joined grid is
  compared, and the test passes

#### Scenario: Golden neighbours

- **WHEN** the two golden terrain tiles that share a border are read
- **THEN** their shared column holds the same heights and source keys

### Requirement: Golden file with a graph

`testdata/golden/` SHALL hold a city file with a graph and its hand-written dump: a
junction of three segments, a segment with a node in its middle, a one-way road, a loop
whose first and last vertex are one node, a rail line, and a row of two parts. A golden
tile file SHALL hold a node on its border vertex.

#### Scenario: Graph golden file reads as written

- **WHEN** the golden file with a graph is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

### Requirement: Damaged graph variants

The tests SHALL derive from the golden file with a graph: a node on a vertex past its row,
two `node_vertex` values out of order, lists of different lengths in one row, one column
without the other, a negative node number and a gap in the numbers. Both readers SHALL
reject each with their format error and nothing else.

#### Scenario: Both readers reject a gap

- **WHEN** the variant with a gap in the node numbers is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs

### Requirement: Golden tiles with anchors

`testdata/golden/` SHALL hold a golden tile file with cut anchors and the golden terrain tile
beside it, each with its hand-written dump: a deck cut off the ground at both ends, a cut end
at a vertex of the line (code 2) off the ground, a cut end with no anchor beyond, a listed row
of a line without a ground anchor, and an anchor in the neighbouring tile whose four points
equal those of a golden neighbour terrain tile.

#### Scenario: Golden tile with anchors reads as written

- **WHEN** the golden tile with anchors and its terrain tile are dumped by either reader
- **THEN** each output equals its hand-written dump byte for byte

### Requirement: Damaged cut anchor variants

The tests SHALL derive from the golden tile with anchors a `cut_anchors` with three integers
too few, one with a distance of −2, one with −1 and a point other than 0, 0, the field in a
file without a cut end that needs an anchor, an `anchorless_rows` out of order, one naming a
row past the segment layer, and one naming a row cut at both ends. Both readers SHALL reject
each with their format error and nothing else.

#### Scenario: Cut anchor variants rejected

- **WHEN** each damaged cut anchor variant is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs

### Requirement: Damaged anchor point variants

The tests SHALL derive from the golden terrain tile with anchors `anchor_heights` without
`anchor_sources`, lists of different lengths, a length not a multiple of four, cells not two
per anchor, a source past the header's list, a point of source 0 with a height, a source of
−2, the source −1 for one point of an anchor only, and an anchor of source −1 with a height.
Both readers SHALL reject each with their format error and nothing else.

#### Scenario: Anchor point variants rejected

- **WHEN** each damaged anchor point variant is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs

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

### Requirement: Golden file with terrain features

`testdata/` SHALL hold a golden city file with its hand-written dump that has a terrain
point with an elevation, one without, a cliff in the wall layer and a land use polygon of
each of the kinds rock, scree and glacier, and a damaged variant with a terrain point whose
`zs` holds two values.

#### Scenario: Golden file with terrain features reads as written

- **WHEN** the golden file with terrain features is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Two elevations refused by both readers

- **WHEN** the damaged variant is read by either reader
- **THEN** it is refused, naming the row group

### Requirement: Golden file with infrastructure

`testdata/` SHALL hold a golden city file with its hand-written dump whose infrastructure
layer has a point with a height, a line of two parts and an area with a hole, and damaged
variants with a point and a line in one row, and a line role in another layer.

#### Scenario: Golden file with infrastructure reads as written

- **WHEN** the golden file with infrastructure is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Damaged variants refused by both readers

- **WHEN** either damaged variant is read by either reader
- **THEN** it is refused, naming the row group
