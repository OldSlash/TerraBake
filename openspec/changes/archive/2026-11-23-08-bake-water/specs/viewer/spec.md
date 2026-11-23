# Spec Delta

## ADDED Requirements

### Requirement: Water drawn

The viewer SHALL draw water polygons as flat surfaces with their holes open, and water
lines as ribbons with a width per kind from its table, both in one water colour, after
ground and green areas and before roads, without writing depth.

#### Scenario: Island in a moat

- **WHEN** a moat polygon with an island is drawn
- **THEN** the island shows the ground or green beneath, not water

#### Scenario: Bridge over water

- **WHEN** a raised bridge crosses a river polygon
- **THEN** the bridge is drawn above the water and the water below it is visible from
  the side
