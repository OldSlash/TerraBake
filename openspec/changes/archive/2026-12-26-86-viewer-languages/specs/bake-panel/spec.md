# Spec Delta

## ADDED Requirements

### Requirement: Size warning in the language of the page

The panel SHALL word the size warning, and the warning that a joined file leaves out the extras, in the language of
the page, with the figures the server gives.

#### Scenario: Warning in Dutch

- **WHEN** an area is checked in the Dutch panel
- **THEN** its tiles, chunks, memory, time and distortion stand there in Dutch, with the numbers of the line that
  `terrabake bake` prints for the same area and settings

## MODIFIED Requirements

### Requirement: Refusals on the fields

A refusal of the server that names paths SHALL be shown, worded by the page, on the field of each path it names,
and the rules between settings SHALL be shown beside the fields they tie.

#### Scenario: Margin below twice the reach

- **WHEN** `bake.tiles.margin_m` is set to 2000 and the run is checked
- **THEN** the message is shown on `margin_m` and on `reach_m`, and the run cannot start
