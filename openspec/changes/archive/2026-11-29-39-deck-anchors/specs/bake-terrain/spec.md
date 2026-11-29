# Spec Delta

## ADDED Requirements

### Requirement: Grid points around the anchors

For each anchor of the city tile beside a terrain tile, the terrain bake SHALL write into the
terrain tile the four grid points around it, equal to those grid points of the terrain tile
that holds them: sampled as grid points are, from their whole indices, by the finest level
that covers them, where the fetch covers them; else taken with their sources from the
terrain tile of the strip that holds them.

#### Scenario: Anchor inside the area

- **WHEN** an anchor lies in a neighbouring tile of the area
- **THEN** its four points have the heights and sources of the same grid points in that
  neighbour's terrain tile

#### Scenario: Anchor in another area's tile

- **WHEN** an anchor of a grid tile lies in a tile of the strip that another area baked with
  its terrain, past this area's fetch
- **THEN** its four points are those of that area's terrain tile

### Requirement: An anchor never stops the terrain bake

A point's source that the fetch does not list SHALL be listed with the header entry the
terrain tile holding the point gives it. Where neither the fetch nor a terrain tile holds an
anchor's points, they SHALL be written as not baked (source −1, height 0) and the bake SHALL
go on, its report counting those anchor cells and its log naming the tiles holding them.

#### Scenario: Anchor from a source this fetch lacks

- **WHEN** the terrain tile of another area that holds an anchor's points names a source this
  area's fetch does not list
- **THEN** the terrain tile beside the anchor's city tile lists that source with `points` 0 as
  the other tile's header gives it, its anchor points name it, and its credit line credits it

#### Scenario: Anchor where no terrain is baked

- **WHEN** an anchor of a grid tile lies in a tile of the strip whose area has city tiles but
  no terrain, past this area's fetch
- **THEN** the bake writes every tile, the anchor's four points hold the source −1 and the
  height 0, and the report gives `anchor_cells_without_terrain` 1

### Requirement: Terrain tiles of other areas brought up to date

As its last step, the terrain bake SHALL rewrite the header of every other terrain tile in the
strip that no longer answers its city tile's anchors, or that holds an anchor in a tile this
bake wrote, whose four points it takes again from that tile; the bytes before its footer
kept and its index entry updated. Points not baked SHALL thus be filled in by the terrain
bake of the area holding them, whichever area is baked first.

#### Scenario: Neighbour area baked later

- **WHEN** an area is baked into a strip beside another area's tiles, its city bake completes
  the seams of the other area's edge tiles, and its terrain is baked
- **THEN** the other area's terrain tiles beside those city tiles answer their anchors again,
  and only their headers have changed

#### Scenario: Neighbour's terrain baked later

- **WHEN** a terrain tile holds an anchor of source −1 in another area's tile, and that
  area's terrain is then baked
- **THEN** the terrain tile's anchor holds the four points of that area's new terrain tile,
  only its header has changed, the strip's index gives its new SHA-256, and the report gives
  `tiles_brought_up_to_date` 1

### Requirement: Anchors of the joined terrain file

The joined terrain file SHALL take the anchors of the joined city file, each anchor's four
points from a terrain tile holding an anchor in the same grid cell, or, in the terrain bake,
taken as "Grid points around the anchors" says when no terrain tile holds one, and as not
baked (source −1) when the join alone finds none.

#### Scenario: City tiles removed by the bake's join

- **WHEN** an area is baked with `[output] join = true` and `keep_tiles = false`, so that its
  city tiles are gone when its terrain is baked
- **THEN** the terrain tiles hold no anchor points, and the joined terrain file holds the
  anchor points of the joined city file, sampled from the fetch

### Requirement: Terrain bake needs the city files

The terrain bake SHALL stop before writing, naming the area and `citybake bake`, when the
area has neither its city tiles nor its joined city file in the output folder.

#### Scenario: Terrain baked before the city

- **WHEN** `citybake bake-terrain tokyo` runs on an output folder without Tokyo's city set or
  joined city file
- **THEN** the command exits with code 1, names Tokyo and `citybake bake`, and writes nothing

## MODIFIED Requirements

### Requirement: Terrain bake from the newest terrain fetch

`citybake bake-terrain <area>... | --all` SHALL read the newest folder under
`data/raw/<area>/terrain/`, check every stored tile against the manifest's SHA-256, and
write the area's terrain as "Terrain output of a set" and "Joined terrain file from the
tiles" say. It SHALL read the anchors of the area's city files and SHALL not change a city
file or the city part of a set's `index.json`.

#### Scenario: Tile changed after the fetch

- **WHEN** one stored tile's bytes differ from its SHA-256 in the manifest
- **THEN** the command exits with code 1, names the tile, and writes nothing

#### Scenario: No terrain fetched

- **WHEN** an area has no terrain folder
- **THEN** the command exits with code 1 and says which fetch command to run
