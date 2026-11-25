## MODIFIED Requirements

### Requirement: Fixed order of steps

Every feature SHALL pass the steps in this order: decode, densify long edges, project,
place span boundaries and set heights where the layer has them, clip, filter by metric
rules, simplify, round, clean, validate, set winding, assign to a block, sort, encode.

#### Scenario: Filter after projection

- **WHEN** a building's footprint is tested against the minimum area
- **THEN** the area is measured in projected metres, after clipping and before
  simplification

#### Scenario: Heights before clipping

- **WHEN** a ramp onto a deck inside the area starts on a segment outside the area
- **THEN** the heights are set on the whole segments before clipping, and the part of the
  ramp inside the area keeps its heights

#### Scenario: Densified before projecting

- **WHEN** a forest polygon has an edge 3 km long
- **THEN** the edge is divided into three pieces in degrees, and only then projected

### Requirement: Reproducible output

The same raw files, area file and settings SHALL give a byte-identical city file on every
run and on every system, Windows and Linux among them. Output order SHALL NOT depend on
the order of sets or on parallel work.

#### Scenario: Bake twice

- **WHEN** an area is baked twice with the same settings
- **THEN** the two city files have the same SHA-256

#### Scenario: Baked on Windows and on Linux

- **WHEN** Tokyo is baked from the same fetch, area file and settings on Windows and on
  Linux
- **THEN** the two city files, notices and id files have the same SHA-256, and the two
  reports are equal once their step times, memory peaks and the geodesic check of span
  boundaries (`placement_error_m`) are left out
