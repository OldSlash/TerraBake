# Spec Delta

## MODIFIED Requirements

### Requirement: Fog at a distance from the camera
In every look the fog SHALL at the nearest be whole 1 500 m from the camera, or at four times the distance between
the camera and its target or five times the height of the camera over the ground, where one of these is more, so
that it begins well behind what is looked at. It SHALL set in at half of that distance. It SHALL NOT come
nearer by any setting.

#### Scenario: Zooming in
- **WHEN** the camera goes from 370 m to 50 m from its target, 100 m over the ground
- **THEN** the fog is whole at 1 500 m all the way

#### Scenario: A city from above
- **WHEN** the camera looks at a city from 1 250 m, 57° from straight down
- **THEN** the fog sets in no nearer than 2 500 m

#### Scenario: A whole map
- **WHEN** the camera looks at a map of 10 km from 17 km
- **THEN** the whole map is seen

### Requirement: Setting the fog
`?fog=<percent>` SHALL set how much fog a map has: 100, the default, is the fog at the nearest, less divides 100 by
the percent and puts it so many times farther off, and 0 is no fog, with the whole map drawn. A map opened with
`?asis=1` SHALL have no fog unless `?fog=` gives some.

#### Scenario: Opened with half the fog
- **WHEN** a map is opened with `?fog=50`, the camera 300 m from its target and 100 m over the ground
- **THEN** the fog is whole at 3 000 m and the slider stands in its middle

#### Scenario: Not a percent
- **WHEN** a map is opened with `?fog=150`
- **THEN** the page says that fog goes from 0 to 100

#### Scenario: Turned off
- **WHEN** the slider is drawn to its right end
- **THEN** it reads "No fog", the whole map is drawn without fog, and the address holds `fog=0`

#### Scenario: Another look
- **WHEN** the fog is set and another look is chosen
- **THEN** the fog stays as it was set

## ADDED Requirements

### Requirement: Slider of the fog
The bar over a map SHALL have a slider from 100 % of the fog at its left end to none at its right. It SHALL tell how
far from the camera the fog is whole in the picture that is drawn. The picture SHALL follow the hand, and the address
SHALL keep what is set.

#### Scenario: From every height
- **WHEN** the slider is moved to the right with the camera 300 m, 1 250 m or 5 000 m from its target
- **THEN** the fog goes farther off with every step, and the number told grows with it
