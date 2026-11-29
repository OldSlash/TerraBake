# Spec Delta

## ADDED Requirements

### Requirement: Anchors at a cut

For every cut end that needs an anchor, the bake SHALL write into the tile's `cut_anchors`
the nearest ground anchor of its line at or beyond the cut, the line being the one the tiles
in the output folder hold once the bake's tiles are in place (`city-file-format`, "Ground
anchors of a road or rail line"), and SHALL list in `anchorless_rows` the rows of lines
without a ground anchor that have an end of their own.

#### Scenario: Deck across three tiles

- **WHEN** a deck lands on the ground in tile (0, 0) and in tile (2, 0) and crosses tile
  (1, 0) without touching the ground
- **THEN** the piece in (1, 0) holds two anchors, at the landing in (0, 0) and the landing in
  (2, 0), and the pieces in (0, 0) and (2, 0) hold one each, the other landing

#### Scenario: Ramp leaving the area

- **WHEN** a ramp of an edge tile is cut off the ground at the area's border and lands
  1.2 km outside the area, where no tile is baked
- **THEN** the edge tile's piece holds −1, 0, 0 for that end

#### Scenario: Neighbour baked later

- **WHEN** that ramp's tile lies in a grid strip, and an area holding the tiles where the
  ramp lands is baked into the same strip folder afterwards
- **THEN** the edge tile's piece holds the landing as its anchor, and only the header of the
  edge tile has changed

### Requirement: Anchors from the baked tiles only

The anchors of a tile SHALL depend only on the tiles in the output folder: not on the chunk
size, the margin, the number of workers, or the order in which areas were baked into a strip.

#### Scenario: Deck across a chunk border

- **WHEN** a deck crosses the border between two chunks and lands 3 km beyond it
- **THEN** the cut ends of its pieces in the first chunk hold that landing, and Tokyo baked
  in one chunk and in four gives every tile the same bytes

## MODIFIED Requirements

### Requirement: Heights at a cut

An added cut point SHALL take the height interpolated between its edge's two ends at the
exact crossing, in decimetres with halves away from zero; where that gives 0 and an end of
the edge is not at height 0, it SHALL take 1 or −1, the sign of the interpolated height, or
of the nearer end's when that height is exactly 0 (1 when both ends are as near). A vertex
of the line SHALL keep its height. A piece whose heights are all 0 SHALL store none.

#### Scenario: Deck across a border

- **WHEN** an edge running from a height of 50 dm to 70 dm is crossed by a border a
  quarter of the way along
- **THEN** the added point has the height 55 dm in both pieces

#### Scenario: Line leaving the ground at a border

- **WHEN** an edge running from a height of 0 to 120 dm is crossed by a border 0.2 % of the
  way along, where the interpolated height is 0.24 dm
- **THEN** the added point has the height 1 dm in both pieces, and both cut ends need an
  anchor

#### Scenario: Ramp ending before a border

- **WHEN** every vertex of a road's piece in one tile lies on the ground
- **THEN** that piece stores no heights, while the piece in the next tile keeps its own
