## ADDED Requirements

### Requirement: Looks of the viewer in the GLB

On request the program and the library SHALL give the GLB the natural or the model look of the viewer in its own materials, colours and textures, which a program that knows only glTF 2.0 draws without an extension. The file and the report SHALL name the look. Without the request the export SHALL give the plain look with the same bytes as before. A name that is no look SHALL be refused with a message and without a file.

#### Scenario: Ordinary glTF program

- **WHEN** a GLB of a test area in the natural or the model look is drawn by three.js with its own loader and a light of its own
- **THEN** walls have rows of windows, roads their colours, and ground, water and trees those of the look

#### Scenario: No look asked for

- **WHEN** a map is exported without a look or in the plain look
- **THEN** the file has the bytes the export gave before looks could be chosen

#### Scenario: Textures in the file

- **WHEN** a GLB with a look is moved to another computer
- **THEN** it needs no other file, and it holds only textures that one of its materials uses

### Requirement: Houses as the look has them

In a look every house SHALL have the wall colour, the roof colour and the kind of front the viewer gives it, from the same place, height and use, and as many storeys. Windows SHALL not be cut at the corners of a wall. What shows of a house's base on a slope SHALL have no windows.

#### Scenario: Same house in both

- **WHEN** houses of many places, heights, sizes and uses are worked out by the export and drawn by the viewer's shaders
- **THEN** the kind of front and the colours of every house are the same, within one step of 255 in a colour channel before the texture's own light is made good

#### Scenario: House on a slope

- **WHEN** a house stands on a slope and its walls reach below its lowest whole storey
- **THEN** the windows begin at the same height all around it, and the wall beneath is plain

### Requirement: Roads and rails as the look has them

In the natural look the lane lines of a road SHALL lie across it where the viewer paints them and SHALL end where they end there at a junction. In both looks a railway SHALL show its tracks.

#### Scenario: Lane lines at a junction

- **WHEN** a primary road with lane lines meets another street
- **THEN** its lines stop before the surface of the junction and go on behind it

### Requirement: Trees as the look has them

In a look the trees SHALL have the shapes and colours of that look. Mapped trees SHALL stand at the same places as in the plain look, and those of forests SHALL be in the file only when the caller asks for them, on the grid of the template trees of the plain look.

#### Scenario: Forest without the option

- **WHEN** Kamikochi is exported in the natural look without template trees
- **THEN** its forest is a surface in the colour of the look's woods, and only mapped trees stand

### Requirement: Looks with the other options

A look SHALL go together with every other option of the export. In an editable file each feature SHALL remain an object of its own, whose place, shape and colour can be changed without changing another.

#### Scenario: Editable house in a look

- **WHEN** a house of an editable GLB in the model look is moved and its colour changed
- **THEN** its windows and roof go with it, and its neighbours keep their place and colour

#### Scenario: Same bytes

- **WHEN** an area is exported in a look once with one thread and once with eight
- **THEN** both files have the same SHA-256
