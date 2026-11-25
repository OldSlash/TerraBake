## MODIFIED Requirements

### Requirement: Buildings drawn

The viewer SHALL draw each building as its outline extruded from its lower height to its
height, with holes open and every outer ring drawn, on a flat ground plane covering the
area's extent (`extent_m`).

#### Scenario: Courtyard

- **WHEN** a building with a hole is drawn
- **THEN** the hole is open from above and its inner walls are drawn

#### Scenario: Ground under the whole area

- **WHEN** the Tokyo file is shown without terrain
- **THEN** the ground plane reaches from −5 000 to 5 000 m east and north of the anchor

### Requirement: Terrain file must belong to the city file

The viewer SHALL compare the terrain file's `system` and `extent_m` with the city file's
and, when either differs, show an error naming the field and mark itself failed without
draping.

#### Scenario: Terrain of another area

- **WHEN** Tokyo's city file is loaded with Osaka's terrain file
- **THEN** the page shows an error naming `system` and marks itself failed

## ADDED Requirements

### Requirement: Camera in degrees through the file's system

The viewer SHALL convert the target of `?cam=` and of a named view from degrees to the
map's metres with the transverse Mercator of the file's `system`, the projection the bake
uses, and SHALL NOT convert any vertex of a file. Without `?cam=` and without an overview
view, the camera SHALL aim at the centre of `extent_m`.

#### Scenario: Camera at the anchor

- **WHEN** `?cam=` names the anchor of the Tokyo file
- **THEN** the camera's target lies at x = 0, y = 0

#### Scenario: Same place as the bake

- **WHEN** the viewer's projection converts the corners of Tokyo's box
- **THEN** each result lies within 1 mm of the bake's projection of the same corner, as
  recorded in the viewer's tests

### Requirement: File without a coordinate system

A city file whose header has no `system` or no `extent_m` SHALL be refused with an error
naming the missing field, and the page SHALL mark itself failed.

#### Scenario: File baked before the anchored system

- **WHEN** a city file whose header holds `origin` and `m_per_degree` but no `system` is
  opened
- **THEN** the page shows an error naming `system` and is marked failed
