# Spec Delta

## MODIFIED Requirements

### Requirement: Ground from the terrain grid

With terrain, the ground SHALL be a mesh of points every `?terrainstep=` metres (20 m by
default, a whole multiple of the file's spacing), at the heights of the shaped ground, in place of the
flat ground plane, keeping the ground's role in the drawing order and the stencil. Squares in which it would leave a street
by more than 0.3 m, and those along a bank higher than 1 m, SHALL be cut finer, but not on a map drawn light.

#### Scenario: Mountain drawn

- **WHEN** the Kamikōchi overview is shown with terrain
- **THEN** the valley and the mountains around it are drawn as one ground surface

#### Scenario: Finer beside coarser

- **WHEN** a part of the ground drawn finer lies beside one drawn with the usual step
- **THEN** no gap and no step shows between them

### Requirement: Standing features on the ground

With terrain, each building SHALL stand at the lowest height of the shaped ground along
its outline; walls and template trees SHALL stand on the ground at each vertex and
position; piers SHALL reach from a deck's underside down to the ground below them.

#### Scenario: Building on a slope

- **WHEN** a building stands on ground that rises across its outline
- **THEN** its base is at the lowest of those heights and no part of its base floats

#### Scenario: Dip between two corners

- **WHEN** the ground dips between two corners of a long wall
- **THEN** the wall reaches down into the dip

### Requirement: Roads and rail level across on terrain

With terrain, every road or rail stretch on the ground (not a deck, ramp, trench or
tunnel) SHALL be drawn level across its width, at the height of the shaped ground's grid
under its centre line, interpolated bilinearly.

#### Scenario: Road along a slope

- **WHEN** a road drawn 10 m wide runs along a hillside that rises 50 % across it, with
  terrain
- **THEN** both edges of its ribbon lie at the height of the surface under its centre
  line, not 5 m apart

### Requirement: Points where the ground bends

With terrain, a level ribbon's line SHALL get as few points along each edge of the line as keep the
shaped ground's grid and the drawn ground, looked at every 5 m at most, within 0.1 m of the
straight line between two neighbouring points (0.5 m where the map is drawn light), and no points
where they are within it already.

#### Scenario: Road over a hump

- **WHEN** a road crosses a hump 3 m high and 40 m long on otherwise level ground
- **THEN** its centre line has points over the hump only and stays within 0.1 m of the surface at
  every place 5 m apart

#### Scenario: Road on level ground

- **WHEN** a straight road crosses level ground
- **THEN** its ribbon has no points but its own vertices

### Requirement: Anchors at the surface height

With terrain, the ground height at an anchor of a road or rail line, from which decks and
trenches take their base, SHALL be the height that the level ribbons take, and not the level of
water; for an anchor beyond a cut, the terrain file's height by the same bilinear rule
from the four grid points it holds for it. Piers, buildings, walls, trees and
the area layers stay on the drawn ground.

#### Scenario: Bridge end on a level road

- **WHEN** a bridge's deck starts where a level road ends
- **THEN** the deck's base at that vertex equals the road's height

#### Scenario: Bridge over a river

- **WHEN** a bridge ends on a quay beside a river that the shaped ground makes level
- **THEN** its deck lies as high as before the river was made level

#### Scenario: Anchor in a loaded neighbour

- **WHEN** an anchor beyond a cut lies in a loaded terrain tile
- **THEN** its height from the four stored points equals the height of that tile's file there
  within 1 mm

### Requirement: Cut and fill faces

The ground SHALL go over from the height of a street to its own beside it. Along each edge of a level ribbon that still lies 0.5 m or more
above or below the drawn ground beside it, an upright face pulled as the ribbon SHALL close the step, in the ground's colour darkened by the
factor 0.8; in the natural look it SHALL look like a wall of stone. Beside paths, stairs and tracks
the natural and the model look SHALL draw such a face from 3 m on only.

#### Scenario: Road on an embankment

- **WHEN** the ground lies 2 m below a level road's downhill edge
- **THEN** a wall reaches from that edge down to the ground

#### Scenario: Path across a lawn

- **WHEN** a path crosses a lawn whose drawn ground lies 1 m below it
- **THEN** the natural look draws the path on the lawn without a wall beside it

#### Scenario: Two turns of a hairpin

- **WHEN** one turn of a road lies a few metres above the next
- **THEN** each lies at its own height with a wall between them, and no bank covers the lower one
