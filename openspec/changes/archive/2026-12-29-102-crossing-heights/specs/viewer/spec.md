# Spec Delta

## ADDED Requirements

### Requirement: Junctions on a deck drawn as one surface

Where roads meet on a deck, all pieces of the roads that join near one another at one level SHALL be drawn as one paved surface with rounded corners in place of the pieces: at one even height, without slits, steps or lines within it, its lines beginning on the arms outside it. Ways that part at a narrow angle SHALL lie over one another without one. A railing SHALL stand along the outer edge of the whole alone. What the decks around such a junction enclose SHALL be floor unless it is large. A walk beside the lanes SHALL lie on the surface, one that crosses lanes or tracks SHALL not be drawn over them, and tracks SHALL run over the paving. The GLB export SHALL draw the same.

#### Scenario: Four arms on a bridge

- **WHEN** four roads and their walks meet on a deck
- **THEN** no edge, wall or railing of one lies across another

#### Scenario: Short pieces at every angle

- **WHEN** a dozen pieces of road of a few metres join on a deck at heights that differ by decimetres
- **THEN** every place between them is covered by one surface once, and no railing stands within it

#### Scenario: Corner between a walk and two roads

- **WHEN** a walk on a deck leads around the corner of such a junction and leaves a hole of some metres between itself and the roads
- **THEN** the hole is floor, without a railing round it

### Requirement: Bridges over a cut stand on the ground of their streets

On terrain, decks that hang together and lie for the greater part over land lower than the streets they come down to SHALL have one ground, that of these streets. They SHALL be only as much higher as what they cross needs room beneath and the cut does not give.

#### Scenario: Crossing above a motorway in a cut

- **WHEN** the pieces of a crossing begin partly on the street and partly above a motorway that lies 7 m lower
- **THEN** all of them lie at the height of the street

### Requirement: Feet of ramps lie on the ground

Beside the foot of a ramp the ground SHALL be no higher on either side than in its middle, and a deck that leaves a street SHALL not lie in the ground before that falls away. The GLB export SHALL draw the same.

#### Scenario: Ramp on a slope

- **WHEN** a ramp comes down to a junction and the land rises by half a metre across it
- **THEN** the ramp is seen over its whole width down to the junction

### Requirement: Banks reach the deck

Where a street, a railway or a walk falls steeply within its last metres before a deck, the ground beneath it SHALL go on at the height at which the fall begins, unless another street lies lower beside it there.

#### Scenario: Bridge mapped to begin within the cut

- **WHEN** the elevation data have a slope of 8 m at the edge of a cut and a bridge begins 10 m within it
- **THEN** the street stays level up to the bridge and the deck does not hang down at that end

### Requirement: Nothing stands over a low bridge

Where a bridge lies as low as its road, the water it crosses SHALL be drawn beneath its deck, and so SHALL the ground, whatever the elevation data have there. Other water SHALL keep its level. The GLB export SHALL draw the same.

#### Scenario: Garden pond with trees on its islands

- **WHEN** the elevation data have a pond 4 m higher than its banks and a footbridge crosses it from bank to bank
- **THEN** the pond lies beneath the bridge
