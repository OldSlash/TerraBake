## ADDED Requirements

### Requirement: Walls drawn

The viewer SHALL draw each wall as a thin body standing on the ground along its line, as
tall as its height, as wide as its kind's width in the viewer's table (wall 0.4 m,
retaining wall 0.8 m, city wall 2.5 m), in a stone colour for city walls and a concrete
colour otherwise, shaded like the buildings, using the depth buffer, in one draw call.

#### Scenario: City wall

- **WHEN** a city wall of height 6.0 m runs along a line
- **THEN** a stone wall 6 m tall and 2.5 m wide stands along it

#### Scenario: Walls switched off

- **WHEN** `?layers=` does not name `walls`
- **THEN** no wall is drawn
