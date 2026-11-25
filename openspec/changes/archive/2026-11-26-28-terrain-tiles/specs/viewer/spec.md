## MODIFIED Requirements

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, `?terrain=<path>` (a single file) or
the terrain switch, and without them SHALL draw exactly as before. `?terrain=1` SHALL load
the terrain file beside the city file or, for a tile set, the terrain tile beside each
loaded city tile (`<i>_<j>.terrain.parquet`) as the set's `index.json` lists it.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

#### Scenario: Terrain asked for on a tile set

- **WHEN** `?file=../data/baked/tokyo/index.json&terrain=1` is opened with Tokyo's terrain
  tiles baked beside its city tiles
- **THEN** the terrain tile of every loaded city tile is loaded, the map is drawn on its
  ground, and the page is marked ready

#### Scenario: Set without terrain

- **WHEN** a tile set whose `index.json` has no terrain part is opened with `?terrain=1`
- **THEN** the page shows an error saying that the set has no terrain tiles and naming
  `citybake bake-terrain`, and marks itself failed

#### Scenario: Terrain tile missing

- **WHEN** a tile set is opened with `?terrain=1` and the terrain tile of one loaded city
  tile cannot be loaded
- **THEN** the page shows an error naming that terrain tile and marks itself failed

## ADDED Requirements

### Requirement: Ground meshes of a tile set

With terrain on a tile set, the ground SHALL be one mesh per terrain tile over its
square, built as "Ground from the terrain grid" says; `?terrainstep=` SHALL also divide the
tile edge, and a mesh's points on a shared border SHALL have the same positions and heights
in the scene, bit for bit, as the neighbour's.

#### Scenario: No crack at a tile edge

- **WHEN** the ground meshes of two neighbouring terrain tiles are built
- **THEN** every point of one on their shared border has the position and height of the
  neighbour's point there, and no gap opens between them in any view

#### Scenario: Step that does not divide the tile

- **WHEN** a set of 1 000 m tiles is opened with `?terrain=1&terrainstep=30`
- **THEN** the page shows an error naming `terrainstep` and the tile edge, and marks itself
  failed

### Requirement: Terrain tile must belong to its city tile

With a tile set the viewer SHALL compare each terrain tile's `system` and `tile` fields
`mode`, `strip`, `size_m`, `i` and `j` with its city tile's and, when any differs, show an
error naming the tile and the field and mark itself failed without draping.

#### Scenario: Terrain tile of another set

- **WHEN** a set's terrain tile is replaced by the terrain tile of the same i and j from
  another area's set
- **THEN** the page shows an error naming that tile and `system`, and marks itself failed

### Requirement: Shared terrain borders checked on load

With a tile set the viewer SHALL compare the border points of every two loaded terrain
tiles that share a border and, on any difference in height or source key, show an error
naming both tiles and mark itself failed.

#### Scenario: Neighbours that disagree

- **WHEN** a loaded terrain tile holds another height than its east neighbour at one point
  of their shared border
- **THEN** the page shows an error naming both tiles and marks itself failed

### Requirement: Ground looked up across tiles

With a tile set the drawn ground's height, the terrain's surface height and the slope used
for shading SHALL be taken at any point from the terrain tile that holds it, and beyond the
loaded tiles from the nearest loaded tile, so that nothing near a tile edge depends on
which tile it belongs to.

#### Scenario: Shade across a tile edge

- **WHEN** the ground's shade is taken at a point of a shared border, for the mesh of each
  of the two tiles
- **THEN** both give the same shade, equal to the shade the set's joined terrain file gives
  there, and no line shows along the border in a picture

#### Scenario: Flat layer past its tile

- **WHEN** a triangle of a flat layer of one tile reaches 3 m into the neighbouring tile
- **THEN** its part in the neighbour lies on the neighbour's ground

### Requirement: Buildings past their tile on the neighbour's ground

With a tile set a building SHALL stand at the lowest ground height under all the vertices
of its outline, those in a neighbouring tile included.

#### Scenario: Building reaching downhill into the next tile

- **WHEN** a building of tile (0, 0) reaches 120 m into tile (1, 0), where the ground under
  it lies 3 m lower than anywhere under it in tile (0, 0)
- **THEN** its base lies at that lower height and no part of its base floats

### Requirement: Cut lines on terrain as one line

With terrain and a tile set, the loaded pieces of one cut line (one key in one layer,
ordered by their distance) SHALL be joined at their cut points into one line, which counts
as one part for the anchors and bases of decks and trenches and for the level roads' added
points, pulls and faces, so that a cut point between two loaded pieces is not an end. Each
piece SHALL draw its own stretch of that line.

#### Scenario: Deck across a tile edge

- **WHEN** a bridge deck crosses the border between two loaded tiles 20 m above a valley
  floor, its two ends on the ground in the two tiles
- **THEN** its base at the cut point lies on the line between the ground heights at its two
  ends, as for the uncut line, and the deck does not dip toward the valley at the border

#### Scenario: Road level across a tile edge

- **WHEN** a road on a hillside crosses the border between two loaded tiles
- **THEN** both pieces give the cut point the same height and pull at both edges of the
  ribbon, and the ribbon shows no step or gap at the border

#### Scenario: Piece without its neighbour

- **WHEN** a piece's cut end lies on the outer edge of the loaded tiles
- **THEN** that end is treated as a part's end, as at the edge of a single file

### Requirement: Terrain credit of a tile set

With a tile set, wherever the viewer shows or records the terrain's credit, it SHALL be
built from the attributions of the loaded terrain tiles, each credit once, in the order of
the set's attribution in `index.json`.

#### Scenario: Two levels over the loaded tiles

- **WHEN** the loaded terrain tiles credit DEM1A and, some of them, DEM5A
- **THEN** the terrain credit holds DEM1A's and DEM5A's credits, each once

### Requirement: Loaded terrain in the page's state

With terrain the page's state SHALL name what was loaded: for a single file its path, for
a tile set its `index.json`, the number of terrain tiles loaded and the source keys they
list.

#### Scenario: State of a set with terrain

- **WHEN** Kamikōchi's set is shown with terrain
- **THEN** the page's state names the set's `index.json`, 100 terrain tiles and the GSI
  source keys of those tiles

### Requirement: Tile borders on the ground

With terrain and `?tiles=1`, the tile borders SHALL be drawn on the ground.

#### Scenario: Border over a ridge

- **WHEN** a tile border crosses a ridge and the set is shown with `?terrain=1&tiles=1`
- **THEN** the border line follows the ground over the ridge and is not hidden under it

### Requirement: Terrain link of a tile set

In the folder list, a tile set whose `index.json` has a terrain part SHALL carry a second
link that opens it with terrain; a set without one SHALL have no such link.

#### Scenario: Set with terrain listed

- **WHEN** the listed folder holds the set `kamikochi` with terrain tiles and the set
  `osaka` without
- **THEN** the row of `kamikochi` has a terrain link and the row of `osaka` has none
