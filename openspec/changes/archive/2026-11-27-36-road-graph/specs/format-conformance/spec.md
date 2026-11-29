# Spec Delta

## ADDED Requirements

### Requirement: Golden file with a graph

`testdata/golden/` SHALL hold a city file with a graph and its hand-written dump: a
junction of three segments, a segment with a node in its middle, a one-way road, a loop
whose first and last vertex are one node, a rail line, and a row of two parts. A golden
tile file SHALL hold a node on its border vertex.

#### Scenario: Graph golden file reads as written

- **WHEN** the golden file with a graph is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

### Requirement: Damaged graph variants

The tests SHALL derive from the golden file with a graph: a node on a vertex past its row,
two `node_vertex` values out of order, lists of different lengths in one row, one column
without the other, a negative node number and a gap in the numbers. Both readers SHALL
reject each with their format error and nothing else.

#### Scenario: Both readers reject a gap

- **WHEN** the variant with a gap in the node numbers is read by each reader
- **THEN** each raises its format error, and no other error, crash or hang occurs
