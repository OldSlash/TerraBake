# Spec Delta

## ADDED Requirements

### Requirement: Native joins where the reference joins

The native join SHALL join every set the reference joins and SHALL stop where the reference
stops: it SHALL join the city of an area that has no terrain tiles, also in a grid whose
`set.json` has a terrain part, and it SHALL join a terrain raster of any size the reference
joins, a band of blocks at a time.

#### Scenario: Area without terrain in a grid with terrain

- **WHEN** a grid holds the terrain of one area and the city of another without terrain
  tiles, and the second area is joined by both bakers
- **THEN** both write its joined city file, with the same bytes, and neither stops for a
  terrain tile

#### Scenario: Joined raster over 100 million points

- **WHEN** two terrain tiles at opposite corners of a grid of 10 001 by 10 001 points are
  joined by both bakers
- **THEN** both write the joined terrain file, with the same bytes

### Requirement: Native city join in the reference's edge cases

The native city join SHALL give the reference's rows where pieces of a line lie at the same
distance and where a part of a polygon group has no area, and SHALL stop as the reference
does where two different nodes fall on one joined vertex.

#### Scenario: Pieces at the same distance

- **WHEN** two pieces of a cut line start at the same distance and one of them is the piece
  the line goes on with
- **THEN** the native joined file holds the line as one row, as the reference's does, with
  the same bytes

#### Scenario: Part without area

- **WHEN** a polygon group to be merged holds a part without area
- **THEN** both bakers drop that part and merge the rest, and the joined files are equal

#### Scenario: Two nodes on one vertex

- **WHEN** a tile gives two different nodes for one vertex of a line to be joined
- **THEN** both bakers stop when they read the tile, with the same message, and neither
  writes the joined file

### Requirement: Block and tile edge checked with the settings

The native baker SHALL refuse, when it reads the settings and before any data is read, a
block edge that is not a whole number of tile edges when a join is asked for, as the
reference does.

#### Scenario: Block of 1 500 m over tiles of 1 000 m

- **WHEN** the settings ask for a join with `block_m = 1500` and tiles of 1 000 m
- **THEN** both bakers stop naming `block_m` before reading the fetch, and write nothing
