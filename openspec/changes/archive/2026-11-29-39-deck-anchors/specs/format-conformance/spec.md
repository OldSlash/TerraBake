# Spec Delta

## ADDED Requirements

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

- **WHEN** `data/baked/` holds Tokyo's city and terrain set and `pytest` runs
- **THEN** every anchor of every tile is checked against its terrain tile, against the
  terrain tile that holds it and against the line through the set, and the test passes
