## ADDED Requirements

### Requirement: Wall items per area

With walls drawn, the views SHALL show: in Tokyo, the palace's walls along the moats
around the East Gardens and at Chidorigafuchi, as continuous as the data maps them, and
low garden walls elsewhere; in Osaka, the castle's walls around the keep grounds. No wall
SHALL stand in water or cross a street, except where the data puts it there. Walls are as
tall as the data or their kind's default makes them, whatever stands next to them.

#### Scenario: Palace walls continuous

- **WHEN** the Tokyo `palace-walls` view is judged
- **THEN** the walls along the moats run without gaps the data does not have, and stand at
  the water's edge

### Requirement: Views of walls

Tokyo SHALL have the named view `palace-walls`, centred on the East Gardens of the
Imperial Palace, and Osaka the view `castle-walls`, centred on the keep grounds of Osaka
Castle, each found by a landmark name in the fetched data as the other views are.

#### Scenario: Walls in frame

- **WHEN** the Osaka `castle-walls` view is shot
- **THEN** walls along at least two sides of the keep grounds are in the frame
