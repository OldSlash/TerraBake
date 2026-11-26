## ADDED Requirements

### Requirement: Heights on the network around a chunk

Before any line is cut, the heights of the segments a chunk writes SHALL be set by the
rules of this capability on the network of every fetched segment whose bounding box
overlaps the chunk's tiles widened on every side by `[tiles] margin_m`, at the area's
edges as anywhere else, so that a segment gets the same heights in every chunk that holds
a piece of it.

#### Scenario: Ramp from outside the area

- **WHEN** a ramp in an area's edge tile rises toward a portal that lies 1 km outside the
  area
- **THEN** the ramp's pieces in the edge tile take the heights the portal pins, as they
  would deep inside a larger area

#### Scenario: Segment in two chunks

- **WHEN** a viaduct crosses the border between two chunks
- **THEN** its pieces on both sides of that border have the same height at the cut point

### Requirement: Reach of the height rules

Every bound the height rules give a node SHALL come from a path along the network whose
allowance, its grade times its length summed edge by edge, is at most `[heights] reach_m`
(1 400 m) times the lowest grade of `[heights]`, and the search SHALL pass only nodes that
a height other than 0 reaches within that allowance; so a vertex's height depends only on
the network within twice `reach_m` of it. The bake SHALL refuse a `[tiles] margin_m` below
twice `reach_m`, naming both values.

#### Scenario: Network beyond the reach

- **WHEN** segments are added to a network, every vertex of them farther than twice
  `reach_m` from every vertex of a given segment
- **THEN** that segment's heights do not change

#### Scenario: Margin below twice the reach

- **WHEN** `bake.toml` sets `reach_m` to 1 600 m and `margin_m` to 3 000 m
- **THEN** the bake stops before reading, naming both values

### Requirement: Humps at crossings

The crossing point of a deck that must be raised SHALL be a vertex of the deck's line, and
the deck SHALL be raised there to the height the crossing needs and SHALL come back to its
target on both sides at its grade. The lower line's height at the point SHALL include the
humps of its own crossings that reach it, levels settled from the lowest up.

#### Scenario: Hump on a footbridge

- **WHEN** a level-1 footbridge, 6.5 m high, crosses a level-0 railway
- **THEN** it is 6.6 m high at the crossing (6.0 m clearance over rail plus 0.6 m
  thickness) and comes back to 6.5 m at 8 % within 1.25 m on each side

## MODIFIED Requirements

### Requirement: Clearance where lines cross

Where two kept segments cross without sharing a connector and their stretches have
different levels, the underside of the higher one (its height minus its deck thickness,
1.5 m or 0.6 m for footways, paths, cycleways and steps) SHALL lie at the crossing point
at least the lower one's clearance above it: 5.0 m over roads, 6.0 m over rail, 2.5 m over
footways, paths, cycleways and steps; a deck that does not clear is raised by "Humps at
crossings".

#### Scenario: Road over rail

- **WHEN** a level-1 road bridge crosses a level-0 railway
- **THEN** its deck is at least 7.5 m high at the crossing point (6.0 m clearance plus 1.5 m
  thickness)

#### Scenario: Long viaduct over one railway

- **WHEN** a level-1 motorway viaduct 5 km long crosses one level-0 railway in its middle
- **THEN** it is 7.5 m high at the crossing, comes down at 5 % to 6.5 m within 20 m on
  each side, and holds 6.5 m elsewhere

#### Scenario: Three levels stacked

- **WHEN** decks of levels 1, 2 and 3 cross above the same road
- **THEN** each deck's underside clears the deck below it by the clearance of that deck's
  class, and the report counts the decks raised
