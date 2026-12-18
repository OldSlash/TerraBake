# Viewer changes

## ADDED Requirements

### Requirement: Ordered and checked startup

The viewer SHALL read the required columns of a city row group together and retain metadata, checksum, type and geometry checks. The merged layers SHALL retain coordinates, ordering, attributes and seams when translating during the first copy and comparing leading coordinates first.

#### Scenario: Partial or damaged group

- **WHEN** a city group fails its column or integrity checks
- **THEN** the read rejects without returning a partial city or leaving an unhandled sibling rejection

#### Scenario: Equal first vertex

- **WHEN** two translated features start at the same point
- **THEN** the remaining coordinates, parts, kinds and columns still determine their order

### Requirement: On-demand tunnel overlay

The viewer SHALL defer constructing hidden tunnel ribbons and their terrain cuts until the overlay is first enabled on a map. It SHALL use the current road and rail filters, reuse the geometry for later toggles and honour the URL on initial and replacement maps.

#### Scenario: First reveal

- **WHEN** a user hides a road class and then enables tunnels
- **THEN** only enabled classes are visible and restoring the class restores its tunnel ribbons

#### Scenario: Requested at load

- **WHEN** tunnels are enabled by the link or the loaded tile window changes with tunnels enabled
- **THEN** the first displayed frame of the new map includes the enabled tunnels

## MODIFIED Requirements

### Requirement: Loading a tile set

`?file=` naming a file called `set.json` SHALL open a point set, or with `&strip=<k>` one strip of a grid. The viewer SHALL prefer a valid tile-index.json in the selected city folder, falling back to its listing when the index is absent or invalid. It SHALL derive names from unique integer coordinates, read each chosen tile with its own reader and show errors naming the file. A dropped set.json SHALL be refused with an error saying that a set is opened by its link.

#### Scenario: Tokyo's set opened

- **WHEN** Tokyo's point set is opened with a valid index
- **THEN** the viewer opens the same selected tiles without a directory request

#### Scenario: Legacy folder

- **WHEN** the index is missing, malformed or contains duplicate coordinates
- **THEN** the folder listing supplies the tile names

#### Scenario: Tile missing

- **WHEN** the server answers a selected tile with 404
- **THEN** the page shows an error naming that tile and the status 404 and is marked failed

#### Scenario: Index without city tiles

- **WHEN** a set.json without a city part is opened
- **THEN** the page fails with an error naming the set and the city bake command

#### Scenario: Dropped index

- **WHEN** a set.json is dropped onto the folder list
- **THEN** the page shows an error saying that a tile set is opened by its link and is marked failed
