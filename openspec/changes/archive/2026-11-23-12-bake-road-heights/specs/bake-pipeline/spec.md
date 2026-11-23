## MODIFIED Requirements

### Requirement: Fixed order of steps

Every feature SHALL pass the steps in this order: decode, project, place span boundaries
and set heights where the layer has them, clip, filter by metric rules, simplify, round,
clean, validate, set winding, assign to a block, sort, encode.

#### Scenario: Filter after projection

- **WHEN** a building's footprint is tested against the minimum area
- **THEN** the area is measured in projected metres, after clipping and before
  simplification

#### Scenario: Heights before clipping

- **WHEN** a ramp onto a deck inside the box starts on a segment outside the box
- **THEN** the heights are set on the whole segments before clipping, and the part of the
  ramp inside the box keeps its heights
