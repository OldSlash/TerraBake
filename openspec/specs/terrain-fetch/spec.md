# terrain-fetch Specification

## Purpose

Fetches the ground elevation of an area from one provider chosen by the area's location,
and keeps the fetched tiles with a manifest so that the terrain bake is reproducible.

## Requirements

### Requirement: One provider per area, chosen by its box

The terrain fetch SHALL take the providers of `terrain.toml` in their order and use the
first one whose coverage boxes contain the area's whole box. GSI's coverage is Japan's
extent; Mapterhorn's is the whole world. The chosen provider SHALL be named in the
manifest and printed.

#### Scenario: Area in Japan

- **WHEN** the terrain of Tokyo is fetched with the default settings
- **THEN** the provider is GSI

#### Scenario: Area outside Japan

- **WHEN** the terrain of Boston or Bangkok is fetched with the default settings
- **THEN** the provider is Mapterhorn

#### Scenario: No provider covers the box

- **WHEN** a settings file lists only GSI and the area lies outside its boxes
- **THEN** the command exits with code 1, names the area, and makes no network request

### Requirement: GSI levels fetched in their order

For GSI the fetch SHALL request, over the area's box, the tiles of every level the
settings list (by default DEM1A at zoom 17, DEM5A, DEM5B and DEM5C at zoom 15, DEM10B at
zoom 14). A tile the server answers with 404 SHALL be recorded as absent, not as an
error.

#### Scenario: Level absent over the box

- **WHEN** Osaka is fetched and the server has no DEM1A tile over its box
- **THEN** the fetch finishes, the manifest lists the DEM1A tiles as absent, and the
  other levels' tiles are stored

### Requirement: Mapterhorn tiles with a coarser tile where one is missing

For Mapterhorn the fetch SHALL request the tiles over the area's box at the zoom the
settings give (15 by default). Where the server answers 404, it SHALL request the tile
of the next coarser zoom that contains it, down to zoom 12, and record which zoom each
stored tile has.

#### Scenario: Only a coarse source over the area

- **WHEN** Bangkok is fetched and the server has no tile finer than zoom 12 there
- **THEN** the stored tiles are of zoom 12 and the manifest says so for each

### Requirement: Mapterhorn's sources over the box recorded

For Mapterhorn the fetch SHALL read Mapterhorn's coverage index once per run and record
in the manifest, for each tile of zoom 12 over the area's box, the keys of the sources it
lists, and once per source the name, producer, licence and resolution the index gives.

#### Scenario: Sources over Boston

- **WHEN** Boston is fetched
- **THEN** the manifest lists the sources the coverage index names over the box, each
  with its name, producer, licence and resolution, and per zoom-12 tile the keys of its
  sources

### Requirement: Terrain output and manifest

The fetch SHALL write the tiles as received into `data/raw/<area>/terrain/<date>/`, the
date being the day of the fetch in UTC, with a `manifest.json` holding the area, its box,
the provider and its version where it states one, the time of the fetch, the tool
version, the settings used, and per tile its level, zoom, x, y, size, SHA-256, and the
server's `ETag` and `Last-Modified` where given.

#### Scenario: Manifest matches the files

- **WHEN** a terrain fetch has finished
- **THEN** every stored tile is in the manifest with its SHA-256, and every SHA-256
  matches its file

### Requirement: No partial terrain result

The terrain fetch SHALL write into a hidden partial folder and rename it only when every
tile and the manifest are written. On any error the partial folder SHALL be removed. An
existing folder of the same date SHALL be kept unless `--force` is given.

#### Scenario: Failure halfway

- **WHEN** the fetch fails after half of the tiles
- **THEN** no `data/raw/<area>/terrain/<date>/` folder exists for that run, and the
  command exits with code 1

### Requirement: Terrain requests retried

A tile or index request that fails with a timeout, a reset connection, an HTTP 429 or an
HTTP 5xx SHALL be repeated after the pauses of `[retries]` in `fetch.toml`, and the fetch
SHALL stop with the error only after the last repetition fails. Every repetition SHALL be
listed in the manifest.

#### Scenario: Server busy once

- **WHEN** one tile request is answered with HTTP 503 once and then with the tile
- **THEN** the fetch finishes, the tile is stored, and the manifest lists one retry for it

### Requirement: Terrain settings checked

`terrain.toml` SHALL be read before any network access. A wrong value or an unknown key
SHALL stop the command with a message naming the key.

#### Scenario: Unknown key

- **WHEN** `terrain.toml` holds a key the tool does not know
- **THEN** the command exits with code 1, names the key, and makes no network request

### Requirement: No personal data in requests

Terrain requests SHALL carry no credentials and SHALL identify the client only by the
tool's name and version.

#### Scenario: Request headers

- **WHEN** a tile request is sent
- **THEN** its User-Agent is `citybake/<version>` and it carries no cookie or
  authorization header
