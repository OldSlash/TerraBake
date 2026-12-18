# Viewer changes

## ADDED Requirements

### Requirement: Ordered road and terrain submissions

The viewer SHALL limit index updates and overdraw in large road and draped surface layers while preserving the order of visible triangles, their coordinates, class filters and stencil coverage. Unchanged selections SHALL reuse the active index buffer. Changes in camera or light visibility SHALL restore needed ranges.

#### Scenario: Overlapping classes

- **WHEN** a user hides and restores a road class while moving over terrain
- **THEN** the enabled ribbons, faces and bridge geometry return in the same order as in the source mesh

#### Scenario: Moving across a terrain edge

- **WHEN** a triangle crosses the edge of a visible region
- **THEN** the viewer retains it if its bounds intersect the camera or a relevant shadow refresh volume

### Requirement: Terrain shading with bounded height

The viewer SHALL avoid redundant work for low terrain where height-dependent shader contributions are known to vanish. It SHALL preserve slope shading, hill colours, the general mountain path and independent relief and shadow switches.

#### Scenario: Changing terrain

- **WHEN** moving from low terrain to a window that can include high mountains
- **THEN** the current surface selects the appropriate shading with no stale lowland program or pattern shift

#### Scenario: Lowland shadows

- **WHEN** relief is enabled with shadows on or off
- **THEN** the lowland path keeps its surface appearance and only the requested shadow state is used

#### Scenario: Returning to a cached program

- **WHEN** a user switches relief off and back on at the same pose
- **THEN** the viewer releases the disabled texture and restores the same shading as on initial display
