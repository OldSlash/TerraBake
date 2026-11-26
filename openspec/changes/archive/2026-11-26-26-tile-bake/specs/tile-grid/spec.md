## MODIFIED Requirements

### Requirement: Keys and distances of pieces

Each piece of a cut feature SHALL carry the feature's key, the first 8 bytes of the
SHA-256 of its Overture id in UTF-8 read as an unsigned big-endian integer, and its
distance as "Distance along the unsimplified line" gives it, in decimetres with halves away
from zero. An uncut feature SHALL carry neither key nor distance.

#### Scenario: Key from the id

- **WHEN** a road with the id `0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d` is cut
- **THEN** every piece of it carries the key 4099652992400148496

#### Scenario: Distances in order

- **WHEN** a straight road from x = 500 m to x = 3 000 m is cut by tiles of 1 000 m
- **THEN** its three pieces carry the distances 0, 5 000 and 15 000 decimetres

#### Scenario: Uncut line

- **WHEN** a line is not cut
- **THEN** it carries no key and no distance

## ADDED Requirements

### Requirement: Distance along the unsimplified line

A piece's distance SHALL be the position of its first point along the feature before
simplification and rounding, summed edge by edge from the first vertex, parts in order with
nothing between them: a stored vertex's own position, or for a point the cut added the
position of the last stored vertex before it plus the length to the point in whole units.
Without positions from the layer, the stored vertices are the line.

#### Scenario: Distance of a simplified line

- **WHEN** a road with a wiggle of 0.5 m before x = 1 000 m is simplified to a straight
  line and cut at x = 1 000 m by tiles of 1 000 m
- **THEN** the second piece's distance is the wiggled line's length up to the last stored
  vertex before the cut plus the straight length from it, not the simplified line's length

#### Scenario: Far end simplified otherwise

- **WHEN** the same long line is baked twice with different vertices kept 10 km from a
  tile, and the same stored vertices around the tile
- **THEN** its pieces in that tile carry the same distances
