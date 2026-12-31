# bake-geometry

## ADDED Requirements

### Requirement: Parts on another side of the globe left out

A part of a polygon SHALL be left out before it is projected when every point of it lies more than 60° of a
great circle or 90° of longitude from the central meridian of the grid, all on one side of the meridian. A
feature with no other part SHALL be counted as outside the tiles. No other part SHALL be left out for its
distance.

#### Scenario: A part 90 degrees away

- **WHEN** a polygon has one part in the area and one on the equator about 90° of longitude away
- **THEN** the bake succeeds, and the map holds what it holds of the near part alone

#### Scenario: A part half way round the globe

- **WHEN** a polygon has a part about 180° of longitude away on the latitude of the area
- **THEN** nothing of that part is in the map

#### Scenario: Across the 180th meridian

- **WHEN** an area lies beside the 180th meridian and a polygon it reads has a part just across it, written
  with a longitude of the other sign
- **THEN** that part is in the map at its place
