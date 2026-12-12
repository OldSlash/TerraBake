# Spec Delta

## ADDED Requirements

### Requirement: Tiles checked by their headers

Each tile the viewer loads SHALL have a `tile` object whose mode, edge, i and j (and
strip) are those of its file name and folder, the set's `unit_m`, and one `system` with
every other loaded tile, that of `set.json` for a point set. On any difference the page
SHALL show an error naming the tile and the field, draw nothing, and mark itself failed.

#### Scenario: Tile of another set
- **WHEN** a tile of Tokyo's set is replaced by Osaka's tile of the same i and j
- **THEN** the page shows an error naming that tile and `system`, and is marked failed

#### Scenario: Damaged tile
- **WHEN** one byte of a tile's data is changed after the bake
- **THEN** the page shows an error naming that tile, and is marked failed

## MODIFIED Requirements

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, `?terrain=<path>` (a single file) or
the terrain switch, and without them SHALL draw exactly as before. `?terrain=1` SHALL load
the terrain file beside the city file or, for a tile set, the terrain tile beside each
loaded city tile (`<i>_<j>.terrain.parquet`) from the same folder.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

#### Scenario: Terrain asked for on a tile set

- **WHEN** `?file=../data/baked/tokyo/set.json&terrain=1` is opened with Tokyo's terrain
  tiles baked beside its city tiles
- **THEN** the terrain tile of every loaded city tile is loaded, the map is drawn on its
  ground, and the page is marked ready

#### Scenario: Set without terrain

- **WHEN** a tile set whose `set.json` has no terrain part is opened with `?terrain=1`
- **THEN** the page shows an error saying that the set has no terrain tiles and naming
  `citybake bake-terrain`, and marks itself failed

#### Scenario: Terrain tile missing

- **WHEN** a tile set is opened with `?terrain=1` and the terrain tile of one loaded city
  tile cannot be loaded
- **THEN** the page shows an error naming that terrain tile and marks itself failed

### Requirement: Entries of the folder list

The list SHALL hold a link up to the parent folder (none at the server's root), then each
subfolder that is not a tile set, then each map: every city file (a name ending in
`.city.parquet`) and every tile set, sorted by name, a city file before a set of the same
name. A city file SHALL show its name without `.city.parquet` and its size in MiB with one
decimal, when the server gives the size. Names starting with a dot and every other file
SHALL be left out.

#### Scenario: Other files left out

- **WHEN** the listed folder holds `tokyo.city.parquet`, `tokyo.report.json`,
  `tokyo.NOTICE.txt`, `tokyo.terrain.parquet` and a folder `.cache`
- **THEN** the list shows one map, `tokyo`, and no folder

#### Scenario: Size of a map

- **WHEN** the server gives the size of `tokyo.city.parquet` as 5 651 036 bytes
- **THEN** its row shows 5.4 MiB

#### Scenario: Up from a folder

- **WHEN** `../data/baked/` is listed
- **THEN** the up link leads to the list of `../data/`; when the listed folder is the
  server's root, there is no up link

#### Scenario: Set beside its joined file

- **WHEN** the listed folder holds `tokyo.city.parquet`, the set folder `tokyo/` with its
  `set.json`, and the folder `other/` without one
- **THEN** the list shows the folder `other/`, then the map `tokyo` and after it the tile
  set `tokyo`, and no folder `tokyo/`

### Requirement: Back from a map to the list

While a map is shown, a button in the top-left corner and the Escape key SHALL open the
list of the folder the map's link points into: the `?file=` link cut after its last `/`,
in the form it was given, or `./` when it has no `/`. For a tile set it SHALL be the
folder that holds the set's folder. For a dropped file it SHALL be the default folder. The
list SHALL be opened without any of the map's view options.

#### Scenario: Back by the button

- **WHEN** Tokyo is shown from
  `?file=../data/baked/tokyo.city.parquet&terrain=1&markings=1` and the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

#### Scenario: Back from a map on another server

- **WHEN** a map is shown from `?file=https://maps.example.org/baked/boston.city.parquet`
  and the button is pressed
- **THEN** the list of `https://maps.example.org/baked/` is shown

#### Scenario: Back by the Escape key

- **WHEN** Tokyo is shown and the Escape key is pressed
- **THEN** the list of `../data/baked/` is shown

#### Scenario: Back from a dropped file

- **WHEN** a city file dropped onto the page is shown and the button is pressed
- **THEN** the list of the default folder is shown

#### Scenario: Back from a tile set

- **WHEN** Tokyo's set is shown from `?file=../data/baked/tokyo/set.json&markings=1` and
  the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

### Requirement: Loading a tile set

`?file=` naming a file called `set.json` SHALL open a point set, or with `&strip=<k>` one
strip of a grid. The viewer takes the tile names from the server's listing of the tile
folder, reads each tile it loads with its own reader, and shows any error naming the file.
A `set.json` dropped onto the page SHALL be refused with an error saying that a set is
opened by its link.

#### Scenario: Tokyo's set opened

- **WHEN** `?file=../data/baked/tokyo/set.json` is opened with Tokyo's 1 000 m set baked
- **THEN** its 100 tiles are read from `../data/baked/tokyo/tiles/`, drawn, and the page
  is marked ready

#### Scenario: Tile missing

- **WHEN** the server answers one tile of a set with 404
- **THEN** the page shows an error naming that tile and the status 404, and is marked
  failed

#### Scenario: Index without city tiles

- **WHEN** a `set.json` without a city part is opened
- **THEN** the page shows an error saying that the set has no city tiles and naming
  `citybake bake`, and is marked failed

#### Scenario: Dropped index

- **WHEN** a `set.json` is dropped onto the folder list
- **THEN** the page shows an error saying that a tile set is opened by its link, and is
  marked failed

### Requirement: Camera over a tile set

For a set the viewer SHALL convert the target of `?cam=` and of a named view through the
set's system, then by the scene translation. A point set SHALL take the named views of the
area its folder is named after; `?view=` on a strip SHALL give an error naming `cam`.
Without `?cam=` and an overview, the camera SHALL aim at the centre of the loaded tiles,
from 1.4 times their diagonal.

#### Scenario: Named view on a set

- **WHEN** `?view=palace-moats` is given for Tokyo's set and for Tokyo's joined file
- **THEN** both cameras stand at the same scene position and look at the same target

#### Scenario: View on a strip

- **WHEN** `?view=overview` is given for a grid strip
- **THEN** the page shows an error naming `cam`, and is marked failed

### Requirement: Credit of a tile set

Wherever the viewer shows or records the credit of a set, it SHALL build it from the
attribution lines of the loaded tiles: their first credit (Overture with its release)
once, then every other credit once, in an order that keeps the order of every loaded
tile's line, credits that no line orders in the order of their tiles by j, then i. It
SHALL be built again when other tiles are loaded.

#### Scenario: Two datasets

- **WHEN** one loaded tile credits OpenStreetMap and Google Open Buildings, and another
  OpenStreetMap, Microsoft ML Buildings and Google Open Buildings
- **THEN** the credit names Overture with its release, then OpenStreetMap, Microsoft ML
  Buildings and Google Open Buildings, each once, in that order

#### Scenario: Credit after moving

- **WHEN** the camera of a larger set moves to tiles whose lines credit another dataset
- **THEN** the credit names that dataset, and no dataset of the dropped tiles that the new
  tiles do not credit

### Requirement: Identity of a tile set

For a set the page's state SHALL hold the link of `set.json` and its SHA-256 as the loaded
file's, and the i and j of every loaded tile; wherever the loaded file's SHA-256 is shown,
the SHA-256 of `set.json` and the number of loaded tiles SHALL be shown.

#### Scenario: State of Tokyo's set

- **WHEN** Tokyo's set has been loaded
- **THEN** the page's state holds the link `../data/baked/tokyo/set.json`, the SHA-256 of
  that file and 100 tiles from (−5, −5) to (4, 4)

### Requirement: Tile sets in the folder list

A subfolder holding a point set's `set.json` with a city part SHALL be listed as a map
named after it, marked as a tile set, linking to `?file=` with that link. In a folder
holding the grid's `set.json`, each strip folder SHALL be listed so, linking with
`&strip=`. A subfolder whose `set.json` cannot be read SHALL be listed as a folder.

#### Scenario: Tokyo's set listed

- **WHEN** `../data/baked/` is listed with Tokyo's set baked
- **THEN** the row of the tile set `tokyo` links to `?file=../data/baked/tokyo/set.json`

#### Scenario: Strips listed

- **WHEN** `../data/baked/grid/` is listed and holds `set.json` and the strip folders
  `139/` and `140/`
- **THEN** the list shows the tile sets `139` and `140`

### Requirement: Terrain credit of a tile set

With a tile set, wherever the viewer shows or records the terrain's credit, it SHALL be
built from the attributions of the loaded terrain tiles, each credit once, in the order of
the tiles by j, then i.

#### Scenario: Two levels over the loaded tiles

- **WHEN** the loaded terrain tiles credit DEM1A and, some of them, DEM5A
- **THEN** the terrain credit holds DEM1A's and DEM5A's credits, each once

### Requirement: Loaded terrain in the page's state

With terrain the page's state SHALL name what was loaded: for a single file its path, for
a tile set its `set.json`, the number of terrain tiles loaded and the source keys they
list.

#### Scenario: State of a set with terrain

- **WHEN** Kamikōchi's set is shown with terrain
- **THEN** the page's state names the set's `set.json`, 100 terrain tiles and the GSI
  source keys of those tiles

### Requirement: Terrain link of a tile set

In the folder list, a tile set whose `set.json` has a terrain part SHALL carry a second
link that opens it with terrain; a set without one SHALL have no such link.

#### Scenario: Set with terrain listed

- **WHEN** the listed folder holds the set `kamikochi` with terrain tiles and the set
  `osaka` without
- **THEN** the row of `kamikochi` has a terrain link and the row of `osaka` has none

## REMOVED Requirements

### Requirement: Tiles checked against the index

**Reason**: There is no index to compare a tile with.

**Migration**: See 'Tiles checked by their headers'.
