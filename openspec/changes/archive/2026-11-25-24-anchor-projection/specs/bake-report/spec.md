## ADDED Requirements

### Requirement: Area figures

The report SHALL give the area's anchor, its size and extent in metres, the block grid,
and the largest distance in metres by which the area's outline reaches past the box its
data was fetched for, measured in the area's projection on points of the outline at most
10 m apart.

#### Scenario: Area of Tokyo

- **WHEN** the bake report of Tokyo is read
- **THEN** it gives the anchor 139.753, 35.685, the size 10 000 × 10 000 m, and how far
  the area reaches past the fetched box

#### Scenario: Area inside its box

- **WHEN** an area's outline lies wholly inside the fetched box
- **THEN** the report gives 0 for that distance

### Requirement: Sums in a fixed order

Sums of floating-point numbers that reach the report, such as the water areas before and
after merging, SHALL be computed in a fixed order that does not depend on the CPU.

#### Scenario: Water areas on two systems

- **WHEN** Tokyo is baked on Windows and on Linux
- **THEN** the water figures of the two reports are equal
