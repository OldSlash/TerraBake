# Spec Delta

## ADDED Requirements

### Requirement: Numbers of a snapshot compared by value

A read through a pinned snapshot SHALL compare the numbers of a tile's header with those of
the manifest by their values, whatever their spelling in the two files.

#### Scenario: Whole number written two ways

- **WHEN** a manifest gives the tile edge as `1000` and a tile's header gives it as `1000.0`
- **THEN** the tile is read, and a tile whose edge is 2 000 m is still refused
