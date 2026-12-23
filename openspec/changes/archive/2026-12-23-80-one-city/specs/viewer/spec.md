# Spec Delta

## MODIFIED Requirements

### Requirement: Look changed in place

A change of the look, the moving water, the terrain, the markings or any other switch SHALL keep
the page, the camera and the picture until the new one is ready, and SHALL be told in the address.
Of a look that is not shown nothing SHALL be held but its shaders; it is made from the city that
is on the graphics card, begun when the pointer comes to its button.

#### Scenario: Another look

- **WHEN** another look of a shown map is chosen
- **THEN** it is drawn with the same camera without loading the page or the file again

#### Scenario: Changes in quick succession

- **WHEN** the terrain is switched off and two looks are chosen before the first change is drawn
- **THEN** the map ends as the address says, and what only the earlier choices needed is given up

## ADDED Requirements

### Requirement: One city for all looks

What the looks draw alike, the ground, water, green, land use, walls, roads and the shapes of the
buildings, SHALL lie on the graphics card once for as long as the map is open. A look SHALL differ from
another by its shaders, its table of colours and what is made for it when it is chosen.

#### Scenario: Looks changed many times

- **WHEN** the look of Tokyo is changed twelve times
- **THEN** the page and its graphics process hold no more memory than after the first change, measured as
  their private memory

#### Scenario: Look opened at once and look changed to

- **WHEN** a view is opened in the model look, and opened in the natural look and changed to the model
  look
- **THEN** no pixel of the two pictures differs by more than 8 of 255

### Requirement: Map out of focus while a look is made

From the choice of another look until it is drawn, the viewer SHALL show the map before out of focus
under the name of the look and a line that fills with the work done. The bar SHALL stay in use.

#### Scenario: Slow change

- **WHEN** another look is chosen on a telephone
- **THEN** the map goes out of focus at once, the line fills, and the new look comes into focus

#### Scenario: Another choice before the end

- **WHEN** a second look is chosen while the first is being made
- **THEN** the name changes, the line begins again and only the second look is drawn

### Requirement: Simpler ground from afar

On terrain the ground and what lies flat on it SHALL be drawn simpler where the difference would not be
seen, block by block, without a gap between blocks of different detail; houses that would be smaller
than a pixel and a half SHALL be left out.

#### Scenario: Camera moves away

- **WHEN** the camera moves away from a city on terrain
- **THEN** fewer triangles are drawn and no sky shows between two blocks

### Requirement: Wheel as one motion

The steps of the wheel SHALL move the camera in one smooth motion, whatever their number and size, that
ends by itself; the counters SHALL show the frames a second of the last motion.

#### Scenario: Three notches in quick succession

- **WHEN** the wheel is turned by three notches
- **THEN** the camera glides through frames at the display's rate and stops
