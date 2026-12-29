# Spec Delta

## ADDED Requirements

### Requirement: Vegetation respects visible boundaries

The position of each drawn trunk, mapped or generated, SHALL respect the full paved area at its level, including the space between the arms of a junction. A planted island SHALL remain eligible for trees.

#### Scenario: Planted island beside a turn

- **WHEN** trees stand inside a planted island and a candidate trunk falls on the turning lane beside it
- **THEN** the island keeps its trees and the lane has no trunk even where a crown overhangs it

### Requirement: Mapped trees beside the paved ground

A mapped tree whose trunk would stand on a way at its level, on the surface of a junction, in a house or in water SHALL be drawn at the
nearest place that is free of all of them, at most 6 m away, and SHALL be left out when there is none. The place SHALL be the same in every
look, in a joined file and in its tile set.

#### Scenario: Row of street trees under a wide roadway

- **WHEN** the trees of a street are mapped where the drawn roadway covers them
- **THEN** they stand beside it in their row, and none stands in a lane

#### Scenario: Tree beside a tunnel or under a high deck

- **WHEN** a tree is mapped over a tunnel, or under a deck 8 m up
- **THEN** it stands where it is mapped

#### Scenario: Narrow gap between a kerb and a walk

- **WHEN** the gap beside a kerb is too narrow for a trunk with room on both sides
- **THEN** the trunk stands at the very edge of the walk, and never at that of the roadway

#### Scenario: Tree on a plaza

- **WHEN** a tree is mapped on a plaza, a pitch or a parking lot, away from every way
- **THEN** it stays where it is mapped

### Requirement: Stated widths end at rows of trees

On the ground a stated width that is wider than that of the class SHALL end beside a row of mapped trees that runs along the way, of a
road as of a walk, and SHALL NOT become narrower than 0.8 of the width of the class. Where a one-way carriageway has such trees on one side
alone, its other side SHALL reach farther out than the side of the trees, but neither onto a walk beside it nor into the median towards another carriageway.

#### Scenario: Planted median between two carriageways

- **WHEN** both carriageways of a street state a width that reaches over the trees of the median between them
- **THEN** both end before the trees, and the median lies between them

#### Scenario: Carriageway with trees on one side

- **WHEN** a carriageway has a row of trees at its median and a walk along its other side
- **THEN** it ends before the trees, reaches farther out on the side of the walk, and leaves the walk free

#### Scenario: Trees that are no row

- **WHEN** one tree alone, or two at the end of a stretch, stand within a stated width
- **THEN** the road is drawn as wide as it was

### Requirement: Stable boundaries between visible surfaces

Where land, vegetation, paving and water meet, their visible boundaries SHALL remain stable during a pan or zoom. Removing an overlap SHALL preserve genuine narrow features and openings.

#### Scenario: River beside a wooded bank

- **WHEN** the camera moves along a narrow bank between woods and water
- **THEN** the bank remains visible while it can be resolved and no competing surface flashes across the water

#### Scenario: Edge across a tile boundary

- **WHEN** the same shore crosses two loaded tiles
- **THEN** the shore continues without a bright slit or duplicate strip and matches the joined view

## MODIFIED Requirements

### Requirement: No trees on roads or trails

The viewer SHALL leave out a template tree whose trunk would stand on the drawn ribbon of a road, rail or trail or on the surface of a
junction.

#### Scenario: Trail through forest

- **WHEN** a trail runs through a forest
- **THEN** no tree stands on the trail's ribbon, and trees stand on both sides
