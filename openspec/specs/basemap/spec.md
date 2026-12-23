# basemap Specification

## Purpose

A coarse map of the whole world, kept on this machine, on which a point for a new area can
be found and clicked without any map service on the network.

## Requirements

### Requirement: Base map settings

`basemap.toml` SHALL name the source, its version, the address template of its files, and
per scale the files to fetch. As shipped it names Natural Earth version 5.1.2, its GeoJSON
files at the scales 1:50 million and 1:10 million: land, lakes, rivers with lake centre
lines, country borders on land, and populated places. Every key SHALL be required and
checked before any network access.

#### Scenario: Unknown scale

- **WHEN** `basemap.toml` lists the scale `5m`
- **THEN** `terrabake fetch-basemap` stops before any request, naming the key

### Requirement: Base map fetch

`terrabake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings fetch.toml]`
SHALL fetch every file `basemap.toml` names into `data/basemap/<source>-<version>/`, with
User-Agent `terrabake/<version>` and nothing else that identifies anyone, retried as
`fetch.toml` says, and SHALL write it into a partial folder renamed when every file and the
manifest are written.

#### Scenario: First fetch

- **WHEN** `terrabake fetch-basemap` runs with the shipped settings and no base map exists
- **THEN** `data/basemap/natural-earth-5.1.2/` holds the ten files and `manifest.json`

#### Scenario: Network error on the last file

- **WHEN** the last file fails after its retries
- **THEN** the command exits with code 1 and leaves no folder of that version, partial or
  whole

### Requirement: An existing base map is kept

A base map folder SHALL be kept and nothing fetched when its manifest lists every file the
settings name with a SHA-256 its file still has, unless `--force` is given.

#### Scenario: Second run

- **WHEN** `terrabake fetch-basemap` runs again
- **THEN** it prints that the base map is complete and sends no request

### Requirement: Base map manifest

The manifest SHALL record the source, version, address template, the time of the fetch,
the tool, and per file its scale, name, address, bytes, SHA-256, `ETag` and
`Last-Modified`.

#### Scenario: Manifest of a fetch

- **WHEN** a fetch has ended
- **THEN** every file of the folder is listed in its manifest with its bytes and SHA-256,
  and the bytes equal the file's size

### Requirement: Files checked

Every file fetched SHALL be checked before the folder is renamed: a GeoJSON feature
collection whose coordinates are longitude and latitude in range, with the geometry types
its kind holds (polygons for land and lakes, lines for rivers and borders, points with a
`name` for places).

#### Scenario: Wrong file

- **WHEN** a server answers a page of HTML for one of the files
- **THEN** the fetch stops naming the file, and no folder of that version is left

### Requirement: Base map through the server

`terrabake serve` SHALL tell the page where the newest complete base map lies and which file
holds each kind at each scale, or that there is none, and SHALL run the fetch of the base
map as a run of the single step `fetch-basemap` with no area, recorded as other runs.

#### Scenario: No base map yet

- **WHEN** the page asks for the base map before any fetch
- **THEN** the answer says there is none, and a run of `fetch-basemap` started through the
  API writes it

### Requirement: Never committed

The base map SHALL live under `data/`, which git ignores; no file of it SHALL be committed
or shipped with the viewer.

#### Scenario: After a fetch

- **WHEN** the base map has been fetched
- **THEN** `git status` lists nothing new
