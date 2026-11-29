# Spec Delta

## ADDED Requirements

### Requirement: Graph figures

With the graph on, the report of a set SHALL give the nodes, the node references in the
rows, the edges, the vertices kept only because they hold a node, the nodes on tile grid
lines (each once however many tiles hold it), and the connectors whose position along
their segment lies more than one unit from their vertex, with the largest such distance.

#### Scenario: Nodes on a border counted once

- **WHEN** a node lies on the border of two tiles of a set
- **THEN** the set's figures count it once among the nodes and once among the nodes on
  grid lines

#### Scenario: Graph off

- **WHEN** a set is baked with the graph off
- **THEN** its report holds no graph figures and the same bytes as before this change, run
  times and memory peaks aside
