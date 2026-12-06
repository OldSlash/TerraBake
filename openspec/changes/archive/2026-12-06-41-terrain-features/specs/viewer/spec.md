# Spec Delta

## ADDED Requirements

### Requirement: Cliffs drawn on the ground

The viewer SHALL draw each wall of kind cliff not as a body but as a dark rock-coloured
band 2 m wide lying on the ground along its line, on the terrain when it is drawn, without
writing depth, after the land use surfaces and before water.

#### Scenario: Cliff in a mountain area

- **WHEN** Kamikōchi is drawn with terrain
- **THEN** each cliff shows as a dark band on the slope along its line, and no wall body
  stands there

### Requirement: Terrain points read, not drawn

The viewer SHALL read the `terrain_points` layer and draw nothing from it.

#### Scenario: File with terrain points

- **WHEN** a file with terrain points is loaded
- **THEN** the page loads without error and draws no mark for them

## MODIFIED Requirements

### Requirement: Land use drawn

The viewer SHALL draw land use as flat surfaces with holes open, one colour per kind from
its table, with residential, commercial and industrial in one shared colour, rock grey,
scree a lighter grey and glacier white. Base kinds (all but sport, playground, plaza and
parking) SHALL be drawn after the ground and before the green layer; the surface kinds after
the forest and before water; all without writing depth, in two draw calls.

#### Scenario: Pitch in a park

- **WHEN** a sports pitch lies inside a park with forest over it
- **THEN** the pitch's colour shows over the park's and the forest's

#### Scenario: School under a park

- **WHEN** a park lies inside school grounds
- **THEN** the park's colour shows over the school's

#### Scenario: Scree above the forest

- **WHEN** a scree polygon lies above the tree line
- **THEN** it shows in its light grey, not in the ground colour or the sand colour
