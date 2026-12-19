# Spec Delta

## MODIFIED Requirements

### Requirement: Shared tile edges pair exactly

For every border two tiles of a set share, chunk borders included, line pieces ending on
it from one side SHALL start on it from the other at the same point, key, cut code and
height, with a distance not smaller and matching spans of one vertex; the polygons of each
layer and kind SHALL meet it at the same points, but for a crossing rounded onto a tile
corner and an outline lying on the border line before the cut.

#### Scenario: Every border of a test area

- **WHEN** the 1 000 m point set of each test area and Kobe, and every set in
  `data/baked/`, is checked by `cargo test`
- **THEN** every shared border passes, and a failure names the two tiles, the layer and the
  point

### Requirement: Tile folder without an index

A bake SHALL write into a tile folder no file that lists its tiles, and SHALL write files of
the same names for the same area and settings on every run.

#### Scenario: Same names from both bakers

- **WHEN** Kamikōchi is baked twice in point mode into two empty folders
- **THEN** the two folders hold files of the same names, and neither holds
  `tile-index.json`
