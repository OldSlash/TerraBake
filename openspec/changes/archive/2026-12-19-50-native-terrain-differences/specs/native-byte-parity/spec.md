# Spec Delta

## ADDED Requirements

### Requirement: Native terrain bake stops and warns as the reference

The native terrain bake SHALL stop where the reference stops and warn where it warns: it
SHALL stop before writing when the area has no city files, SHALL refuse to add to a strip
tiles the reference would keep apart, and SHALL give the reference's warning, report entry
and terminal lines for a spacing finer than the data.

#### Scenario: Terrain without the city

- **WHEN** an area's terrain is baked into an output folder that holds neither its city
  tiles nor its joined city file
- **THEN** both bakers stop naming the area and the city bake command, and write nothing

#### Scenario: Spacing finer than the data

- **WHEN** an area is baked at a spacing finer than the resolution of its elevation data
- **THEN** the native report holds the reference's entry for it and the terminal shows the
  reference's lines

#### Scenario: Strip holding tiles of another spacing

- **WHEN** a strip holds terrain tiles of 2 m spacing and an area is baked into it at 4 m
- **THEN** both bakers stop naming the strip, and the strip's tiles are as they were

### Requirement: Native terrain tiles equal for copied sources

A native terrain tile SHALL list the sources that only copied anchor points name in the
reference's order, and SHALL match a source name, clip a latitude and name the tile a bake
stops for as the reference does.

#### Scenario: Two sources the fetch lacks

- **WHEN** the anchors of two tiles of one chunk take their points from terrain tiles naming
  two sources this area's fetch does not list
- **THEN** the native terrain tiles have the bytes of the reference's

#### Scenario: Tile not covered

- **WHEN** an area is widened past its terrain fetch and baked by both bakers
- **THEN** both stop naming the same elevation tile

### Requirement: Other tiles of a strip read by their footer

The native terrain bake SHALL read, of a terrain tile of the strip it did not write, only
what its header needs, and SHALL write the same files as a bake that reads the tiles whole.

#### Scenario: Strip of 500 tiles

- **WHEN** one area of four tiles is baked into a strip that holds 500 terrain tiles of
  other areas
- **THEN** the files written equal those of the bake before this requirement, and the bytes
  read from the other tiles are those of their footers
