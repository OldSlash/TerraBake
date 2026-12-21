# Spec Delta

## ADDED Requirements

### Requirement: Native reports equal the reference's

The native baker SHALL write city, terrain and join reports that hold the reference's keys
and values for the same inputs and settings, differing only in the tool's name and in the
run's own figures (times, memory peaks and the geodesic check).

#### Scenario: Reports of a paired bake

- **WHEN** the five test areas are baked by both bakers in point mode and in grid mode, with
  terrain and joins
- **THEN** every report of the native bake equals the reference's report after `tool.name`
  and the run's own figures are left out

#### Scenario: Counts of whole features

- **WHEN** a building or a wall is cut into pieces by tile borders
- **THEN** both bakers count its data source and its height source once
