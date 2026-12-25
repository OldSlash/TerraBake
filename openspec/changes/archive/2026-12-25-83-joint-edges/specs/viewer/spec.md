# Spec Delta

## MODIFIED Requirements

### Requirement: Joined only where it is better

A point SHALL be joined in every look or in none. One whose lines have no fault when they are drawn by
themselves SHALL be drawn line by line, and so SHALL railways, whatever they meet. A joint off the ground SHALL be
compared, as it is seen, with its lines drawn by themselves, and SHALL be given up where it uncovers ground that was
covered, leaves the edge of a deck without its parapet, adds steps or lays a line over itself.

#### Scenario: Rail into its bridge

- **WHEN** a railway goes on from the ground onto its bridge
- **THEN** it is drawn as each of its lines is by itself

#### Scenario: Outer edge that runs on

- **WHEN** joining a fork of decks would break an outer edge that runs on straight
- **THEN** the fork is drawn line by line, with the parapets of each line

#### Scenario: Ramp that begins under the ground

- **WHEN** the first metres of a ramp lie under a bulge of the drawn ground, and the road it leaves would be cut
  there by the joint
- **THEN** the road is drawn over the place as far as without the joint, and no ground shows in it
