## ADDED Requirements

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, which loads the terrain file next
to the city file (`<area>.terrain.parquet` for `<area>.city.parquet`), with
`?terrain=<path>`, or after the terrain switch is turned on. Without any of these it
SHALL draw exactly as before.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

### Requirement: Terrain file must belong to the city file

The viewer SHALL compare the terrain file's `origin`, `m_per_degree` and `box` with the
city file's and, when any differs, show an error naming the field and mark itself failed
without draping.

#### Scenario: Terrain of another area

- **WHEN** Tokyo's city file is loaded with Osaka's terrain file
- **THEN** the page shows an error naming `origin` and marks itself failed

### Requirement: Ground from the terrain grid

With terrain, the ground SHALL be a mesh of points every `?terrainstep=` metres (20 m by
default, a whole multiple of the file's spacing), at the file's heights, in place of the
flat ground plane, keeping the ground's role in the drawing order and the stencil.

#### Scenario: Mountain drawn

- **WHEN** the Kamikōchi overview is shown with terrain
- **THEN** the valley and the mountains around it are drawn as one ground surface

### Requirement: Flat layers lie on the ground

With terrain, the triangles of every flat layer (land use, green, water, ground ribbons,
trench openings, ghost tunnels) SHALL be cut along the ground mesh's edges and each of
their vertices SHALL take the ground mesh's height at it, so that no flat layer passes
below or above the ground surface. Their drawing order SHALL not change.

#### Scenario: River on a slope

- **WHEN** a water line crosses a slope of the Kamikōchi valley
- **THEN** it is drawn on the slope over its whole length, without parts hidden under the
  ground

### Requirement: Ground shaded by its slope

With terrain, the ground and the flat layers SHALL be drawn with the shade of the slope
under them, lit from the scene's sun, so that relief reads in a picture; level ground
SHALL keep the colour it has without terrain.

#### Scenario: Slope facing away from the sun

- **WHEN** a slope of Kamikōchi faces away from the sun
- **THEN** the ground and the forest on it are drawn darker than on level ground, and
  level ground in Tokyo is drawn in its colour without terrain

### Requirement: Standing features on the ground

With terrain, each building SHALL stand at the lowest ground height under the vertices of
its outline; walls and template trees SHALL stand on the ground at each vertex and
position; piers SHALL reach from a deck's underside down to the ground below them.

#### Scenario: Building on a slope

- **WHEN** a building stands on ground that rises across its outline
- **THEN** its base is at the lowest of those heights and no part of its base floats

### Requirement: Decks and trenches straight between their anchors

With terrain, a run of road or rail vertices between two anchors SHALL take as its base
the ground heights at the two anchors, interpolated by length along the line, plus its
file heights; vertices before a part's first anchor or after its last SHALL take that
anchor's ground height.

#### Scenario: Bridge over a valley

- **WHEN** a bridge crosses a valley whose floor lies 20 m below both ends
- **THEN** its deck runs straight from end to end at its file heights above that line,
  not down into the valley

### Requirement: Anchors of a line on the ground

With terrain, a road or rail line SHALL be anchored to the ground at every vertex whose
file height is 0 and at every tunnel mouth, a vertex where a tunnel stretch meets a
stretch that is not a tunnel. A part's first and last vertex SHALL be anchors only when
they do not lie inside a tunnel, and a part without any anchor SHALL be anchored at both.

#### Scenario: Line cut at the map's edge inside a tunnel

- **WHEN** a rail line enters the map in a tunnel under a hill 160 m high, comes out onto a
  viaduct over a valley whose floor is at 40 m, and leaves the map in another tunnel under
  a hill 290 m high
- **THEN** the viaduct stands on a base between the ground heights at the two tunnel
  mouths, not on the line between the hills at the map's edges

### Requirement: Camera on the ground

With terrain, the target of a named view and of `?cam=` SHALL lie at the ground height
under it.

#### Scenario: View in the mountains

- **WHEN** a named view of Kamikōchi is opened with terrain
- **THEN** the camera looks at the ground at its target, not at height 0 below it
