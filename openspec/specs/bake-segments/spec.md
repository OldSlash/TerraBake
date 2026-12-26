# bake-segments Specification

## Purpose

Defines how Overture road and rail segments become the segment layer: which are kept,
where their flags come from, and how what changes along a segment is kept as spans
without cutting the segment.

## Requirements

### Requirement: What is kept

Segments of subtype road and rail SHALL be kept when their class is in the list set in
`bake.toml` (all classes by default). Segments of subtype water SHALL be dropped and
counted as "ferry route".

#### Scenario: Ferry route

- **WHEN** a segment has subtype water
- **THEN** it is dropped and counted under "ferry route"

### Requirement: Flags by subtype

Bridge, tunnel, indoor and covered flags of a road SHALL be read from `road_flags`, and
those of rail from `rail_flags`.

#### Scenario: Rail bridge

- **WHEN** a rail segment has `is_bridge` in `rail_flags` over part of its length
- **THEN** the baked segment has a bridge span over that part

#### Scenario: Indoor footway

- **WHEN** a footway has `is_indoor` in `road_flags` over its whole length
- **THEN** the baked segment has one indoor span over all its vertices

### Requirement: Segments stay whole

A segment SHALL be one feature in the layer. A segment that leaves and re-enters the map
box SHALL be one feature with several parts.

#### Scenario: Leaving and re-entering

- **WHEN** a segment crosses the box edge twice
- **THEN** it is one feature with two parts, and it is counted once as written

### Requirement: Rules become spans

Each flag, level and width rule SHALL become a span with a kind (bridge, tunnel, order,
width, indoor, covered), a value where the kind has one, and the first and last vertex of
the stretch it covers. A rule without a range SHALL cover the whole segment. Spans MAY
overlap. A missing level SHALL mean order 0 and add no span.

#### Scenario: Overlapping rules

- **WHEN** a segment has a bridge flag over 0.2–0.6 and level 1 over 0.4–0.9
- **THEN** it has a bridge span and an order span with value 1, each bounded by marked
  vertices at those positions

#### Scenario: Covered rail

- **WHEN** a rail segment has `is_covered` in `rail_flags` over 0.1–0.3
- **THEN** it has a covered span bounded by marked vertices at those positions

### Requirement: Boundaries placed by the confirmed measure

A range boundary SHALL be placed at its fraction of the segment's length measured as the
data report of change 02 confirmed (geodesic on WGS84 unless the report corrected it),
before clipping and simplification. A boundary within one coordinate unit of an existing
vertex SHALL use that vertex; otherwise a vertex is inserted and marked.

#### Scenario: Boundary near a vertex

- **WHEN** a boundary falls 0.04 m from an existing vertex with a unit of 0.1 m
- **THEN** that vertex becomes the boundary and no vertex is inserted

#### Scenario: Placement checked

- **WHEN** boundaries of a sample of real segments are compared with their exact
  geodesic positions
- **THEN** each lies within one coordinate unit plus 0.1 m of its exact position

### Requirement: Spans survive clipping and simplification

Marked boundary vertices SHALL never be removed by simplification or cleaning. Clipping
SHALL trim spans with the line, and a span left with no length SHALL be dropped and
counted.

#### Scenario: Bridge cut by the box

- **WHEN** a bridge span runs across the box edge
- **THEN** the baked span ends at the edge vertex and still starts at its first vertex

### Requirement: Width in decimetres

A width rule SHALL become a width span with the edge-to-edge width in decimetres, except where "Width of a bridge road from its
lanes" gives another.

#### Scenario: Width rule

- **WHEN** a segment has a width of 7.5 m over its whole length and lies on the ground
- **THEN** it has one width span with value 75 over all its vertices

### Requirement: One-way from access restrictions

A road segment SHALL be marked one-way when one of its access restrictions denies access
when travelling against the line's direction (heading backward) with no condition of mode,
vehicle, time, use, recognition or range. Every other road and every rail segment SHALL be
marked not one-way.

#### Scenario: Motorway carriageway

- **WHEN** a motorway segment denies access heading backward without any condition
- **THEN** its one-way flag is true

#### Scenario: Bicycles only

- **WHEN** a road denies access heading backward only for bicycles
- **THEN** its one-way flag is false

### Requirement: Node vertices survive simplification

With the graph on, the vertex the height rules join each connector to SHALL be marked like
a span boundary: simplification and cleaning SHALL never remove it. With the graph off, no
vertex SHALL be marked for a connector.

#### Scenario: Connector on a straight stretch

- **WHEN** a straight road of five vertices names a connector at its middle vertex, and
  the simplification tolerance would drop that vertex
- **THEN** with the graph on the baked road keeps the middle vertex and holds a node there;
  with the graph off it keeps two vertices and holds no node

#### Scenario: Connector at a ramp end

- **WHEN** a connector lies on the vertex where a ramp ends
- **THEN** the baked row holds one vertex there, with the ramp's height and the node

### Requirement: Width of a bridge road from its lanes

Where the fetched data gives the number of lanes of a stretch of road on a bridge, the stretch SHALL have a width span with the
lanes times the lane width of the settings plus a shoulder on either side. The lanes SHALL be taken for the stretch of the segment
that names the same source record, and SHALL NOT be guessed for any other. The width SHALL go on for 30 m on the ground beyond
the bridge, so that the deck does not end in a step.

#### Scenario: Five lanes one way

- **WHEN** a one-way primary road crosses a bridge, its record gives five lanes and the settings 3.25 m a lane and 0.5 m a shoulder
- **THEN** its stretch on the bridge has a width span with value 173, 17.25 m rounded half away from zero

#### Scenario: Ramp of one lane

- **WHEN** a motorway ramp on a bridge has one lane
- **THEN** it is 4.3 m wide in the file and not as wide as a carriageway of its class

#### Scenario: No lanes known

- **WHEN** a bridge road has no number of lanes in the data
- **THEN** its width is what it was before this rule

#### Scenario: End of the bridge

- **WHEN** a bridge of five lanes goes on as a street of the same segment
- **THEN** the width span of the bridge ends 30 m beyond it

### Requirement: Stated width of a whole street

On a stretch of bridge road whose lanes are known, a width the data states SHALL be kept only where it is no more than the settings
allow for each lane, since it is often that of the whole street; else the width from the lanes SHALL take its place.

#### Scenario: Width of the whole street

- **WHEN** a bridge road of two lanes states a width of 30.5 m
- **THEN** the stated width is replaced by that of its lanes

#### Scenario: Stated width that fits

- **WHEN** a bridge road of two lanes states a width of 8 m
- **THEN** it keeps the 8 m

### Requirement: Bridge widths in the report

The report SHALL give the metres of bridge road with a width from lanes, with a stated width that was kept or replaced, and with
unknown lanes, and the number of rows whose lanes are not a whole number above 0, which SHALL be left out.

#### Scenario: Lanes that are no number

- **WHEN** a bridge row gives its lanes as "2;3"
- **THEN** no width comes from it, and the report counts it
