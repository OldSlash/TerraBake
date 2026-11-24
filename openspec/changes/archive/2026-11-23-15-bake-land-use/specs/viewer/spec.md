## ADDED Requirements

### Requirement: Land use drawn

The viewer SHALL draw land use as flat surfaces with holes open, one colour per kind from
its table, with residential, commercial and industrial in one shared colour. Base kinds
(all but sport, playground, plaza and parking) SHALL be drawn after the ground and before
the green layer; the surface kinds after the forest and before water; all without writing
depth, in two draw calls.

#### Scenario: Pitch in a park

- **WHEN** a sports pitch lies inside a park with forest over it
- **THEN** the pitch's colour shows over the park's and the forest's

#### Scenario: School under a park

- **WHEN** a park lies inside school grounds
- **THEN** the park's colour shows over the school's

### Requirement: No trees on open surfaces

The viewer SHALL leave out a template tree whose position lies inside a land use feature
of kind sport, playground, plaza or parking.

#### Scenario: Playground in forest

- **WHEN** a playground lies inside a forest polygon
- **THEN** no tree stands on the playground, and trees stand in the forest around it
