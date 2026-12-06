# Spec Delta

## ADDED Requirements

### Requirement: Infrastructure whole by the centre of its box

An infrastructure feature, point, line or area, SHALL be stored whole and once, in the tile
that owns the centre of its bounding box, computed as for buildings; it SHALL NOT be cut or
clipped at a tile border and MAY reach past the tile. Each tile SHALL record the largest
such overhang of its infrastructure as it does for its buildings.

#### Scenario: Power line across tiles

- **WHEN** a power line runs across three tiles
- **THEN** it is stored once, whole, in the tile owning the centre of its box, and that
  tile's overhang covers it
