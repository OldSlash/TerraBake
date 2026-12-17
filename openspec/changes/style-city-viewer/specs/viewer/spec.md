# Viewer changes

## ADDED Requirements

### Requirement: City lighting and optional shadows
The viewer SHALL use a warm sun, cool sky, more distinct water and vegetation, and fog whose near and far limits follow the camera distance. The viewer SHALL keep shadows disabled by default and allow a URL and an interactive switch to enable shadows without altering the dataset. The shadow map SHALL be reused between camera frames within its coverage, updated on scene changes and released on disabling.

#### Scenario: Default render
- **WHEN** a map is opened without shadow options
- **THEN** the new palette, lighting and fog are visible and no shadow texture is allocated

#### Scenario: Shadows over a moving window
- **WHEN** a user enables shadows and moves onto a new group of tiles
- **THEN** the current solids cast shadows on the visible ground and the new meshes retain the palette

#### Scenario: Disable shadows
- **WHEN** a user disables shadows
- **THEN** the same camera and map remain visible, the shadow pass stops and the shadow target is released

### Requirement: Optional viewer movement
The viewer SHALL provide an explicit smooth flyover and an assembly animation for loaded flat tile sets. Each action SHALL stop on completion, a stop request or navigation input. The viewer SHALL preserve the initial camera and stationary rendering until the user requests motion. Still captures SHALL omit the new controls.

#### Scenario: Assembly
- **WHEN** assembly is requested on a flat tile set
- **THEN** the loaded tile meshes move together before normal merged rendering resumes

#### Scenario: Interrupt flight
- **WHEN** the user takes control during a flight
- **THEN** camera navigation resumes from the current pose and automatic motion stops
