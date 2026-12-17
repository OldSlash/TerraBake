# Viewer changes

## ADDED Requirements

### Requirement: Conservative visibility within draws

The viewer SHALL exclude out-of-view groups of trees, piers and large indexed layers from ordinary camera submissions without changing tree placement or removing visible geometry. The retained primitives SHALL preserve the drawing order of overlapping flat layers. Shadow updates SHALL include casters outside the visible camera that can affect the shadow projection.

#### Scenario: Forest close-up

- **WHEN** the camera frames a small part of a large forest
- **THEN** fewer instances than the loaded tree count are submitted in a single instanced tree draw and the visible trees keep their original shapes and positions

#### Scenario: Camera and class changes

- **WHEN** a user moves, hides a road class and then restores it
- **THEN** the camera sees the currently enabled ribbons and piers, including previously culled groups

#### Scenario: Shadows from the edge

- **WHEN** shadows are updated with an off-screen caster in the shadow volume
- **THEN** its shadow is retained on the visible map

### Requirement: Batched tile assembly

The viewer SHALL retain independent motion for loaded tiles and use grouped submissions for compatible moving surfaces on browsers with WEBGL_multi_draw. It SHALL release temporary buffers at completion or cancellation and retain individual tile rendering on browsers without the extension.

#### Scenario: Finishing assembly

- **WHEN** an assembly finishes or is interrupted
- **THEN** the temporary batches are released and the ordinary merged map returns

## MODIFIED Requirements

### Requirement: Buildings by 2 km squares

The viewer SHALL group buildings by the square of 2 000 m counted from the system's origin that holds their bounding-box centre, half the sum of their extremes rounded down in units. It SHALL combine the squares in deterministic order into one indexed building draw per pass. A building SHALL appear once with no cuts at tile boundaries.

#### Scenario: Building past its tile

- **WHEN** a building reaches into an adjacent tile and both are loaded
- **THEN** the building is drawn once and its wall and roof remain intact

#### Scenario: Same building meshes

- **WHEN** the buildings of Tokyo's set and of its joined file are built
- **THEN** both have the same full geometry and vertex order

### Requirement: Ground meshes of a tile set

The viewer SHALL build terrain only over loaded tiles as specified in "Ground from the terrain grid". It SHALL batch their ranges in one ground mesh with bit-identical coordinates and heights on shared borders. The terrain step SHALL divide the tile edge.

#### Scenario: No crack at a tile edge

- **WHEN** neighbouring terrain ranges are batched
- **THEN** the border vertices coincide and no gap is visible

#### Scenario: Sparse tile set

- **WHEN** the loaded tiles leave a hole
- **THEN** the batch contains no ground faces for the missing tile

#### Scenario: Step that does not divide the tile

- **WHEN** a set of 1 000 m tiles is opened with `?terrain=1&terrainstep=30`
- **THEN** the page shows an error naming the step and tile edge and marks itself failed
