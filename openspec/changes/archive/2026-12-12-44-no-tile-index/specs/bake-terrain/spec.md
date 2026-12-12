# Spec Delta

## ADDED Requirements

### Requirement: Terrain facts of a set

The `terrain` part of `set.json` SHALL give the provider's name, version and fetch date,
the cell, the height unit, the settings, the tool version and the sources used. The
terrain bake SHALL rewrite only that part, and SHALL stop, writing nothing, when
`set.json` holds another mode, anchor, tile edge or unit, naming the field.

#### Scenario: Terrain baked first
- **WHEN** the terrain of an area is baked as tiles before its city
- **THEN** `set.json` holds the mode, system, tile edge and the terrain part, and the city
  bake run afterwards adds its part and keeps the terrain part

#### Scenario: Another tile edge
- **WHEN** `set.json` was written for 1 000 m tiles and the terrain bake runs with 500 m
- **THEN** the command exits with code 1, names the tile edge, and writes nothing

## MODIFIED Requirements

### Requirement: Terrain bake from the newest terrain fetch

`citybake bake-terrain <area>... | --all` SHALL read the newest folder under
`data/raw/<area>/terrain/`, check every stored tile against the manifest's SHA-256, and
write the area's terrain as "Terrain output of a set" and "Joined terrain file from the
tiles" say. It SHALL read the anchors of the area's city files and SHALL not change a city
file or the city part of a set's `set.json`.

#### Scenario: Tile changed after the fetch

- **WHEN** one stored tile's bytes differ from its SHA-256 in the manifest
- **THEN** the command exits with code 1, names the tile, and writes nothing

#### Scenario: No terrain fetched

- **WHEN** an area has no terrain folder
- **THEN** the command exits with code 1 and says which fetch command to run

### Requirement: Shared edge rows identical

Two terrain tiles of a set that share a border SHALL hold the same height and the same
source key at every point on it, bit for bit. After writing the tiles the bake SHALL
compare every shared border of the set and, on any difference, exit with code 1 naming the
two tiles and the first point that differs, before anything is moved into place.

#### Scenario: Every border of a set

- **WHEN** the terrain set of Kamikōchi has been baked
- **THEN** every border shared by two of its tiles holds equal heights and source keys
  from both sides, and so does every corner from all four tiles

#### Scenario: Difference found

- **WHEN** a test changes one height on the east column of one tile before the comparison
- **THEN** the comparison fails, naming that tile, its east neighbour and the point

### Requirement: Terrain output of a set

The terrain tiles SHALL be written as `<i>_<j>.terrain.parquet` beside the city tiles of
the set, in `data/baked/<area>/tiles/` in point mode and in `data/baked/grid/<strip>/` in
grid mode, with `terrain.NOTICE.txt` beside the set's `set.json` and `terrain.report.json`
in the set folder (point) or the strip folder (grid).

#### Scenario: Point set

- **WHEN** the terrain of Kamikōchi is baked as tiles
- **THEN** `data/baked/kamikochi/tiles/` holds `0_0.terrain.parquet` beside
  `0_0.city.parquet`, and `terrain.NOTICE.txt` and `terrain.report.json` beside its
  `set.json`

### Requirement: Grid tiles never mixed

In grid mode the terrain bake SHALL stop, writing nothing, when the grid folder's
`set.json` already holds a terrain part whose provider, provider version, fetch date,
settings or tool version differ from this bake's, naming the field.

#### Scenario: Same grid tile from two areas

- **WHEN** two areas fetched on the same day from the same provider version both hold one
  grid tile of strip 137 and are baked one after the other
- **THEN** the second bake writes that tile with the same SHA-256 as the first

#### Scenario: Another fetch date

- **WHEN** the grid's `set.json` gives terrain fetched on one date and an area fetched on
  another date is baked into the same grid folder
- **THEN** the command exits with code 1, names the fetch date, and writes nothing

### Requirement: Same terrain tiles on every system

Terrain tiles and joined terrain files baked on Windows and on Linux from the same fetch
and settings SHALL be byte-identical, and so SHALL their notices and `set.json`; the
terrain reports SHALL be equal once their step times are left out.

#### Scenario: Kamikōchi and Boston on two systems

- **WHEN** the terrain sets of Kamikōchi (GSI) and Boston (Mapterhorn) and their joined
  files are baked on Windows and on Linux from the same fetches
- **THEN** every terrain tile, joined terrain file and terrain notice has the same SHA-256
  on both, the `set.json` files are equal, and the reports are equal without their step
  times

### Requirement: Terrain tiles of other areas brought up to date

As its last step, the terrain bake SHALL rewrite the header of every other terrain tile in
the strip that no longer answers its city tile's anchors, or that holds an anchor in a
tile this bake wrote, whose four points it takes again from that tile; the bytes before
its footer kept. Points not baked SHALL thus be filled in by the terrain bake of the area
holding them, whichever area is baked first.

#### Scenario: Neighbour area baked later

- **WHEN** an area is baked into a strip beside another area's tiles, its city bake
  completes the seams of the other area's edge tiles, and its terrain is baked
- **THEN** the other area's terrain tiles beside those city tiles answer their anchors
  again, and only their headers have changed

#### Scenario: Neighbour's terrain baked later

- **WHEN** a terrain tile holds an anchor of source −1 in another area's tile, and that
  area's terrain is then baked
- **THEN** the terrain tile's anchor holds the four points of that area's new terrain
  tile, only its header has changed, and the report gives `tiles_brought_up_to_date` 1

## REMOVED Requirements

### Requirement: One index for city and terrain tiles

**Reason**: There is no index.

**Migration**: See 'Terrain facts of a set'.

### Requirement: Terrain part of the set's index

**Reason**: A list of every terrain tile grows with the map.

**Migration**: Read the terrain tiles; the facts of the set are in `set.json`.
