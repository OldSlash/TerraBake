# Spec Delta

## ADDED Requirements

### Requirement: Buttons that open the bake panel

Under `citybake serve`, the folder list SHALL show a button that opens the bake panel, and a
shown map SHALL show a button "New area here" that opens it with the camera's target as the
point. Neither SHALL be drawn with `?still=1` or under another server, and neither SHALL
cover the back button, the counters or the switches.

#### Scenario: Map under the bake server

- **WHEN** Tokyo is shown under `citybake serve` without `?still=1`
- **THEN** the back button, the counters, the switches and the "New area here" button are
  all fully visible, none covering another

#### Scenario: Map under the standard server

- **WHEN** Tokyo is shown under `python -m http.server`
- **THEN** no "New area here" button is drawn, and the page looks as before this change
