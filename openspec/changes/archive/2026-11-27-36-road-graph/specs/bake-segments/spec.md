# Spec Delta

## ADDED Requirements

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
