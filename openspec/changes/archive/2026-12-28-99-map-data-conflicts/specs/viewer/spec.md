# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Indoor and covered stretches hidden`
- TO: `### Requirement: Indoor stretches hidden, covered ones drawn`

## MODIFIED Requirements

### Requirement: Indoor stretches hidden, covered ones drawn

Stretches with an indoor span SHALL be hidden by default. A covered stretch SHALL be drawn like any other on the ground and
on a bridge, and hidden only where what covers it hides it: below the ground, and raised without a bridge span inside a building.
A switch and `?indoor=1` SHALL show the hidden ones.

#### Scenario: Station passages

- **WHEN** the Tokyo `tokyo-station` view is shown without `?indoor=1`
- **THEN** no footway with an indoor span is drawn

#### Scenario: Shopping street under a roof

- **WHEN** a pedestrian street on the ground has a covered span
- **THEN** the street is drawn between the shops

#### Scenario: Covered footbridge

- **WHEN** a footbridge over an avenue has a covered span
- **THEN** its deck is drawn at its height

### Requirement: Buildings drawn

The viewer SHALL draw each building as its outline extruded from its lower height to its
height, with holes open and every outer ring drawn, on a flat ground plane covering the
area's extent (`extent_m`). A height the file only assumes, and the lower height of a building that has none, SHALL give way to a street
beneath it or a deck above it as the requirements on streets and buildings in one place say.

#### Scenario: Courtyard

- **WHEN** a building with a hole is drawn
- **THEN** the hole is open from above and its inner walls are drawn

#### Scenario: Ground under the whole area

- **WHEN** the Tokyo file is shown without terrain
- **THEN** the ground plane reaches from −5 000 to 5 000 m east and north of the anchor

## ADDED Requirements

### Requirement: Ambiguous overlaps retain mapped features

A drawing correction SHALL distinguish an inferred extent from a mapped boundary and a shared level from a crossing at different heights. A plan overlap alone SHALL NOT remove a feature, invent a structure or close a passage.

#### Scenario: Road through a building

- **WHEN** the data describes a covered passage or a tunnel and the way goes through the wall of a building at its own height
- **THEN** the building remains and a dark mouth as wide as the way shows in the wall where it goes in and where it comes out

#### Scenario: Unmarked way through a building

- **WHEN** a way runs through the outline of a building and nothing says that it is covered
- **THEN** the building remains, the way runs up to its wall and no opening is made up

#### Scenario: Bridge beside a building

- **WHEN** an inferred pier would intersect a mapped building
- **THEN** the building retains its outline and the pier does not extend through its roof, nor touch its wall with a corner

#### Scenario: Apparent height outlier

- **WHEN** the drawn height differs from its neighbours but the building has a recorded height
- **THEN** the recorded height remains in use and the comparison alone does not change its source

### Requirement: Roofs and stations above a street leave it open

A mapped roof, shelter or carport over a street or a walk SHALL stand above it, so that the way beneath is open. A station of assumed
height on a viaduct that lies along a street SHALL stand above the street and reach up to its tracks. A building with a recorded height or
known floors SHALL keep the height of its roof.

#### Scenario: Arcade

- **WHEN** the outline of a roof covers a shopping street
- **THEN** the street is open beneath it from one end to the other, also where it climbs

#### Scenario: Station over an avenue

- **WHEN** a station of assumed height lies on a viaduct above an avenue
- **THEN** the lanes run on beneath it, and columns may stand between them

#### Scenario: Street across a viaduct

- **WHEN** a street only crosses beneath a viaduct with a building in it
- **THEN** the building stands on the ground as before

### Requirement: Buildings of assumed height end under the deck above them

A building whose height is only assumed and most of which lies beneath a deck SHALL end below the deck. The hall of a terminus, in which tracks end, SHALL stay over them, and a recorded height or known floors SHALL NOT change.

#### Scenario: Shops under a railway

- **WHEN** shops of assumed height lie in the arches of a viaduct
- **THEN** the tracks run unbroken above their roofs

#### Scenario: Terminus

- **WHEN** two railways end inside a building of assumed height
- **THEN** the building keeps its height
