# Spec Delta

## ADDED Requirements

### Requirement: A carriageway no wider than its street

The viewer SHALL doubt a stated width on the ground, too large or too small, that the mapped walks beside the road, its twin carriageway or its class contradict. It SHALL draw such a road up to the kerb that these show, shared with a twin carriageway where there is one, and SHALL show what is mapped between them. Pavement that a motorway shares with its ramps SHALL stay unbroken.

#### Scenario: Width of a whole square on one line

- **WHEN** a one-way carriageway states 47 m and the pieces before and after it 7 to 10 m
- **THEN** it is drawn about as wide as they are, with a taper, and the island beside it shows

#### Scenario: Stated width far too small

- **WHEN** a carriageway states 4.5 m and the mapped walks beside it lie 14 m apart
- **THEN** it is drawn about as wide as the room between the kerbs

#### Scenario: Broad motorway

- **WHEN** a motorway and a ramp beside it lie on one pavement
- **THEN** no gap opens between them, also where the stated width is doubted

### Requirement: No house on an assumed roadway

Where the width of a road is only assumed, the road SHALL give way to the houses beside it evenly from junction to junction, down to a least width of its class. The outline of a house SHALL NOT change.

#### Scenario: House in a fork

- **WHEN** a house stands between two streets shortly before they meet
- **THEN** both streets pass beside it and the paved wedge begins behind it

#### Scenario: House over the middle of a road

- **WHEN** the outline of a house reaches over the middle line of a road by more than a metre on both sides
- **THEN** neither the house nor the road is changed

### Requirement: Kerbs told by what lies beside a street

Where a road on the ground states no width, each of its sides SHALL reach up to the kerb that a mapped walk beside it, or beside the same street
before or behind it, shows; else as far as its class. Its line SHALL lie in the middle of the two. A street SHALL end before rails beside it and
before the columns of a viaduct along it, unless they stand in its lanes.

#### Scenario: Walks at unlike distances

- **WHEN** a street has a walk 8 m to its left and one 4 m to its right
- **THEN** its roadway reaches about 6.4 m to the left and 3 m to the right of its line

#### Scenario: Street beneath a viaduct

- **WHEN** a railway on a viaduct runs along a street, 6 m to its side
- **THEN** the street ends before the columns that stand beneath the middle of the viaduct

### Requirement: One width between two junctions

Between two junctions a street SHALL have one width, and a short stretch at a crossing SHALL have that of the street it goes on in.

#### Scenario: Between the carriageways of a cross street

- **WHEN** a street 6 m wide crosses a divided road and the 25 m between its two carriageways have the walks of the crossing 13 m to either side
- **THEN** the street is no wider there than before and behind

### Requirement: Widths led evenly over a junction

Every street SHALL come to a junction along its own line. Where a street goes straight on with another width or a little aside, the edge of the paved
surface SHALL lead from one to the other without a step or a notch. The middle that the four carriageways of two divided roads enclose where they cross
SHALL be paved; the island of a roundabout SHALL stay.

#### Scenario: Street that gets narrower at a fork

- **WHEN** a street forks into one as wide as before and one whose edge lies 3 m farther in
- **THEN** the edge comes over to it within some metres

#### Scenario: Two broad divided roads

- **WHEN** two divided roads cross, with 20 m between their carriageways
- **THEN** no piece of ground is left in the middle of the crossing

### Requirement: Lanes of a one-way road

In the natural look a road of one direction SHALL have dashes between its lanes and no line along its middle, with as many lanes as its drawn width holds.

#### Scenario: Three lanes in one direction

- **WHEN** a one-way carriageway is drawn 10 m wide
- **THEN** it has two rows of dashes and no whole line

## MODIFIED Requirements

### Requirement: Stated widths end at rows of trees

On the ground a road that is wider than its class, and a walk whose stated width is wider than that of the class, SHALL end beside a row of mapped trees
that runs along the way, and SHALL NOT become narrower than 0.8 of the width of the class. The side without trees SHALL stay as it is.

#### Scenario: Planted median between two carriageways

- **WHEN** both carriageways of a street state a width that reaches over the trees of the median between them
- **THEN** both end before the trees, and the median lies between them

#### Scenario: Carriageway with trees on one side

- **WHEN** a carriageway has a row of trees at its median and a walk along its other side
- **THEN** it ends before the trees, and on the side of the walk at the kerb before it

#### Scenario: Trees that are no row

- **WHEN** one tree alone, or two at the end of a stretch, stand within a stated width
- **THEN** the road is drawn as wide as it was
