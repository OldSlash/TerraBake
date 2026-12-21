## ADDED Requirements

### Requirement: Quick point bake
The panel SHALL put the map, selection summary and bake action ahead of advanced controls. After the user picks a valid new point, one press of the bake action SHALL check, name, save and queue the area with the shipped defaults or edited settings. It SHALL report invalid inputs and require confirmation before replacing outputs.

#### Scenario: Fresh selection
- **WHEN** a user clicks the map and immediately presses Bake without naming an area
- **THEN** one run appears with the selected anchor, default rectangle and default steps

#### Scenario: Custom settings
- **WHEN** the user changes dimensions or steps before baking
- **THEN** the submitted run uses those changes and remains accessible in history

### Requirement: Paint world tiles
When the native service offers world mode the panel SHALL show its grid at usable zoom, distinguish selected, queued, active and published tiles, and support clicking, painting, erasing and clearing. It SHALL let the user explicitly rebake published cells, track the run, and open results.

#### Scenario: Paint across cells
- **WHEN** a stroke goes across adjacent squares and back over one, then the user erases another
- **THEN** only the remaining distinct squares are submitted

#### Scenario: Follow a rebake
- **WHEN** a user selects a published square and confirms replacement
- **THEN** the map distinguishes the active bake from earlier output and shows published coverage again after reopening
