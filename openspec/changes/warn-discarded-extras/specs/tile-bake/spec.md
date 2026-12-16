# Spec Delta

## Purpose

A point bake with automatic joining and tile removal can finish successfully while losing every requested optional field.

## ADDED Requirements

### Requirement: Warn before discarding enabled tile fields

A point city bake with any enabled extra field, automatic joining and tile retention disabled SHALL warn before baking, identify a way to keep the data and include the warning in its report. The panel SHALL display the warning and seek confirmation before submitting that bake.

#### Scenario: Discarded optional fields
- **WHEN** a point bake enables street names with automatic join and removal of tiles
- **THEN** the CLI warns on standard error and the report identifies how to retain the fields

#### Scenario: Cancel in the panel
- **WHEN** the user declines the prompt
- **THEN** no area is saved and no run is submitted

#### Scenario: Safe combinations
- **WHEN** the run retains tiles, uses a grid, enables no extra fields or only performs a separate join
- **THEN** the loss warning is absent
