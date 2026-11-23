# Spec Delta

## ADDED Requirements

### Requirement: Segment layer

A city file SHALL have a layer named `segments` holding, per feature: its parts with
their vertices, its kind (1 road, 2 rail), its class code, its subclass code, and its
spans, each with a kind code, a value, and the first and last vertex index counted over
the feature's vertices.

#### Scenario: Segment read back

- **WHEN** a rail segment with one bridge span over vertices 2 to 5 is written and read
- **THEN** both readers return kind 2, the rail class code, and one span of kind bridge
  from vertex 2 to vertex 5

### Requirement: Span kinds

The span kind code table SHALL be: 1 bridge (no value), 2 tunnel (no value), 3 order
(value: the drawing level, signed), 4 width (value: decimetres). A reader SHALL keep and
ignore spans of a kind it does not know.

#### Scenario: Negative order

- **WHEN** a span of kind order with value −1 is written and read
- **THEN** both readers return −1

### Requirement: Road and rail class tables

The specification SHALL hold one code table for road classes and one for rail classes,
taken from the classes Overture documents and change 02 counted, with 0 for unknown and
a separate subclass table that includes the link subclass.

#### Scenario: Link road

- **WHEN** a road segment has the subclass link
- **THEN** it carries the link subclass code from the table

### Requirement: Segment columns

The segment layer (code 2) SHALL add three optional columns: `class` and `subclass`
(INT32, logical unsigned INT 8) and `spans` (LIST of INT32 with required elements). Its
kind code (1 road, 2 rail) SHALL be the common column `kind`, and `class` SHALL be read in
the road or the rail class table by that kind. `spans` SHALL hold four values per span,
in order: kind code, value (0 for kinds without a value), first vertex and last vertex.

#### Scenario: Class by kind

- **WHEN** a segment has kind 2 and class 3
- **THEN** it is a subway, from the rail class table

### Requirement: Spans checked by the readers

A reader SHALL refuse a `spans` list whose length is not a multiple of four, or a span
whose first vertex is negative, after its last vertex, or whose last vertex is not a
vertex of its feature.

#### Scenario: Span outside its feature

- **WHEN** a segment with six vertices holds a span whose last vertex is 6
- **THEN** both readers fail with their format error naming the row group

### Requirement: Dump of a list column

The dump SHALL print a list column as `attr <column>` followed by each value, separated
by single spaces, in stored order; an empty list as `attr <column>` alone.

#### Scenario: Spans in the dump

- **WHEN** a rail segment with one bridge span over vertices 2 to 5 is dumped
- **THEN** its lines include `attr spans 1 0 2 5`

### Requirement: Road class codes

The road class code table SHALL be: 0 unknown, 1 motorway, 2 trunk, 3 primary,
4 secondary, 5 tertiary, 6 residential, 7 living_street, 8 unclassified, 9 service,
10 pedestrian, 11 footway, 12 steps, 13 path, 14 track, 15 cycleway, 16 bridleway. A
class value the table does not hold SHALL be written as 0.

#### Scenario: Footway

- **WHEN** a road segment of class footway is baked
- **THEN** its class code is 11

### Requirement: Rail class codes

The rail class code table SHALL be: 0 unknown, 1 standard_gauge, 2 narrow_gauge,
3 subway, 4 light_rail, 5 monorail, 6 tram, 7 funicular.

#### Scenario: Tram

- **WHEN** a rail segment of class tram is baked
- **THEN** its class code is 6

### Requirement: Subclass codes

The subclass code table SHALL be: 0 none, 1 link, 2 sidewalk, 3 crosswalk,
4 parking_aisle, 5 driveway, 6 alley, 7 cycle_crossing.

#### Scenario: Sidewalk

- **WHEN** a footway with subclass sidewalk is baked
- **THEN** its subclass code is 2

## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`; 0 is unknown. The header's
`layers` object and the dump SHALL use these names. A reader SHALL return rows of a layer
code it does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 9
- **THEN** the reader returns them as layer `layer9` and reads the rest of the file
