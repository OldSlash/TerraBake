# Spec Delta

## MODIFIED Requirements

### Requirement: Footbridges and their stairs

A footway, path or cycleway deck SHALL hold its height (its stairs and lifts are not in the
data), except where it ends at a road or railway on the ground or inside a line on the
ground, where it lies at 0, and except on a bridge it shares with a road, where "One height
across a bridge" gives it; it SHALL hold its height where it meets a tunnel. Steps SHALL
NOT hold a deck height: they are the way between the deck and the ground and climb at their
grade.

#### Scenario: Footbridge with stairs

- **WHEN** a level-1 footbridge ends at a flight of steps, also mapped as a level-1 bridge,
  whose lower end meets a sidewalk on the ground
- **THEN** the footbridge stays at 6.5 m to its end, the steps go down from 6.5 m at their
  grade, and the sidewalk stays at 0

#### Scenario: Sidewalk of a road bridge

- **WHEN** a sidewalk runs along a road bridge whose deck comes down toward its end
- **THEN** the sidewalk comes down with it

## ADDED Requirements

### Requirement: One height across a bridge

The walks that share a bridge with a road SHALL have, at every place along it, the height of the road beside them. The heights SHALL
come out the same in every chunk and at every tile edge.

#### Scenario: Walks beside a roadway

- **WHEN** a road bridge of level 3 comes down from 14.6 m to the ground and two walks of level 3 run along its edges
- **THEN** at every cross-section the walks have the height of the road, within a decimetre

### Requirement: What shares a bridge

A walk SHALL share the bridge of a road where both are on bridges of one level and the walk runs beside the road, nearly parallel, with
no more than the gap of the settings between their edges, over most of the way around the place. Two carriageways SHALL share a bridge only by an
outline that holds both, and not where one lies over the other. A railway shares none.

#### Scenario: Two bridges side by side

- **WHEN** two carriageways run side by side on bridges of one level and no outline holds both
- **THEN** each keeps the height it has by itself

#### Scenario: Decks above one another

- **WHEN** a road of level 2 runs along above a road of level 1
- **THEN** they are two decks, and the upper one clears the lower

### Requirement: Outline of a bridge

Where one outline of a bridge in the data holds a road and a walk, the gap between them MAY be wider, and the walk's level one higher or lower than
the road's if the outline holds no road of the walk's own level. A walk SHALL NOT take its height from an expressway without such an outline.

#### Scenario: Sidewalk drawn beneath its road

- **WHEN** an outline holds a road of level 2 and beside it a walk of level 1, and no road of level 1
- **THEN** the walk has the height of the road

### Requirement: One height for the carriageways of a bridge

The carriageways that share a bridge SHALL have one height at every place along it: of those of one level that of the widest, and between two
levels the higher one. None SHALL jump in height along its way, and none SHALL be led below the height it has by itself by one of another level.

#### Scenario: Carriageways of two levels

- **WHEN** an outline holds a carriageway of level 3 that comes down toward its end and beside it one of level 2 that stays up
- **THEN** both have the height of the upper one there, and neither goes down into the ground

### Requirement: A level that only orders the drawing

A stretch on a bridge shorter than 30 m that nothing crosses beneath, and that joins at both ends stretches of a lower level of which one is a
deck, SHALL take the height of what it joins and not a height of its own level.

#### Scenario: Stairs up to a sidewalk

- **WHEN** a flight of steps of level 2, a few metres long, joins the sidewalk of a bridge of level 1 at 6.5 m
- **THEN** its upper end lies at 6.5 m and no vertex of it lies higher

#### Scenario: Short bridge over another

- **WHEN** a stretch of level 2 as short as that crosses a road of level 1 without sharing a connector
- **THEN** it clears the road as before
