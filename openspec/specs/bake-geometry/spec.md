# bake-geometry Specification

## Purpose

Defines the geometric steps every layer of the bake goes through, from WGS84 input to
integer coordinates in a local grid, so that all layers line up and every file is
reproducible.

## Requirements

### Requirement: Rounding to the unit

Projected coordinates SHALL be rounded to the coordinate unit by rounding to the nearest
integer with halves away from zero.

#### Scenario: Halves

- **WHEN** coordinates of 0.05 m and 0.15 m are rounded with a unit of 0.1 m
- **THEN** they become 1 and 2 units, not the even neighbours 0 and 2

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

### Requirement: Transverse Mercator around the anchor

Coordinates SHALL be projected with the transverse Mercator of EPSG method 9807 on the
WGS84 ellipsoid (a = 6 378 137 m, 1/f = 298.257223563), with its central meridian through
the area's anchor, its natural origin at the anchor, scale 1 and no false easting or
northing: x is the easting and y the northing from the anchor, in metres.

#### Scenario: Anchor at zero

- **WHEN** the anchor of an area is projected
- **THEN** its coordinates are (0, 0)

#### Scenario: Along the central meridian

- **WHEN** a point on the anchor's meridian, 1 000 m north of the anchor along the
  meridian as `geographiclib` measures it, is projected
- **THEN** it lies at x = 0 and within 1 mm of y = 1 000 m

#### Scenario: Distances agree with the ellipsoid

- **WHEN** 1 000 seeded random point pairs inside each test area's extent are projected
- **THEN** the planar distance of each pair differs from its geodesic distance on the
  WGS84 ellipsoid (`geographiclib`) by less than 1 µm per metre

#### Scenario: Wide area

- **WHEN** point pairs 1 km apart east to west, 50 km east of the anchor of Bangkok, are
  projected
- **THEN** their planar distance exceeds the geodesic one by less than 3.2 cm per km, and
  pairs on the anchor's meridian 250 km north of it differ by less than 1 mm per km

#### Scenario: Round trip

- **WHEN** a point within 1° of the anchor is projected and converted back with the
  inverse projection
- **THEN** it differs from the original by less than 1e-9 degree

### Requirement: Our own functions on the way to a file

Every sine, cosine, tangent, arctangent, arcsine, exponent, logarithm, hyperbolic function
or inverse hyperbolic function whose result reaches a baked file SHALL be the project's
own, computed with IEEE 754 addition, subtraction, multiplication, division and square
root only, with fixed argument reduction and a fixed order of operations. Norms SHALL be
the square root of the sum of squares. Constants of the area SHALL be computed the same
way.

#### Scenario: Pinned bits

- **WHEN** the tests evaluate each of these functions and the forward and inverse
  projection on their fixed set of seeded inputs
- **THEN** the bit patterns of the results equal those recorded in the tests, on Windows
  and on Linux

#### Scenario: No library function in the bake path

- **WHEN** a Rust module of the native baker that writes or computes what a baked file
  holds calls a trigonometric, hyperbolic, exponential or logarithmic method of `f64`,
  `hypot` or `powf`
- **THEN** the test that reads those modules fails, naming the module and the line

#### Scenario: Close to the system's own

- **WHEN** each of our functions is compared with the Rust standard library's `f64`
  function on seeded inputs over the range the bake uses it in
- **THEN** no result differs by more than 4 units in the last place

### Requirement: Long edges densified

Before projection, every edge of a line or ring whose ellipsoid length exceeds 1 000 m
SHALL be divided, in degrees, into the fewest equal pieces no longer than 1 000 m, the new
vertices interpolated linearly in longitude and latitude. Simplification MAY remove them
again where the bend stays within the layer's tolerance.

#### Scenario: Edge of 2.5 km

- **WHEN** a water line has one edge 2 500 m long
- **THEN** it is projected as three pieces, whose new vertices lie on the line that is
  straight in degrees

#### Scenario: Short edges untouched

- **WHEN** every edge of a building is shorter than 1 000 m
- **THEN** no vertex is added to it

### Requirement: Parts on another side of the globe left out

A part of a polygon SHALL be left out before it is projected when every point of it lies more than 60° of a
great circle or 90° of longitude from the central meridian of the grid, all on one side of the meridian. A
feature with no other part SHALL be counted as outside the tiles. No other part SHALL be left out for its
distance.

#### Scenario: A part 90 degrees away

- **WHEN** a polygon has one part in the area and one on the equator about 90° of longitude away
- **THEN** the bake succeeds, and the map holds what it holds of the near part alone

#### Scenario: A part half way round the globe

- **WHEN** a polygon has a part about 180° of longitude away on the latitude of the area
- **THEN** nothing of that part is in the map

#### Scenario: Across the 180th meridian

- **WHEN** an area lies beside the 180th meridian and a polygon it reads has a part just across it, written
  with a longitude of the other sign
- **THEN** that part is in the map at its place
