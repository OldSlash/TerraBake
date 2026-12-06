# Spec Delta

## ADDED Requirements

### Requirement: Infrastructure read

The viewer SHALL read the `infrastructure` layer, with the readers' checks of its roles, and
a file without the layer SHALL draw the same picture as before the layer existed.

#### Scenario: File without infrastructure

- **WHEN** a file baked without infrastructure is loaded
- **THEN** the picture equals the one drawn before this requirement, and the page loads
  without error

### Requirement: Large infrastructure drawn

The viewer SHALL draw from the infrastructure layer areas of the types bridge, pier and quay
and of the class platform as flat polygons, and lines of the types power and aerialway as
thin ribbons raised above the ground.

#### Scenario: Bridge outline and power line

- **WHEN** a file with the types bridge and power is loaded
- **THEN** its bridge outlines are drawn as flat polygons and its power lines as raised
  ribbons

### Requirement: Towers drawn as columns

The viewer SHALL draw points of the classes power_tower and pylon and of the type tower as
thin columns, of the stated height or, where none is stated, a starting height.

#### Scenario: Power tower with a height

- **WHEN** a power tower states a height of 42 m
- **THEN** its column is 42 m high

### Requirement: Small infrastructure not drawn

The viewer SHALL read and count every infrastructure feature outside the two requirements
above and SHALL draw nothing for it. `?layers=` SHALL name the layer `infrastructure` to
draw it, as for any layer.

#### Scenario: Street furniture not drawn

- **WHEN** a file with the types pedestrian and transportation is loaded
- **THEN** the page loads, the counters show the infrastructure features read, and no mesh is
  added for them

#### Scenario: Layer left out of `?layers=`

- **WHEN** a file with infrastructure is loaded with `?layers=buildings`
- **THEN** no infrastructure is drawn
