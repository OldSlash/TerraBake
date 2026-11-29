# Spec Delta

## ADDED Requirements

### Requirement: Graph columns

The segment layer (code 2) SHALL hold both or neither of two optional list columns,
`node_vertex` and `node` (LIST of INT32 with required elements). Per row they SHALL have the
same length:
the k-th node of the row lies on vertex `node_vertex[k]`, counted over the row's vertices
as span vertices are, and has the number `node[k]` in the file.

#### Scenario: Graph read back

- **WHEN** a road of five vertices with nodes 0, 1, 2 on vertices 0, 2, 4 is written and
  read
- **THEN** both readers return `node_vertex` 0 2 4 and `node` 0 1 2

#### Scenario: File without a graph

- **WHEN** a file's segment layer has neither column
- **THEN** both readers return the layer without them and without an error

### Requirement: Graph columns checked by the readers

A reader SHALL refuse a segment layer with only one of the two columns, a row whose two
lists differ in length, a `node_vertex` list that is not strictly increasing or holds an
index that is not a vertex of its row, and a negative node number.

#### Scenario: Node off its row

- **WHEN** a segment with six vertices holds a node on vertex 6
- **THEN** both readers fail with their format error naming the row group

#### Scenario: One column alone

- **WHEN** a segment layer has `node_vertex` and no `node`
- **THEN** both readers fail with their format error naming the row group

### Requirement: Node numbers checked by the readers

A reader SHALL refuse a file whose node numbers, read row by row in file order and within
a row in stored order, do not first appear as 0, 1, 2 and so on without a gap.

#### Scenario: Gap in the numbers

- **WHEN** the first row of a file holds the nodes 0 and 2 and no row holds 1 before them
- **THEN** both readers fail with their format error

### Requirement: Graph in the dump

The dump SHALL print the two columns as list columns, `attr node_vertex` and `attr node`
with their values in stored order.

#### Scenario: Nodes in the dump

- **WHEN** a road with nodes 0, 1, 2 on vertices 0, 2, 4 is dumped
- **THEN** its lines include `attr node 0 1 2` and `attr node_vertex 0 2 4`
