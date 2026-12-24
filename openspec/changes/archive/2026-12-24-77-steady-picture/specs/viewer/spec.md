# Spec Delta

## ADDED Requirements

### Requirement: Surfaces in one plane keep their order

Where two surfaces of standing things lie in the same plane, such as the shared wall or the equal
roofs of two buildings, the viewer SHALL show the same one of them at every place they share and
from every camera, in every look.

#### Scenario: Two buildings with one wall

- **WHEN** two buildings of different colours share a wall and the camera flies past them
- **THEN** the wall has one colour in every frame, without stripes or patches of the other

#### Scenario: Parts of a building with one roof

- **WHEN** two parts of a building have roofs at the same height that overlap
- **THEN** the overlap shows one roof in every frame

### Requirement: Trees keep their order

Trees whose crowns grow into one another SHALL keep which of them is in front as long as the camera
does not pass between them, and a tree SHALL NOT appear, vanish or change its shape in one frame.

#### Scenario: Flight over a forest

- **WHEN** the camera flies over a forest of Kamikochi in the natural look
- **THEN** no crown shows through another in one frame and hides behind it in the next

#### Scenario: Trees at the edge of their reach

- **WHEN** the camera comes nearer to trees that were too far to be drawn
- **THEN** they fade or grow in over several frames

### Requirement: Things narrower than a pixel fade

Roads, walks, decks, rails, walls and streams that are narrower than a pixel in the picture SHALL
fade toward what lies under them instead of breaking into dots that come and go.

#### Scenario: Whole city from afar

- **WHEN** Bangkok is seen whole and the camera zooms in slowly
- **THEN** its walks and small bridges grow out of the ground without sparkling

### Requirement: Far surfaces do not fight

Flat layers and standing things SHALL keep their order at every distance the camera can see, also
when the camera is close to the ground and looks at the horizon.

#### Scenario: Low over the city

- **WHEN** the camera flies 50 m over Bangkok and looks toward the horizon
- **THEN** roads, water and green behind it all stay on the ground without flicker

### Requirement: No holes in the ground

Inside the map's extent the viewer SHALL draw a closed ground: no place, at any level of detail and
in any look, shows the sky or the page behind the map, but for a trench or a portal the data has.

#### Scenario: Sweep over an area

- **WHEN** the flight recorder sweeps a test area with the sky in a colour the map has not
- **THEN** no pixel of that colour lies under the horizon inside the map
