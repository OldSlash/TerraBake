# viewer Specification

## Purpose

A minimal browser page that reads a city file by itself and draws it, so that the format
and the bake can be checked by eye and by screenshots. It loads, shows, and lets the user
move around; nothing more.

## Requirements

### Requirement: Separate and without a build step

The viewer SHALL live in `viewer/`, SHALL import nothing from the Python packages, and
SHALL run as static files served by any static web server, with no build step and no
package installation.

#### Scenario: Served by the standard library

- **WHEN** `python -m http.server` runs at the repository root and
  `/viewer/index.html?file=/data/baked/tokyo.<ext>` is opened
- **THEN** the page loads the file and draws it

### Requirement: Loading a file

The viewer SHALL load a city file named by `?file=` or dropped onto the page, read it
with the viewer's own reader, and show any read error on the page as well as in the
console.

#### Scenario: Damaged file

- **WHEN** a damaged city file is loaded
- **THEN** the page shows the reader's error message and the block it names, and draws
  nothing from that file

### Requirement: Buildings drawn

The viewer SHALL draw each building as its outline extruded from its lower height to its
height, with holes open and every outer ring drawn, on a flat ground plane covering the
map box.

#### Scenario: Courtyard

- **WHEN** a building with a hole is drawn
- **THEN** the hole is open from above and its inner walls are drawn

### Requirement: Moving around

The viewer SHALL let the user pan, zoom and tilt with the mouse, and move forward, back,
sideways, up and down with the keyboard.

#### Scenario: Keyboard flight

- **WHEN** the user holds the forward key
- **THEN** the camera moves forward over the map at a speed that grows with its height

### Requirement: Credit and file identity on screen

The viewer SHALL always show the credit line from the file's header, "Data: ODbL" with a
link to the licence, and the SHA-256 of the loaded file.

#### Scenario: Credit visible

- **WHEN** any file is shown
- **THEN** its attribution line and the licence link are visible at the bottom of the
  page, and the file's SHA-256 is shown beside them

### Requirement: Counters on screen

The viewer SHALL show the frame rate, draw calls, triangles and the bytes of geometry it
uploaded.

#### Scenario: Counters present

- **WHEN** a file is shown
- **THEN** the four counters are visible and update while the camera moves

### Requirement: Addressable state

The viewer SHALL take a named view with `?view=`, an explicit camera with `?cam=`
(target longitude and latitude, distance, heading, tilt), the layers to draw with
`?layers=`, and a colour mode with `?colour=`. `height-source` colours buildings by
height source with a legend.

#### Scenario: Named view

- **WHEN** `?view=palace-moats` is given for the Tokyo file
- **THEN** the camera is placed as `views.json` defines that view

#### Scenario: Unknown view

- **WHEN** `?view=` names a view that the area does not have
- **THEN** the page shows an error naming the view and the views that exist

### Requirement: Ready mark

The viewer SHALL mark itself ready only after the file is read, the meshes are built and
the first frame with them is drawn, and SHALL mark itself failed on any error.

#### Scenario: Waiting for ready

- **WHEN** a program opens the page and waits for the mark
- **THEN** the mark is set to ready only after the first full frame, or to failed with
  the error message

### Requirement: Drawing order of flat layers

Flat layers SHALL be drawn in a fixed order without writing depth, with polygon offset:
ground first; buildings and raised features SHALL use the depth buffer. Near and far
planes SHALL follow the camera's distance to the ground.

#### Scenario: Ground does not flicker

- **WHEN** the camera looks at the ground from 10 km and from 100 m
- **THEN** the ground shows no flicker against any other surface

### Requirement: Roads and rail as ribbons

The viewer SHALL draw each segment as a flat ribbon along its line, as wide as its width
span where it has one and as its class's width in the viewer's table elsewhere, with
joins at vertices and no gap where a span starts or ends.

#### Scenario: Width changes along a road

- **WHEN** a road has a width span over part of its length
- **THEN** the ribbon changes width at the span's vertices without a gap

### Requirement: Bridges raised, tunnels hidden

The viewer SHALL draw each vertex of a segment at the height the file gives it, tint
bridge stretches, and leave stretches with a tunnel span out. A stretch whose heights are
all 0, or below 0 outside a tunnel span, SHALL lie flat on the ground.

#### Scenario: Stacked expressways

- **WHEN** two bridge stretches with orders 1 and 2 cross
- **THEN** the order-2 stretch is drawn above the order-1 stretch, at the heights in the
  file

#### Scenario: Rail tunnel

- **WHEN** a rail segment has a tunnel span
- **THEN** that stretch is not drawn and the rest of the segment is

#### Scenario: Deck meets a tunnel

- **WHEN** a deck runs into a tunnel span within one segment
- **THEN** the deck comes down to the ground along its end, as its heights say, and does
  not end in the air

#### Scenario: Ramp as long as the file says

- **WHEN** a road rises onto a deck over three edges
- **THEN** the ribbon rises over the same three edges with the heights of the file, not
  over one edge

### Requirement: Classes can be hidden

The viewer SHALL let the user hide road and rail classes, and SHALL take the hidden
classes from `?hide=` as well.

#### Scenario: Footpaths hidden

- **WHEN** `?hide=footway,path` is given
- **THEN** no footway or path is drawn

### Requirement: Ribbons in the drawing order

Ribbons at ground level SHALL be drawn after ground, green areas and water, without
writing depth; raised bridge stretches SHALL use the depth buffer.

#### Scenario: Road over ground

- **WHEN** a road lies on the ground plane
- **THEN** it is drawn over the ground without flicker

### Requirement: Water drawn

The viewer SHALL draw water polygons as flat surfaces with their holes open, and water
lines as ribbons with a width per kind from its table, both in one water colour, after
ground and green areas and before roads, without writing depth.

#### Scenario: Island in a moat

- **WHEN** a moat polygon with an island is drawn
- **THEN** the island shows the ground or green beneath, not water

#### Scenario: Bridge over water

- **WHEN** a raised bridge crosses a river polygon
- **THEN** the bridge is drawn above the water and the water below it is visible from
  the side

### Requirement: Green areas drawn

The viewer SHALL draw green areas as flat surfaces with holes open, park and grass in one
colour and forest in a darker one, after the ground and before water, with forest drawn
over park and grass, without writing depth.

#### Scenario: Forest in a park

- **WHEN** a forest lies inside a park
- **THEN** the forest's colour shows over the park's where they overlap

### Requirement: Template trees in forest

The viewer SHALL place trees by the format's placement rule and draw each as one template
(a cone on a short trunk) scaled by its size factor, as instances of a single mesh, using
the depth buffer.

#### Scenario: Same trees on reload

- **WHEN** the same file is loaded twice
- **THEN** the trees stand at the same positions with the same sizes

### Requirement: No trees on roads or trails

The viewer SHALL leave out a tree whose position lies on the drawn ribbon of a road,
rail or trail.

#### Scenario: Trail through forest

- **WHEN** a trail runs through a forest
- **THEN** no tree stands on the trail's ribbon, and trees stand on both sides
