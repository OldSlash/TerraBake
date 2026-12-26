# Spec Delta

## MODIFIED Requirements

### Requirement: City lighting and optional shadows
The viewer SHALL use a warm sun, cool sky, more distinct water and vegetation, and fog. The viewer SHALL keep shadows disabled by default and allow a URL and an interactive switch to enable shadows without altering the dataset. The shadow map SHALL be reused between camera frames within its coverage, updated on scene changes and released on disabling.

#### Scenario: Default render
- **WHEN** a map is opened without shadow options
- **THEN** the new palette, lighting and fog are visible and no shadow texture is allocated

#### Scenario: Shadows over a moving window
- **WHEN** a user enables shadows and moves onto a new group of tiles
- **THEN** the current solids cast shadows on the visible ground and the new meshes retain the palette

#### Scenario: Disable shadows
- **WHEN** a user disables shadows
- **THEN** the same camera and map remain visible in every look, the houses with their walls, the shadow pass stops and the shadow target is released

## ADDED Requirements

### Requirement: Fog at a distance from the camera
In every look the fog SHALL be whole at one distance from the camera, 1 500 m unless another is chosen, and
SHALL set in at half of it. That distance SHALL NOT change while the camera comes nearer to what it looks
at. It SHALL grow only to twice the distance between the camera and its target or three times the height of
the camera over the ground, where one of these is more.

#### Scenario: Zooming in
- **WHEN** the camera goes from 700 m to 50 m from its target, 100 m over the ground
- **THEN** the fog is whole at 1 500 m all the way

#### Scenario: A whole map
- **WHEN** the camera looks at a map of 10 km from 17 km
- **THEN** the whole map is seen

### Requirement: Nothing drawn behind the fog
The viewer SHALL NOT draw what lies where the fog is whole, and the fog SHALL end there in the colour of
the sky or the backdrop behind it, so that no edge of what is left out shows.

#### Scenario: Mountains behind a city
- **WHEN** a city is looked at from 500 m with mountains 3 km behind it
- **THEN** the mountains are neither drawn nor seen as a shape before the sky

#### Scenario: Turning and flying
- **WHEN** the camera moves, turns or zooms
- **THEN** each frame shows what a selection made for that frame alone would show

### Requirement: Setting the fog
The bar over a map SHALL have a slider for the distance of the fog, from 500 m to 20 km, with no fog at its
end. The picture SHALL follow the hand, and the address SHALL keep the distance as `?fog=<metres>`, 0 for no
fog. Without fog the whole map SHALL be drawn. A map opened with `?asis=1` SHALL have no fog unless `?fog=`
gives one.

#### Scenario: Turned off
- **WHEN** the slider is drawn to its right end
- **THEN** it reads "No fog", the whole map is drawn without fog, and the address holds `fog=0`

#### Scenario: Another look
- **WHEN** the fog is set and another look is chosen
- **THEN** the fog stays as it was set
