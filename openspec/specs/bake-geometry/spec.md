# bake-geometry Specification

## Purpose

Defines the geometric steps every layer of the bake goes through, from WGS84 input to
integer coordinates in a local grid, so that all layers line up and every file is
reproducible.

## Requirements

### Requirement: Local projection from the south-west corner

Coordinates SHALL be projected to a local plane in metres with the WGS84 meridian and
prime-vertical radii taken at the latitude of the map box's centre, counted from the
box's south-west corner, x east and y north. The metres per degree of longitude and of
latitude SHALL be part of the output, so that a reader converts back without the radii.

#### Scenario: Corner at zero

- **WHEN** the south-west corner of the box is projected
- **THEN** its coordinates are (0, 0), and every point inside the box has x ≥ 0 and
  y ≥ 0

#### Scenario: Distances agree with the ellipsoid

- **WHEN** a thousand random point pairs inside a 10 km box are projected
- **THEN** the planar distance of each pair differs from its geodesic distance on the
  WGS84 ellipsoid by less than 0.1 %

#### Scenario: Round trip

- **WHEN** a point is projected and converted back with the stored metres per degree
- **THEN** it differs from the original by less than one millionth of a degree

### Requirement: Trigonometry only for the constants

The projection SHALL evaluate trigonometric functions only for the constants of the map
box; each vertex SHALL be converted with multiplications and additions only, so that
the result is the same on every platform.

#### Scenario: Same result twice

- **WHEN** the same input is projected twice
- **THEN** every output coordinate is bit-identical

### Requirement: Rounding to the unit

Projected coordinates SHALL be rounded to the coordinate unit by rounding to the nearest
integer with halves away from zero.

#### Scenario: Halves

- **WHEN** coordinates of 0.05 m and 0.15 m are rounded with a unit of 0.1 m
- **THEN** they become 1 and 2 units, not the even neighbours 0 and 2

### Requirement: Clipping by layer

Lines SHALL be cut at the map box. Area layers other than buildings SHALL be intersected
with the box. A building SHALL be kept whole when the centre of its bounding box lies
inside the box, and dropped otherwise.

#### Scenario: Building on the edge

- **WHEN** a building's bounding-box centre lies inside the box but part of its outline
  lies outside
- **THEN** the building is kept with its whole outline

#### Scenario: Line leaving the box

- **WHEN** a line runs from inside the box to outside it
- **THEN** it ends at the box edge

### Requirement: Simplification keeps protected vertices

Simplification SHALL use the tolerance set for the layer in `bake.toml` and SHALL never
remove a vertex marked as protected.

#### Scenario: Protected vertex on a straight run

- **WHEN** a protected vertex lies exactly on the straight line between its neighbours
- **THEN** it is still present after simplification and after cleaning

### Requirement: Valid rings or a counted drop

After rounding, each ring SHALL have at least three distinct vertices, a non-zero area
and no self-crossing. A ring that fails SHALL be retried from its unsimplified form; a
feature that still fails SHALL be dropped and counted under "invalid geometry".

#### Scenario: Simplification breaks a ring

- **WHEN** simplifying a thin building outline makes it cross itself after rounding
- **THEN** the unsimplified outline, rounded, is used instead, if it is valid

#### Scenario: Nothing valid remains

- **WHEN** neither form of a ring is valid
- **THEN** the feature is dropped and the count of "invalid geometry" grows by one

### Requirement: Winding and ring roles

An outer ring SHALL run counter-clockwise in the x-east, y-north frame and a hole
clockwise, with the closing vertex not repeated. Each ring SHALL also carry its role,
outer or hole. A MultiPolygon SHALL stay one feature with several outer rings.

#### Scenario: Hole after outer

- **WHEN** a polygon with one courtyard is baked
- **THEN** its outer ring runs counter-clockwise with role outer, followed by its hole
  running clockwise with role hole
