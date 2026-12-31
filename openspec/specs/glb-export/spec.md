# glb-export Specification

## Purpose

Turns a baked map into a GLB that common 3D programs and game engines open without knowing the
project's formats, showing the same map as the file it was made from.

## Requirements

### Requirement: Library apart from the baker

The export SHALL be a library of its own with a C interface and a C# wrapper, and a program over it.
It SHALL need no baker, no DuckDB, no network and no file of the bake but the city file and, when
terrain is wanted, the terrain file beside it.

#### Scenario: Game with one library

- **WHEN** a program loads only this library and hands it the bytes of a city file and its terrain
- **THEN** it receives the bytes of a GLB

#### Scenario: Files that do not belong together

- **WHEN** the terrain file belongs to another area than the city file
- **THEN** the export stops with a message naming what differs, and writes nothing

#### Scenario: Cancelled

- **WHEN** a running export is cancelled
- **THEN** it ends without a result and leaves no partial file

### Requirement: Valid GLB for other programs

The output SHALL be a valid glTF 2.0 binary file. It SHALL require no extension unless the caller
asks for the small form.

#### Scenario: Validator

- **WHEN** the GLB of each test area is checked by the glTF validator of the Khronos Group
- **THEN** it reports no error

#### Scenario: Page that knows nothing of the project

- **WHEN** the GLB of a test area is drawn by three.js with its own loader and the materials the file
  gives
- **THEN** buildings, roads, water and green stand where the viewer shows them, in its colours

### Requirement: One ground surface

No two surfaces of the ground SHALL lie over one another. At each place the GLB SHALL hold the kind
the viewer's plain look shows on top there, and the ground SHALL be open where a road or a rail line
runs in a trench below it. On terrain roads and rail SHALL lie level across, at the heights the plain
look gives them, and upright faces SHALL close the step to what lies beside them.

#### Scenario: Road across a park

- **WHEN** a road on the ground crosses a park
- **THEN** the park's surface ends at the road's edges and no surface lies under the road

#### Scenario: Road along a slope

- **WHEN** a road runs along a slope of a map on terrain
- **THEN** both its edges lie at the same height, and no gap shows between the road and the ground on
  either side

#### Scenario: Drawn with a depth buffer alone

- **WHEN** the GLB is drawn from the overview by a program that knows nothing of the project
- **THEN** water, green and roads show no stripes or flicker

### Requirement: Outlines filled whole

The triangles of an outline SHALL cover its area and nothing else: holes stay open, and their summed
area SHALL differ from the outline's by at most one part in a million. An outline that cannot be cut
SHALL be left out and counted in the export's report, never filled roughly.

#### Scenario: Lake with islands

- **WHEN** a lake with islands is exported
- **THEN** the water ends at the shore of every island

#### Scenario: Outline that cannot be cut

- **WHEN** an outline gives no whole set of triangles
- **THEN** the export goes on without it, and the report names its layer and counts it

### Requirement: What the map holds is in the GLB

Every building, line and area the plain look draws SHALL be in the GLB. Each layer SHALL be a node
named as the city format names it, and SHALL say how many of its features it holds. The bare ground
SHALL be the node `ground`, and the template trees, when asked for, the node `template_trees`.

#### Scenario: Counts

- **WHEN** a city file is exported
- **THEN** the counts in the GLB equal those of the city file's layers, less the features the plain
  look does not draw, which the export's report counts by reason

### Requirement: Place and size

The GLB SHALL be in metres with y up, its origin at the middle of the map, rounded down to 10 m. It SHALL hold the file's
coordinate system, the origin's coordinates in it and its longitude and latitude. A corner of a
building SHALL lie within 1 mm of its place in the city file.

#### Scenario: Building corner

- **WHEN** the corners of the buildings of a test area are read from the GLB and moved by its origin
- **THEN** each lies within 1 mm of the coordinates in the city file

### Requirement: Template trees only when asked for

The mapped trees SHALL be in the GLB. The template trees of forests, which no file of the project
stores, SHALL be in it only when the caller asks for them, and then stand where the viewer places
them.

#### Scenario: Default

- **WHEN** Kamikochi is exported without the option
- **THEN** its forest is a green surface, and only mapped trees stand

### Requirement: Credits and licence in the file

The GLB SHALL hold the credit lines of the city file and of the terrain file, as those give them, and
the licence of each. The program SHALL write the notices beside it. No credit SHALL be written by
hand.

#### Scenario: Map on terrain

- **WHEN** a map is exported with terrain
- **THEN** the copyright text of the GLB holds both credit lines, and two notices lie beside it

### Requirement: Same bytes every time

The same input and options SHALL give the same bytes, whatever the number of threads and the system.

#### Scenario: One and eight threads

- **WHEN** an area is exported once with one thread and once with eight
- **THEN** both files have the same SHA-256

### Requirement: Output too large refused

The export SHALL stop before it writes when the result would exceed what a GLB can hold, 4 GiB, and
SHALL say so and name smaller inputs: the tiles of the set.

#### Scenario: Very large joined file

- **WHEN** a joined file would give more than 4 GiB
- **THEN** the export stops with that message, and no file is written

### Requirement: Files it was made from in the GLB

The GLB SHALL hold the city file and, on terrain, the terrain file as they are, before all shapes, and say where, so that
the viewer can draw the map in all its looks. No part of the scene SHALL use them, and it SHALL be possible to leave
them out.

#### Scenario: Read back

- **WHEN** the GLB of a map on terrain is read
- **THEN** the two views its extras name hold the bytes of the city file and of the terrain file, and the scene is that of
  the GLB made without them

### Requirement: Roads meet as in the plain look

Where the viewer's plain look joins roads, walks, decks and ramps that share a point, the GLB SHALL join them by the same
rules, and where it leaves them as they are, so SHALL the GLB.

#### Scenario: Fork of an expressway

- **WHEN** two raised roads leave a third at one point and the viewer draws them as one deck
- **THEN** the GLB has one deck there too, with parapets along the outside alone

### Requirement: Placed on terrain as in the plain look

On terrain the GLB SHALL place streets, houses, water and the ground between them by the same rules as the viewer's plain look, at the
same heights within 5 cm.

#### Scenario: House on a slope

- **WHEN** the viewer lifts the roof of a house on a slope so that a storey shows on its high side
- **THEN** the house has the same foot and the same roof in the GLB, and climbs in the same steps where it does there

### Requirement: Streets and buildings in one place as in the plain look

Where the viewer lets a roof or a station stand above a street, a building end under a deck, a mouth show in the wall of a building or a covered stretch be drawn, the GLB SHALL do the same, as the city file has them. The export SHALL correct no data by itself.

#### Scenario: Arcade in the GLB

- **WHEN** the viewer draws the roof of an arcade above its street
- **THEN** the roof in the GLB has the same underside and the same top, and the street lies beneath it

### Requirement: Trees and rows as in the viewer

Mapped trees in the GLB SHALL stand where the city file has them, as in the viewer, and template trees SHALL keep off the ways and junctions as the viewer's
plain look keeps them off.

#### Scenario: Tree mapped in a roadway

- **WHEN** a tree is mapped at a place the drawn roadway covers and the bake has moved it
- **THEN** it stands at the same place beside it in the GLB and in the viewer

### Requirement: Widths of streets as in the plain look

The GLB SHALL draw every road on the ground as wide and in the same place as the plain look of the viewer.

#### Scenario: Doubted width in the GLB

- **WHEN** the city file holds a narrower width for a carriageway whose stated width is that of the whole street
- **THEN** the carriageway in the GLB has the same edges

### Requirement: Columns, heads and frames as in the viewer

The GLB SHALL have the same columns, heads and frames as the plain look of the viewer.

#### Scenario: Row of frames in the GLB

- **WHEN** the viewer stands a railway on a row of frames over a street
- **THEN** the GLB has the same columns and beams in the same places

#### Scenario: Every support of a whole map

- **WHEN** a map is exported, flat or on terrain
- **THEN** every column, head, beam and block has the middle, the foot and the height it has in the viewer

### Requirement: Editable map objects

On request the program and library SHALL produce a GLB with an independent named node and mesh per visible feature under its layer. The node SHALL identify its zero-based row within the input layer. Generated objects SHALL have their own names and bare ground SHALL remain selectable by square. The report SHALL count the objects of every layer. Without the request the export SHALL give the same grouped scene as before.

#### Scenario: Neighbouring buildings

- **WHEN** a house is moved in an editor
- **THEN** its walls, roof and any steps move together and the neighbouring house stays in place

#### Scenario: Object and its row

- **WHEN** an object names a row of an input layer
- **THEN** its shape lies where that row does, and the objects of a layer together have the surface the layer has in the grouped scene

#### Scenario: Small form

- **WHEN** an editable scene is exported in the small form and one feature spans the whole map
- **THEN** the heights of the other objects are no coarser than in the grouped small form

#### Scenario: Road pieces

- **WHEN** two segments meet and one crosses a square boundary
- **THEN** the visible parts of each segment belong to its own object, including the parts on either side of the boundary, and the common junction can be selected separately

#### Scenario: Trees

- **WHEN** the geometry of a tree is edited
- **THEN** no other tree's geometry changes

#### Scenario: Source omitted

- **WHEN** an editable scene is exported without embedded source files
- **THEN** the object names, layer indices and geometry remain available to an ordinary glTF importer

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
