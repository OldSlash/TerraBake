# Spec Delta

## ADDED Requirements

### Requirement: Seam agreement across independent runs
For adjacent tiles of one strip with matching inputs, release, grid and settings, the completed shared border SHALL give the same cut points, line keys, heights, cut codes, span continuity and resolved anchors whether baked together, in either order or after a restart. Comparisons SHALL use stored integer coordinates. The existing polygon edge exceptions and strip boundaries remain unchanged.

#### Scenario: A deck crosses a piece boundary
- **WHEN** the same elevated crossing is baked as one piece, as two pieces in both orders and with a stop between them
- **THEN** after seam completion each result passes the shared-edge check and the paired ends and anchors match the uninterrupted reference

#### Scenario: Displaced crossing
- **WHEN** the cut endpoint on one side of a completed shared line is displaced by one stored coordinate unit as measured from its neighbour
- **THEN** the seam check reports both tile addresses, the layer, the line key and both positions

#### Scenario: Missing neighbour
- **WHEN** a cut end has no adjacent tile in the selected grid
- **THEN** the checker records the boundary as open and does not fabricate a matching endpoint
