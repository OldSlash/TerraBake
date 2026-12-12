# Spec Delta

## ADDED Requirements

### Requirement: One notice for the grid

The grid folder SHALL hold one `NOTICE.txt`, and with terrain one `terrain.NOTICE.txt`,
for all strips: the licence and its link, every release or provider version and every
dataset or source ever baked into the folder with its licence and credit, and how the
files were made. They SHALL hold no feature or point count, area or tile count, and SHALL
be written without reading a tile of another bake.

#### Scenario: Second area
- **WHEN** an area whose features name a new dataset is baked into the grid folder
- **THEN** `data/baked/grid/NOTICE.txt` credits it beside every earlier one

#### Scenario: Either order
- **WHEN** two areas are baked into an empty grid folder in one order and in the other
- **THEN** both notices have the same SHA-256

## MODIFIED Requirements

### Requirement: Notice file next to each city file

The bake SHALL write a notice with the ODbL notice and its link, each source with its
licence and feature count, the release, the fetched box, the area, and how the files were
made (tool name and version, settings, where the tool's source is): `NOTICE.txt` per point
set over all its tiles, saying that each tile's credit is in its header, and
`<area>.NOTICE.txt` beside a joined file; the grid's notice is as 'One notice for the
grid' says.

#### Scenario: Notice complete

- **WHEN** a notice file is read
- **THEN** it holds every item listed above, and its feature counts per source add up to
  the features in the files it covers

#### Scenario: Notice of a strip

- **WHEN** a second area is baked into a grid strip folder
- **THEN** the grid's `NOTICE.txt` credits the datasets of both, and the strip folder
  holds no notice

### Requirement: Notice file next to each terrain file

The terrain bake SHALL write `terrain.NOTICE.txt` beside a point set's `set.json`,
covering every terrain tile of the set, and `<area>.terrain.NOTICE.txt` beside a joined
terrain file, each with every source used, its licence, its credit and its point count
(each point once), the provider and its version, the date of the fetch, the set's mode,
system and tile edge, the area's box, and how the files were made: tool name and version,
settings, and where the tool's source is.

#### Scenario: Terrain notice complete

- **WHEN** a terrain notice is read
- **THEN** it holds every item listed above, and its point counts per source plus the
  points without data equal the points it covers, each counted once

#### Scenario: Notice of a grid strip

- **WHEN** two areas have been baked with terrain into one grid folder
- **THEN** the grid's terrain notice credits every source any of their tiles lists

### Requirement: Tile sets in the data licence statement

`DATA-LICENSE.md` SHALL state that every tile is a database under ODbL 1.0 carrying its
own credit line in its header, that a set is handed on with its `NOTICE.txt` and
`set.json`, and that a tile handed on alone goes with the notice of its set.

#### Scenario: Statement covers tiles

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it describes tiles and tile sets as above and names where their credits are
  found
