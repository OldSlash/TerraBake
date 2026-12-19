# Spec Delta

## MODIFIED Requirements

### Requirement: Loading a tile set

`?file=` naming a file called `set.json` SHALL open a point set, or with `&strip=<k>` one
strip of a grid. The viewer SHALL take the tile names from the server's listing of the tile
folder and from nothing else, SHALL read each tile it loads with its own reader and SHALL
show any error naming the file. A `set.json` dropped onto the page SHALL be refused with an
error saying that a set is opened by its link.

#### Scenario: Tokyo's set opened

- **WHEN** `?file=../data/baked/tokyo/set.json` is opened with Tokyo's 1 000 m set baked
- **THEN** its 100 tiles are read from `../data/baked/tokyo/tiles/`, drawn, and the page
  is marked ready

#### Scenario: Legacy folder

- **WHEN** a tile folder holds a `tile-index.json` naming three of its ten tiles, left by
  an earlier native bake
- **THEN** the viewer does not ask for that file and opens the ten tiles of the listing

#### Scenario: Tile missing

- **WHEN** the server answers a selected tile with 404
- **THEN** the page shows an error naming that tile and the status 404 and is marked failed

#### Scenario: Index without city tiles

- **WHEN** a set.json without a city part is opened
- **THEN** the page fails with an error naming the set and the city bake command

#### Scenario: Dropped index

- **WHEN** a set.json is dropped onto the folder list
- **THEN** the page shows an error saying that a tile set is opened by its link and is marked failed
