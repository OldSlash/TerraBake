## ADDED Requirements

### Requirement: Rendering a stationary map
The Three.js viewer SHALL avoid submitting repeated unchanged frames while idle and SHALL redraw after camera movement, changes of visible layers, tile replacement, and resize.

#### Scenario: Resume after idle
- **WHEN** the camera remains still and then the user moves it
- **THEN** the completed scene stays visible without repeated draws and the next view is rendered with updated counters
