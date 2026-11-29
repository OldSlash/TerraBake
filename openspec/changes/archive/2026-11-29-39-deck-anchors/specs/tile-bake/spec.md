# Spec Delta

## ADDED Requirements

### Requirement: Seams completed after the chunks

After the last chunk, the bake SHALL give every cut end that needs an anchor its anchor on
the line through its own tiles and the tiles already in the output folder, from what the
chunks return of their pieces and the segment layers of those other tiles alone. A tile
whose anchors change SHALL get only its header rewritten, the bytes before its footer kept,
and its index entry updated; another bake's tile goes through the partial folder.

#### Scenario: Tile corrected at a chunk border

- **WHEN** a chunk writes a tile whose deck leaves the chunk off the ground and lands in the
  next chunk
- **THEN** after the last chunk the tile's header holds the landing, its bytes before the
  footer are those the chunk wrote, and the index gives its new size and SHA-256

#### Scenario: Neighbour area completes a seam

- **WHEN** an area is baked into a strip folder beside another area's tiles, and a viaduct of
  the other area's edge tile is cut off the ground at their common border
- **THEN** that tile's header is rewritten with the viaduct's anchor in the new area's tiles,
  the strip's index gives its new size and SHA-256, and a failed bake leaves it as it was

### Requirement: Terrain of the strip brought up to date

As its last step in grid mode, the city bake SHALL rewrite only the header of every terrain
tile of the strip beside a city tile it wrote or rewrote that no longer answers that city
tile's anchors, through the partial folder: each anchor's four points kept where the header
holds them, else taken with their sources from the strip's terrain tile holding them, else
as not baked (source −1). The bake SHALL never stop for an anchor's terrain.

#### Scenario: Terrain of a neighbour brought up to date

- **WHEN** an area is baked with its terrain into a strip, and then the city alone of an area
  beside it, whose seams give the first area's edge tile a deck's anchor in a tile without
  terrain
- **THEN** the first area's terrain tile beside that city tile answers its anchors again,
  that anchor's four points of source −1 and the others' from the first area's terrain, only
  its header has changed, and the strip index's terrain part gives its new SHA-256

### Requirement: Terrain part after the city bake

For each terrain tile whose anchors the city bake rewrote, the strip index's `terrain` part
SHALL give its new size, SHA-256 and credit line; when the tile lists a source more, that
source SHALL join the tile's point counts with 0, and the part's credit line and
`terrain.NOTICE.txt` SHALL be rebuilt from every terrain tile's sources.

#### Scenario: Source added by an anchor

- **WHEN** the city bake gives a terrain tile an anchor whose points come from another
  area's terrain tile with a source the tile did not list
- **THEN** the tile lists that source with `points` 0, the terrain part's credit line and
  the strip's terrain notice credit it, and the tile's entry counts it with 0 points

## MODIFIED Requirements

### Requirement: One index shared with the terrain

The city bake SHALL rewrite only the common fields and the `city` part of `index.json`,
through a temporary file and a rename, keeping every other part but for the `terrain`
part's entries of the terrain tiles whose anchors it rewrote, and their credits. When the
index holds another part and its mode, anchor or strip, tile edge or unit differ from the
city bake's, the bake SHALL stop before reading any raw row, naming the field.

#### Scenario: Terrain baked first

- **WHEN** a set's index holds only a terrain part and the city of the area is baked with
  the same tiles
- **THEN** the index holds both parts, the terrain part unchanged

#### Scenario: Another tile edge beside terrain

- **WHEN** a set's index holds a terrain part for 1 000 m tiles and the city bake runs with
  500 m tiles
- **THEN** the bake exits with code 1 naming the tile edge and writes nothing

### Requirement: Grid tiles the same from every area

A grid tile baked for any area SHALL have the same bytes once its strip folder holds the
same tiles. A bake that gives a tile already in its strip folder other bytes, after the seams
of both are completed over the strip's tiles, SHALL stop before moving anything into place,
naming the tile and both SHA-256. A bake whose release, tile header settings, layers, tile
edge or tool version differ from the strip's index SHALL be refused before reading any raw
row.

#### Scenario: Same tiles from two areas

- **WHEN** the 6 × 6 km area around a test area's anchor and a diamond-shaped polygon area
  inside it are baked in grid mode with 1 000 m tiles from the test area's fetch, each into
  its own output folder
- **THEN** every tile of the diamond has the same bytes before its footer as the larger
  area's tile of the same strip, i and j, and its header differs at most in `cut_anchors` and
  `anchorless_rows` at cut ends whose line leaves the diamond's tiles

#### Scenario: Two areas in either order

- **WHEN** two overlapping areas are baked in grid mode into one output folder, once in one
  order and once in the other
- **THEN** both folders hold the same tiles with the same SHA-256

#### Scenario: Another release refused

- **WHEN** strip 139 holds tiles of release `2026-11-18.0` and an area is baked there from
  another release
- **THEN** the bake exits with code 1 naming the strip, both releases and the folder, and
  writes nothing
