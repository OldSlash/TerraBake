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
