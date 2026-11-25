## MODIFIED Requirements

### Requirement: Walls along moats

The inspection SHALL give, per barrier class among wall, retaining wall and city wall,
the length that lies within 5 m of a water polygon of class moat, measured in the area's
projection (`bake-geometry`, "Transverse Mercator around the anchor").

#### Scenario: Castle walls found

- **WHEN** the inspection of an area with moats is read
- **THEN** it gives the length of each wall class within 5 m of a moat, and that length is
  not larger than the class's whole length

## ADDED Requirements

### Requirement: One projection for every measure

Every length and area the inspection gives in metres SHALL be measured in the area's
projection, the one the bake uses; the inspection SHALL keep no plane of its own.
`geographiclib` SHALL stay the reference of the range-measure check.

#### Scenario: Forest area of the mountain area

- **WHEN** the inspection of Kamikōchi gives its forest areas
- **THEN** they are measured in the transverse Mercator of Kamikōchi's anchor, within the
  box
