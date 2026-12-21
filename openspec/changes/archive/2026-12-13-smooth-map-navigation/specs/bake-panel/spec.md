## ADDED Requirements

### Requirement: Interactive map redraw
The panel SHALL reuse unchanged base geography during selection updates, keep the map and selection aligned during pan and zoom, and restore the correct full-detail view after navigation. An older result SHALL NOT move the camera or replace a newer settled view.

#### Scenario: Paint without rebuilding geography
- **WHEN** the user drags a brush across a loaded map at a fixed scale
- **THEN** the stroke appears continuously without replaying the underlying geographic paths

#### Scenario: Navigate while detail is loading
- **WHEN** the user zooms and pans again before the fine map is ready
- **THEN** input continues to update the camera and the map settles at the last chosen position and scale
