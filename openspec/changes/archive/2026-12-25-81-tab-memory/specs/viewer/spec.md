# Spec Delta

## ADDED Requirements

### Requirement: Nothing made at a change of the look

Once a map has come to rest after its opening, a change of the look SHALL make no picture and no geometry of the
map on the graphics card and SHALL start no thread: what the looks need lies there already, or is worked out,
once for a map.

#### Scenario: All six changes

- **WHEN** the six changes between the three looks of a city are made one after another, full and drawn light
- **THEN** none makes more on the graphics card than what the test names as left

#### Scenario: Look chosen before that

- **WHEN** another look is chosen as soon as the map stands, before the work ahead is done
- **THEN** it is worked out then, and drawn as it is at rest

### Requirement: Memory measured

`viewer/tools/memory.mjs` SHALL open an area in a browser of its own, fly over it, choose its three looks and
fly in each, and SHALL give the greatest memory of the map first: the page's process, the graphics process and
what the browser's other processes have grown by since the tab was empty, at one moment.

#### Scenario: One area

- **WHEN** `node viewer/tools/memory.mjs --area tokyo` is run under a server of the repository
- **THEN** its line begins with the peak in MB, followed by the peak while opening, in the flight and over the
  looks and what is held at rest, each with its parts

#### Scenario: Limit

- **WHEN** a limit is given and the peak is over it
- **THEN** the tool ends with an error

## MODIFIED Requirements

### Requirement: Look changed in place

A change of the look, the moving water, the terrain, the markings or any other switch SHALL keep
the page, the camera and the picture until the new one is ready, and SHALL be told in the address.

#### Scenario: Another look

- **WHEN** another look of a shown map is chosen
- **THEN** it is drawn with the same camera without loading the page or the file again

#### Scenario: Changes in quick succession

- **WHEN** the terrain is switched off and two looks are chosen before the first change is drawn
- **THEN** the map ends as the address says, and what only the earlier choices needed is given up

### Requirement: Memory let go

The page SHALL keep no copy of buffers and textures that are on the graphics card. The threads SHALL end with
their memory when nothing is left to work out, and the bytes of the map's files SHALL go then; a switch that
needs them SHALL read them again, and a map baked anew meanwhile SHALL be opened anew. A lost graphics context
SHALL load the map again at the same camera, and a page that is left SHALL free its memory.

#### Scenario: Graphics context lost

- **WHEN** the browser takes the graphics context away and gives it back
- **THEN** the map is loaded again and seen from the same place

#### Scenario: Files asked for again

- **WHEN** the terrain is switched off and on again after the map has come to rest
- **THEN** the map is drawn as before

### Requirement: One city for all looks

What the looks draw alike, the ground, water, green, land use, walls, roads and the shapes of the
buildings, SHALL lie on the graphics card once for as long as the map is open, and so SHALL the shadow maps, the
tables of the houses' colours and the pictures of the map from above that a look reads. A look SHALL differ from
another by its shaders, its table of colours and what is written over when it is chosen.

#### Scenario: Looks changed many times

- **WHEN** the look of Tokyo is changed twelve times
- **THEN** the page and its graphics process hold no more memory than after the first change, measured as
  their private memory

#### Scenario: Look opened at once and look changed to

- **WHEN** a view is opened in the model look, and opened in the natural look and changed to the model
  look
- **THEN** no pixel of the two pictures differs by more than 8 of 255
