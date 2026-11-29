# Spec Delta

## ADDED Requirements

### Requirement: Nodes at a cut

A node SHALL go to every piece that holds its vertex, its vertex index counted from the
piece's first vertex. A node on a vertex of the line where a border cuts it SHALL be in
both pieces, as the last node of one and the first of the other. A point a cut adds SHALL
never be a node.

#### Scenario: Node on a border vertex

- **WHEN** a road has a connector on a vertex lying on the border between tiles (0, 0) and
  (1, 0)
- **THEN** its piece in (0, 0) holds that node on its last vertex, its piece in (1, 0) holds
  it on its first vertex, both cut ends are code 2, and both tiles give it the same x, y
  and height

#### Scenario: Border inside an edge

- **WHEN** a border crosses an edge between two nodes of a road
- **THEN** each piece holds the node on its side and none on the added point

### Requirement: Node numbers per tile

Each tile file SHALL number its own nodes from 0 in the order they first appear in it,
whatever the chunk, the number of workers or the other tiles of the bake.

#### Scenario: Same tile from two bakes

- **WHEN** one grid tile is baked for two areas whose chunks differ
- **THEN** both tile files have the same node numbers and the same bytes
