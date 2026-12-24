# Spec Delta

## ADDED Requirements

### Requirement: Strips on the ground meet

Where roads or walks on the ground share a point of the data, their strips SHALL close there: no ground
shows in the angle between them on the outer side, in every look and at every width the look draws them.
An end that lies closed under what it meets already SHALL stay as it is.

#### Scenario: Bend between two segments

- **WHEN** two segments of a street meet end to end at an angle
- **THEN** the outer edge runs on around the bend without a notch

#### Scenario: Street into a wider one

- **WHEN** a side street ends on the line of a wider street
- **THEN** it reaches under that street's edge, without a gap and without showing on its far side

### Requirement: Decks meet

Where raised roads or walks share a point of the data at the same height and, drawn line by line, would have
a fault there, their decks SHALL be one surface there, with one outline: no gap, no overlap that blinks, no
parapet, side or end face across the way from one to the other.

#### Scenario: Walks over a lake

- **WHEN** the walks over the lake in Bangkok's `expressway` view are seen near by
- **THEN** each runs on through its bends and forks, with parapets along the outside alone

#### Scenario: Deck and ramp

- **WHEN** a bridge goes on as a ramp or as a road on the ground
- **THEN** the two surfaces meet at one height without a step, and the end of the parapet stands beside
  the way

### Requirement: Joined only where it is better

A point SHALL be joined in every look or in none. One whose lines have no fault when they are drawn by
themselves, or whose joint would bring a fault of its own, SHALL be drawn line by line, and so SHALL railways,
whatever they meet.

#### Scenario: Rail into its bridge

- **WHEN** a railway goes on from the ground onto its bridge
- **THEN** it is drawn as each of its lines is by itself

#### Scenario: Outer edge that runs on

- **WHEN** joining a fork of decks would break an outer edge that runs on straight
- **THEN** the fork is drawn line by line, with the parapets of each line

### Requirement: Real gaps stay

The viewer SHALL NOT close what the data leaves apart: ends that share no point of the data, or that
lie at different heights, stay as they are.

#### Scenario: Bridge over a road

- **WHEN** a bridge crosses a road without sharing a point with it
- **THEN** the two are drawn apart as before

#### Scenario: Walk that ends

- **WHEN** a raised walk ends and nothing begins at its last point
- **THEN** it ends there, closed by an end face

### Requirement: Joints across tiles and levels

A joint SHALL look the same in a joined file and in its tile set, at the full and at the simpler level
of detail, with terrain and without.

#### Scenario: Joint on a tile border

- **WHEN** two streets meet at a point near a border between two loaded tiles
- **THEN** the joint is drawn as in the joined file
