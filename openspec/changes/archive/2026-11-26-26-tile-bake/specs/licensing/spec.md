## MODIFIED Requirements

### Requirement: Licence fields built from the data

The bake SHALL set every city file's licence to `ODbL-1.0` and build its attribution line
from the datasets named in the `sources` of the features that file holds: a tile from its
own features, a joined file from the joined features. The wording and licence of each
dataset SHALL come from one table in the tool that mirrors Overture's attribution page. No
credit line SHALL be written by hand.

#### Scenario: Two datasets

- **WHEN** the kept buildings of an area come from OpenStreetMap and from a second
  dataset in the table
- **THEN** the attribution line credits both, worded as the table says

#### Scenario: Credit of one tile

- **WHEN** one tile of a set holds only buildings from OpenStreetMap and its neighbour
  also buildings from a second dataset
- **THEN** the first tile's attribution credits OpenStreetMap alone and the second's both

### Requirement: Notice file next to each city file

The bake SHALL write a notice with the ODbL notice and its link, each source with its
licence and feature count, the release, the fetched box, the area, and how the files were
made (tool name and version, settings, where the tool's source is): `NOTICE.txt` per set
or strip folder over all its tiles, saying that each tile's credit is in its header and the
index, and `<area>.NOTICE.txt` beside a joined file.

#### Scenario: Notice complete

- **WHEN** a notice file is read
- **THEN** it holds every item listed above, and its feature counts per source add up to
  the features in the files it covers

#### Scenario: Notice of a strip

- **WHEN** a second area is baked into a grid strip folder
- **THEN** the strip's `NOTICE.txt` is rebuilt from every tile in the folder and names both
  areas

## ADDED Requirements

### Requirement: Tile sets in the data licence statement

`DATA-LICENSE.md` SHALL state that every tile is a database under ODbL 1.0 carrying its
own credit line in its header, that a set is handed on with its `NOTICE.txt` and
`index.json`, and that a tile handed on alone goes with the notice of its set.

#### Scenario: Statement covers tiles

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it describes tiles and tile sets as above and names where their credits are
  found
