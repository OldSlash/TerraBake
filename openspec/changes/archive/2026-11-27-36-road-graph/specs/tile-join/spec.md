# Spec Delta

## ADDED Requirements

### Requirement: Nodes joined

The join SHALL carry every node of the pieces into the joined rows, at the vertex that
holds it there. A node held by both pieces at a joint SHALL be held once. Nodes of
different tiles on one tile grid line at the same x and y SHALL become one node, whatever
their heights;
every other node SHALL stay apart. The joined file SHALL number its nodes anew, from 0 in
the order they first appear in it.

#### Scenario: Road across three tiles with a junction on a border

- **WHEN** a road cut into three pieces has a connector on a border vertex where a side
  road in the other tile ends, and the set is joined
- **THEN** the joined road holds that node once, the side road holds the same number on
  its end, and the file's numbers run from 0 without a gap

#### Scenario: Set without a graph

- **WHEN** a set baked with the graph off is joined
- **THEN** the joined file has no graph columns and the same bytes as a join before this
  change
