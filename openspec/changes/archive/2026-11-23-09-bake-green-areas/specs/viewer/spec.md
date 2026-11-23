# Spec Delta

## ADDED Requirements

### Requirement: Green areas drawn

The viewer SHALL draw green areas as flat surfaces with holes open, park and grass in one
colour and forest in a darker one, after the ground and before water, with forest drawn
over park and grass, without writing depth.

#### Scenario: Forest in a park

- **WHEN** a forest lies inside a park
- **THEN** the forest's colour shows over the park's where they overlap

### Requirement: Template trees in forest

The viewer SHALL place trees by the format's placement rule and draw each as one template
(a cone on a short trunk) scaled by its size factor, as instances of a single mesh, using
the depth buffer.

#### Scenario: Same trees on reload

- **WHEN** the same file is loaded twice
- **THEN** the trees stand at the same positions with the same sizes

### Requirement: No trees on roads or trails

The viewer SHALL leave out a tree whose position lies on the drawn ribbon of a road,
rail or trail.

#### Scenario: Trail through forest

- **WHEN** a trail runs through a forest
- **THEN** no tree stands on the trail's ribbon, and trees stand on both sides
