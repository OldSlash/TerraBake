## ADDED Requirements

### Requirement: Roads and rail level across on terrain

With terrain, every road or rail stretch on the ground (not a deck, ramp, trench or
tunnel) SHALL be drawn level across its width, at the height of the terrain file's
surface under its centre line, interpolated bilinearly in the file's grid.

#### Scenario: Road along a slope

- **WHEN** a road drawn 10 m wide runs along a hillside that rises 50 % across it, with
  terrain
- **THEN** both edges of its ribbon lie at the height of the surface under its centre
  line, not 5 m apart

### Requirement: Points where the ground bends

With terrain, a level ribbon's line SHALL get points every 5 m at most along each edge of
the line where the terrain file's surface or the drawn ground along the edge departs by
more than 0.1 m from the straight line between the edge's two ends, and no points where
neither does.

#### Scenario: Road over a hump

- **WHEN** a road crosses a hump 3 m high and 40 m long between two vertices 100 m apart
- **THEN** its centre line has points at most 5 m apart over the hump and stays within
  0.1 m of the surface between them

#### Scenario: Road on level ground

- **WHEN** a straight road crosses level ground
- **THEN** its ribbon has no points but its own vertices

### Requirement: Level roads not hidden by their own slope

Level ribbons SHALL be drawn after the ground without writing depth, in the ribbons'
drawing order, with every vertex moved toward the camera along its line of sight by its
pull: the most the drawn ground rises above the ribbon at the vertex's cross section and
at the neighbouring ones, plus 0.3 m, divided by the sine of the line of sight's angle
above the horizon, taken as at least 0.25. A vertex moved along its line of sight stays
on the same pixel.

#### Scenario: Road cut into a slope

- **WHEN** the drawn ground lies up to 3 m above a level road at its uphill edge and the
  road is seen from above
- **THEN** the road's whole width is drawn

#### Scenario: Road behind a ridge

- **WHEN** a ridge stands between the camera and a road, farther in front of the road
  along the line of sight than the road's pull
- **THEN** the ridge hides the road

### Requirement: Cut and fill faces

Along each edge of a level ribbon, wherever the edge lies more than 0.2 m above or below
the drawn ground, the viewer SHALL draw a face from the edge to the drawn ground, in the
ground's colour darkened by the factor 0.8, pulled as the ribbon.

#### Scenario: Road on an embankment

- **WHEN** the drawn ground lies 2 m below a level road's downhill edge
- **THEN** a face reaches from that edge down to the ground

### Requirement: Anchors at the surface height

With terrain, the ground height at an anchor of a road or rail line, from which decks and
trenches take their base, SHALL be the terrain file's surface height that the level
ribbons take. Piers, buildings, walls, trees and the area layers stay on the drawn
ground.

#### Scenario: Bridge end on a level road

- **WHEN** a bridge's deck starts where a level road ends
- **THEN** the deck's base at that vertex equals the road's height

### Requirement: Markings on level roads

With terrain and markings on, markings on stretches on the ground SHALL lie on the level
ribbon at its height at their place and SHALL be pulled as the ribbon; markings on decks
stay as they are.

#### Scenario: Crosswalk on a sloping street

- **WHEN** a crosswalk lies on a level road on a slope
- **THEN** its stripes lie at the road's height across the whole width

### Requirement: Level roads only with terrain

Without terrain the viewer SHALL draw roads, rail and markings exactly as before this
change.

#### Scenario: Views without terrain unchanged

- **WHEN** every named view is shot without terrain, with and without markings
- **THEN** each image equals the newest accepted image of the same view above the credit
  strip
