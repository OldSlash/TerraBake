## MODIFIED Requirements

### Requirement: Segment layer

A city file SHALL have a layer named `segments` holding, per feature: its parts with
their vertices, its kind (1 road, 2 rail), its class code, its subclass code, its spans,
each with a kind code, a value, and the first and last vertex index counted over the
feature's vertices, the height of each vertex in decimetres or none when every vertex lies
on the ground, and its one-way flag.

#### Scenario: Segment read back

- **WHEN** a rail segment with one bridge span over vertices 2 to 5 is written and read
- **THEN** both readers return kind 2, the rail class code, and one span of kind bridge
  from vertex 2 to vertex 5

#### Scenario: Heights read back

- **WHEN** a road segment of four vertices with heights 0, 33, 65, 65 and the one-way flag
  set is written and read
- **THEN** both readers return the heights 0, 33, 65, 65 and the flag true

### Requirement: Span kinds

The span kind code table SHALL be: 1 bridge (no value), 2 tunnel (no value), 3 order
(value: the drawing level, signed), 4 width (value: decimetres), 5 indoor (no value),
6 covered (no value). A reader SHALL keep and ignore spans of a kind it does not know.

#### Scenario: Negative order

- **WHEN** a span of kind order with value −1 is written and read
- **THEN** both readers return −1

#### Scenario: Indoor span

- **WHEN** a span of kind 5 over vertices 0 to 3 is written and read
- **THEN** both readers return an indoor span from vertex 0 to vertex 3

## ADDED Requirements

### Requirement: Height and one-way columns

The segment layer (code 2) SHALL add two more optional columns: `zs` (LIST of INT32 with
required elements), one signed height in decimetres per vertex of the feature in vertex
order over all its parts, or empty when every height is 0; and `oneway` (BOOLEAN).

#### Scenario: Segment on the ground

- **WHEN** a segment whose every vertex has height 0 is written
- **THEN** its `zs` list is empty, and both readers return height 0 for every vertex

### Requirement: Heights checked by the readers

A reader SHALL refuse a `zs` list that is neither empty nor as long as its feature's
vertex count.

#### Scenario: Heights of the wrong length

- **WHEN** a segment with six vertices holds a `zs` list of five values
- **THEN** both readers fail with their format error naming the row group

### Requirement: Heights and one-way in the dump

The dump SHALL print `zs` like any list column and `oneway` as `attr oneway true` or
`attr oneway false`.

#### Scenario: Deck in the dump

- **WHEN** a one-way segment with heights 0, 65, 65 is dumped
- **THEN** its lines include `attr oneway true` and `attr zs 0 65 65`
