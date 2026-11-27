# road-graph Specification

## Purpose

The road and rail network of a city file as a graph: points where segments meet and the
stretches of segments between them, baked on request so that a reader gets the network's
connections without the raw data.

## Requirements

### Requirement: Graph on request

The bake SHALL write the graph only when the setting `[segments] graph` is true; it SHALL be
false when left out. With it false, every file of the bake SHALL have the same bytes as a
bake without the setting, and the tile header's settings SHALL not name it. With it true,
the header's segment settings SHALL hold `graph: true`.

#### Scenario: Off by default

- **WHEN** an area is baked with a `bake.toml` that has no `graph` setting
- **THEN** every tile, side file and index equals, byte for byte, a bake of the same fetch
  and settings before the graph existed

#### Scenario: On

- **WHEN** an area is baked with `[segments] graph = true`
- **THEN** every tile that holds segments has the columns `node_vertex` and `node` in its
  segment layer, and its header's segment settings hold `graph: true`

### Requirement: Nodes are connectors

With the graph on, every connector that a kept segment names SHALL be a node wherever a row
of that segment holds the connector's position. A node SHALL lie on a stored vertex of every
row that holds it: the vertex the height rules join the connector to.

#### Scenario: Side road in the middle of a segment

- **WHEN** a straight road of five vertices names connectors at 0, 0.5 and 1, and a side
  road ends at the connector at 0.5
- **THEN** the road's row holds three nodes, the middle one on the vertex at its middle,
  and the side road's row holds that same node number on its last vertex

#### Scenario: Bridge over a road

- **WHEN** a bridge crosses a road without a shared connector
- **THEN** the two rows share no node

### Requirement: Edges between neighbouring nodes

An edge SHALL be the stretch of a row's part between two consecutive nodes of that part.
Its length SHALL be the length of the stored vertices along it; it SHALL lead in both
directions, or only from the lower vertex index to the higher when the row is one-way. A
stretch from a node to a cut end continues in the piece of the same line key in the
neighbouring tile.

#### Scenario: One-way road

- **WHEN** a one-way road holds nodes on vertices 0 and 4
- **THEN** a reader finds one edge from the node on vertex 0 to the node on vertex 4, its
  length the sum of the four stored edges

#### Scenario: Two parts of one row

- **WHEN** a joined row has two parts, each with two nodes
- **THEN** a reader finds two edges, none between the parts

### Requirement: Node numbers

The nodes of one file SHALL be numbered from 0 without gaps, in the order they first appear
in the file: by row in file order, within a row by vertex. The same graph SHALL give the
same numbers on every system.

#### Scenario: First appearance

- **WHEN** the first row of a file holds two nodes and the second row holds the second of
  them and a new one
- **THEN** their numbers are 0 and 1, and 1 and 2

### Requirement: Nodes across tile borders

A node SHALL appear in more than one tile only when it lies on a tile grid line (x or y a
whole multiple of the tile edge in units). Across tiles, a node on a grid line SHALL be
identified by its x and y, not by its height, which may differ between the rows meeting at
it; no two distinct nodes on one grid line SHALL share x and y within a set or a strip.

#### Scenario: Junction on a border

- **WHEN** three roads meet at a connector exactly on the border between two tiles, one
  road in the west tile and two in the east tile
- **THEN** both tiles hold a node at that x and y, and a reader of the two tiles makes one
  node of them

#### Scenario: Footway beside a ramp on a border

- **WHEN** a road ramp and a footway on the ground share a connector on a tile border, the
  road holding it at 2.0 m and the footway at 0 m
- **THEN** a reader of the two tiles makes one node of them

### Requirement: The bake checks the graph

The bake SHALL stop, naming the place, before it writes anything, when two distinct
connectors would be one node: two connector ids with the same 64-bit key, or two connectors
on one tile grid line at the same x and y. The check SHALL cover the whole network a chunk
reads, so that a border shared with another chunk is seen from both sides.

#### Scenario: Two nodes in one place on a border

- **WHEN** two distinct connectors lie on one tile grid line at the same x and y
- **THEN** the bake fails, naming both connector ids and the point, and the set stays as it
  was

### Requirement: The same graph in tiles and in the joined file

The graph of a joined file SHALL be the graph of its tiles: the same nodes, with the pairs
on grid lines made one, and the same edges with the same directions. An edge's length SHALL
agree to within one coordinate unit for each cut it crosses, since the join drops the
points a cut added.

#### Scenario: Joined Tokyo

- **WHEN** Tokyo's set is baked with the graph on and joined
- **THEN** the nodes and edges a reader builds from the 100 tiles equal those it builds
  from the joined file, node for node by the places of its references, edge for edge by
  ends and direction, and every edge's lengths differ by at most one unit per cut it
  crosses
