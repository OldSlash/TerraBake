# Spec Delta

## ADDED Requirements

### Requirement: Mountains in the natural look

In the natural look the ground of steep faces SHALL read as broken rock, loose rock SHALL lie below such faces on ground that is less steep, and rock SHALL go
over into what grows without a line along the triangles of the terrain. Ridges behind one another SHALL be told apart by light and haze, while the floor of a
valley and its water stay as clear from above as they are without them. The fog SHALL keep its distances.

#### Scenario: Foot of a steep face

- **WHEN** a steep face of the Hotaka range is seen from the side
- **THEN** rock covers the face, scree lies at its foot, and grass begins gradually farther down

#### Scenario: Valley from above

- **WHEN** the valley of Kamikochi is seen from above
- **THEN** its river and its paths can be followed as before

### Requirement: Forests in the natural look

In the natural look a forest SHALL be drawn as groups of trees with clearings and an uneven edge within its outline. Its mix of trees, their heights and their
tones SHALL change with the height and the slope of the ground. The trees SHALL be the same on every opening, from a joined file and from its set of tiles, and
SHALL NOT change with the camera but for how finely they are drawn. No tree SHALL be added outside a forest, and mapped trees SHALL stand where the file has them.

#### Scenario: Slope above a valley

- **WHEN** a forest climbs a slope of some hundred metres
- **THEN** the share of conifers grows gradually with the height

#### Scenario: Forest across a tile border

- **WHEN** a forest is drawn from a joined file and from its tiles
- **THEN** the same trees and the same clearings are in both

### Requirement: Water and banks in the natural look

In the natural look water SHALL be lighter along its shore than in the middle, on a narrow stream as far as its width allows, and a bridge SHALL lay a shadow on
the water beneath it. The shoreline SHALL stay clear, and at rest no frame SHALL be drawn for the water.

#### Scenario: Bridge over a river

- **WHEN** a low bridge over a wide river is seen from above
- **THEN** the water under its edge is darker, and the shore on both sides is a clear line

### Requirement: Landscape drawn light

Drawn light, the natural look SHALL leave out what of its landscape costs memory or frame time beyond what it cost before, and SHALL keep the colours of ground, forest
and water so that the same place is recognised.

#### Scenario: Mountains on a telephone

- **WHEN** Kamikochi is opened drawn light
- **THEN** it takes no more memory than before these rules beyond the spread of the measurement
