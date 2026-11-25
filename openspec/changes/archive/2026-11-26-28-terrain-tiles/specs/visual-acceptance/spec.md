## MODIFIED Requirements

### Requirement: Screenshots with terrain

`node viewer/tools/shoot.mjs --terrain` SHALL open every requested view with
`&terrain=1` and record in `shots.json` that terrain was on and which terrain file was
loaded (its SHA-256), or, for a tile set, the set's `index.json` (its SHA-256) and the
number of terrain tiles the page loaded.

#### Scenario: All views with terrain

- **WHEN** `node viewer/tools/shoot.mjs --all --terrain --run 18/terrain` runs with every
  area's terrain baked
- **THEN** one PNG per named view is written under `data/screens/18/terrain/`, and
  `shots.json` names the terrain file of each

#### Scenario: Set with terrain shot

- **WHEN** a view of Kamikōchi's tile set is shot with `--terrain`
- **THEN** its record in `shots.json` names the set's `index.json` with its SHA-256 and
  the 100 terrain tiles the page loaded

### Requirement: Terrain in the record

The change's `acceptance.md` SHALL hold one row per view shot with terrain, and per area
the provider, the sources used with their point counts, the terrain file's size, and the
time to the ready mark and the triangles drawn with and without terrain; for a tile set
also the number of terrain tiles, their bytes against the joined terrain file, and the
time to the ready mark and the triangles on the set against the joined files.

#### Scenario: Record complete

- **WHEN** `acceptance.md` is read after the terrain views are judged
- **THEN** it has a row for every view and the per-area figures listed above

## ADDED Requirements

### Requirement: Views on tile corners with terrain

Kamikōchi SHALL have the named view `slope-corner` and Boston the view `hill-corner`,
aimed at the corner of the set's tiles nearest to the target of `slope-road` and of
`boston-common`, from about 500 m, so that four terrain tiles meet in the middle of the
frame. The distance is the camera's distance to its target.

#### Scenario: Corner views exist

- **WHEN** `views.json` is read by its test
- **THEN** the targets of `slope-corner` and `hill-corner`, projected with their area's
  system, lie within 0.1 m of a corner of the set's tiles, and each camera lies between
  450 and 550 m from its target

### Requirement: Terrain seam items

Each view shot with terrain on a tile set SHALL be judged, besides the general checks, the
terrain items and the road items on slopes, against these items: no gap along a tile edge;
no line or step in the ground's shade along a tile edge; flat layers continuous across it;
roads and rail level on both sides of it with no step; decks and trenches straight across
it; buildings reaching into a neighbouring tile standing on its ground.

#### Scenario: Line in the shade

- **WHEN** a view with terrain shows a lighter or darker line along a tile edge
- **THEN** the view fails and the record names the edge

#### Scenario: Deck dipping at a tile edge

- **WHEN** a view with terrain shows a deck that bends down toward the ground where it
  crosses a tile edge
- **THEN** the view fails and the record names the place

### Requirement: Sets with terrain against joined files

Every named view shot with terrain on a tile set SHALL also be shot on the set's joined
city and terrain files. Every view whose two pictures differ SHALL be looked at, and the
record SHALL say what differs and why.

#### Scenario: Same ground both ways

- **WHEN** the Kamikōchi overview is shot with terrain on the set and on the joined files
- **THEN** the record names every difference, and the view fails if the ground or its shade
  differs along a tile edge
