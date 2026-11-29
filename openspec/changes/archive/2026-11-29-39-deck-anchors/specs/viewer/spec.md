# Spec Delta

## ADDED Requirements

### Requirement: Terrain file answers its city file's anchors

With terrain, the viewer SHALL compare the anchors of every loaded city file, its cut point
moved by the anchor's x and y, with the anchor cells its terrain file holds, and on a
different number or cell show an error naming the file and `citybake bake-terrain` and mark
itself failed without draping.

#### Scenario: Terrain tile older than its city tile

- **WHEN** a city tile's seams were completed after its terrain was baked, and it now holds
  one anchor more than its terrain tile
- **THEN** the page shows an error naming that tile and `citybake bake-terrain`, and marks
  itself failed

### Requirement: Anchor beyond a cut end

With terrain, the anchor a file holds beyond a cut end that needs an anchor SHALL count as
one of the part's anchors, at its distance in centimetres beyond the cut point; the mark of
no anchor beyond, and an anchor whose terrain is not baked (its four sources −1 in the
terrain file), SHALL leave the part to its own anchors; and the own ends of a row the file lists in
`anchorless_rows` SHALL be anchors.

#### Scenario: Tile opened alone

- **WHEN** a single tile file is opened with its terrain tile, and a deck in it crosses the
  tile's east border 20 m above a valley floor and lands 600 m beyond it in a baked tile
- **THEN** every vertex of the deck has the base it has in the set's joined file, within
  1 cm, and the deck does not dip toward the valley at the border

#### Scenario: Viaduct at the edge of an area

- **WHEN** a viaduct leaves an area's joined file at its border off the ground, its cut end
  holding −1, 0, 0
- **THEN** its base holds the height of its last anchor inside the area, and does not come
  down to the ground at the area's border

#### Scenario: Anchor where no terrain is baked

- **WHEN** a tile is opened with its terrain tile, and a deck in it leaves the tile off the
  ground toward an anchor whose four points the terrain tile holds with the source −1
- **THEN** the deck's base is the one it has with the mark of no anchor beyond, holding the
  height of its last anchor inside the tile, and does not come down toward height 0

#### Scenario: Anchor over the sea

- **WHEN** a deck's anchor beyond a cut lies where the provider has no data, its four points
  of source 0 at height 0, as at Kobe's port
- **THEN** the anchor counts at the ground height 0 m, as the joined file's ground gives it

#### Scenario: Tunnel piece opened alone

- **WHEN** a tile holding the first piece of a line in a tunnel all the way, listed in
  `anchorless_rows`, is opened with its terrain tile
- **THEN** its base runs between the ground heights at the line's first vertex and at the
  anchor beyond its cut, as in the joined file

## MODIFIED Requirements

### Requirement: Anchors of a line on the ground

With terrain, a road or rail line SHALL be anchored to the ground at every vertex whose
file height is 0 and at every tunnel mouth, a vertex where a tunnel stretch meets a
stretch that is not a tunnel. A part's first and last vertex SHALL be anchors only when
they do not lie inside a tunnel, and a part without any anchor SHALL be anchored at both.
A cut end that needs an anchor SHALL NOT be an anchor.

#### Scenario: Line cut at the map's edge inside a tunnel

- **WHEN** a rail line enters the map in a tunnel under a hill 160 m high, comes out onto a
  viaduct over a valley whose floor is at 40 m, and leaves the map in another tunnel under
  a hill 290 m high
- **THEN** the viaduct stands on a base between the ground heights at the two tunnel
  mouths, not on the line between the hills at the map's edges

#### Scenario: Cut end on a deck

- **WHEN** a piece of a deck at height 65 ends at a cut of code 1
- **THEN** its last vertex is not an anchor

### Requirement: Anchors at the surface height

With terrain, the ground height at an anchor of a road or rail line, from which decks and
trenches take their base, SHALL be the terrain file's surface height that the level
ribbons take; for an anchor beyond a cut, the surface height taken by the same bilinear rule
from the four grid points its terrain file holds for it. Piers, buildings, walls, trees and
the area layers stay on the drawn ground.

#### Scenario: Bridge end on a level road

- **WHEN** a bridge's deck starts where a level road ends
- **THEN** the deck's base at that vertex equals the road's height

#### Scenario: Anchor in a loaded neighbour

- **WHEN** an anchor beyond a cut lies in a loaded terrain tile
- **THEN** its height from the four stored points equals that tile's surface height there
  within 1 mm

### Requirement: Cut lines on terrain as one line

With terrain and a tile set, the loaded pieces of one cut line (one key in one layer,
ordered by their distance) SHALL be joined at their cut points into one line, which counts
as one part for the anchors and bases of decks and trenches and for the level roads' added
points, pulls and faces, so that a cut point between two loaded pieces is not an end. Each
piece SHALL draw its own stretch of that line.

#### Scenario: Deck across a tile edge

- **WHEN** a bridge deck crosses the border between two loaded tiles 20 m above a valley
  floor, its two ends on the ground in the two tiles
- **THEN** its base at the cut point lies on the line between the ground heights at its two
  ends, as for the uncut line, and the deck does not dip toward the valley at the border

#### Scenario: Road level across a tile edge

- **WHEN** a road on a hillside crosses the border between two loaded tiles
- **THEN** both pieces give the cut point the same height and pull at both edges of the
  ribbon, and the ribbon shows no step or gap at the border

#### Scenario: Piece without its neighbour

- **WHEN** a piece's cut end lies on the outer edge of the loaded tiles at height 0 and needs
  no anchor
- **THEN** that end is treated as a part's end, as at the edge of a single file

#### Scenario: Deck without its neighbour

- **WHEN** a piece's cut end lies on the outer edge of the loaded tiles off the ground
- **THEN** its base takes the anchor its tile holds beyond that end, and equals the base the
  piece has when its neighbour is loaded within 1 cm
