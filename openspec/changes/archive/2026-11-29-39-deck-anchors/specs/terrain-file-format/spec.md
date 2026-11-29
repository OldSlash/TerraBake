# Spec Delta

## ADDED Requirements

### Requirement: Grid points around the anchors of the city tile

A terrain tile whose city tile's `cut_anchors` holds an anchor (a distance of 0 or more)
SHALL hold `anchor_heights` and `anchor_sources`, four integers each per such anchor in the
order of `cut_anchors`: the heights in height units and the sources, as `sources` rows hold
them, of the grid points (i, j), (i + 1, j), (i, j + 1) and (i + 1, j + 1), i and j being
the anchor's x and y in metres divided by `cell_m` and rounded down. Without such an anchor
the tile SHALL hold neither field.

#### Scenario: Anchor in the neighbouring tile

- **WHEN** a city tile's piece is cut off the ground and its anchor beyond lies at x =
  1 012.3 m, y = 487.6 m, in the tile east of it, with grid points every 5 m
- **THEN** the terrain tile beside the city tile holds the heights and sources of the grid
  points (202, 97), (203, 97), (202, 98) and (203, 98), equal to those of the same points in
  the east terrain tile

#### Scenario: No anchor beyond

- **WHEN** a city tile's only cut end off the ground holds −1, 0, 0
- **THEN** its terrain tile holds neither field

### Requirement: Anchor without known ground

An anchor where no terrain is baked SHALL hold the source −1 and the height 0 for its four
points, and SHALL be read as no anchor beyond. A point of source 0 SHALL stay a point the
provider has no data for, of height 0, as on the grid.

#### Scenario: Anchor where no terrain is known

- **WHEN** a terrain tile's anchor holds the heights 0, 0, 0, 0 and the sources −1, −1, −1, −1
- **THEN** a reader takes its cut end as one without an anchor beyond, as for −1, 0, 0

#### Scenario: Anchor over the sea

- **WHEN** a terrain tile's anchor holds the heights 0, 0, 0, 0 and the sources 0, 0, 0, 0
- **THEN** a reader takes the anchor's ground height as 0 m

### Requirement: Cells of the anchors

A terrain tile holding `anchor_heights` SHALL also hold `anchor_cells`, two integers per
anchor in the same order: the i and j of the grid point (i, j) of its four, so that a reader
of the tile pair can tell which anchors the terrain tile answers.

#### Scenario: Cell of an anchor

- **WHEN** an anchor lies at x = 1 012.3 m, y = 487.6 m with grid points every 5 m
- **THEN** its two integers in `anchor_cells` are 202 and 97

### Requirement: Anchor points checked by the readers

A reader SHALL refuse a terrain file holding some but not all of `anchor_cells`,
`anchor_heights` and `anchor_sources`, heights and sources of different lengths or of a
length that is not a multiple of four, cells not two per anchor, a source above the number
of the header's sources or below −1, −1 for some but not all four points of an anchor, and a
point of source 0 or −1 whose height is not 0.

#### Scenario: Not baked for one point only

- **WHEN** a terrain tile's anchor holds the sources −1, −1, 0, −1
- **THEN** both readers fail with their format error naming `anchor_sources`

#### Scenario: Heights without sources

- **WHEN** a terrain tile holds `anchor_cells` and `anchor_heights` with eight integers and
  no `anchor_sources`
- **THEN** both readers fail with their format error naming `anchor_sources`

#### Scenario: Anchor points in the dump

- **WHEN** a terrain tile with one anchor is dumped
- **THEN** its header lines hold `anchor_cells.0` and `anchor_cells.1`, `anchor_heights.0`
  to `anchor_heights.3` and `anchor_sources.0` to `anchor_sources.3` with their values

### Requirement: Anchor points of the joined terrain file

A joined terrain file SHALL hold `anchor_cells`, `anchor_heights` and `anchor_sources` for
the anchors of its joined city file's `cut_anchors`, in that order, each anchor with the
values of the terrain tile beside the tile piece whose cut end it is.

#### Scenario: Viaduct leaving the set

- **WHEN** the joined city file of a set holds one cut end off the ground, at the east
  border, with an anchor 2.4 km beyond it
- **THEN** the joined terrain file holds the cell and the four heights and sources of that
  anchor, equal to those of the east terrain tile

## MODIFIED Requirements

### Requirement: Sources and credits in the header

The header SHALL hold `sources`, each with `key`, `name`, `producer`, `kind`
(`bare-earth` or `surface`), `resolution_m`, `datum`, `licence`, `credit` and `points`
(its count of grid points), and `attribution`, the credit line of the sources used. The
sources used SHALL be those of the grid points and of the anchor points; a source that only
anchor points use SHALL be listed with `points` 0.

#### Scenario: Point counts add up

- **WHEN** a terrain file is read
- **THEN** the `points` of its sources plus the points of source 0 equal
  `points_x` · `points_y`

#### Scenario: Anchor from another source

- **WHEN** a terrain tile's grid points all come from one source and an anchor in a
  neighbouring tile lies where only a coarser source has data
- **THEN** the header lists both sources, the coarser with `points` 0, and the attribution
  credits both
