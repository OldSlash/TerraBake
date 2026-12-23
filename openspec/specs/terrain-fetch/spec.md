# terrain-fetch Specification

## Purpose

Fetches the ground elevation of an area from one provider chosen by the area's location,
and keeps the fetched tiles with a manifest so that the terrain bake is reproducible.

## Requirements

### Requirement: One provider per area, chosen by its box

The terrain fetch SHALL take the providers of `terrain.toml` in their order and use the
first one whose coverage boxes contain the whole box of the area's fetched region
("Fetched region from the area's tiles"). GSI's coverage is Japan's extent; Mapterhorn's
is the whole world. The chosen provider SHALL be named in the manifest and printed.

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

For GSI the fetch SHALL request, over the area's fetched region, the tiles of every level
the settings list (by default DEM1A at zoom 17, DEM5A, DEM5B and DEM5C at zoom 15, DEM10B
at zoom 14). A tile the server answers with 404 SHALL be recorded as absent, not as an
error.

#### Scenario: Level absent over the box

- **WHEN** Osaka is fetched and the server has no DEM1A tile over its fetched region
- **THEN** the fetch finishes, the manifest lists the DEM1A tiles as absent, and the
  other levels' tiles are stored

### Requirement: Mapterhorn tiles with a coarser tile where one is missing

For Mapterhorn the fetch, by either baker, SHALL request the tiles over the area's fetched
region at the zoom the settings give, or else at the zoom it chooses ("Mapterhorn zoom
chosen from the spacing"). Where the server answers 404, it SHALL request the tile of the
next coarser zoom that contains it and those that contain the stored tiles touching it,
down to `min_zoom` (12 by default), and record which zoom each stored tile has.

#### Scenario: Only a coarse source over the area

- **WHEN** Bangkok is fetched and the server has no tile finer than zoom 12 there
- **THEN** the stored tiles are of zoom 12 and the manifest says so for each, beside the
  zoom the fetch asked for

#### Scenario: Stored tile beside an absent one

- **WHEN** at the asked zoom a tile is stored and the tile east of it is absent, the two
  lying under different tiles of the next coarser zoom
- **THEN** the fetch stores both coarser tiles, the manifest lists them with their zoom,
  and the two bakers' fetches hold the same tiles

#### Scenario: Stored tile away from any absent one

- **WHEN** every tile touching a stored tile is stored as well
- **THEN** the fetch asks no coarser tile for it

### Requirement: Mapterhorn's sources over the box recorded

For Mapterhorn the fetch SHALL read Mapterhorn's coverage index once per run and record
in the manifest, for each tile of zoom 12 over the area's fetched region, the keys of the
sources it lists, and once per source the name, producer, licence and resolution the index
gives.

#### Scenario: Sources over Boston

- **WHEN** Boston is fetched
- **THEN** the manifest lists the sources the coverage index names over the fetched
  region, each with its name, producer, licence and resolution, and per zoom-12 tile the
  keys of its sources

### Requirement: Terrain output and manifest

The fetch SHALL write the tiles as received into `data/raw/<area>/terrain/<date>/`, the
date being the day of the fetch in UTC, with a `manifest.json` holding the area, its box,
the tiles of the area it covers (mode, system, tile edge, and each tile's strip, i and j),
the provider and its version where it states one, the time of the fetch, the tool version,
the settings used, and per tile its level, zoom, x, y, size, SHA-256, and the server's
`ETag` and `Last-Modified` where given.

#### Scenario: Manifest matches the files

- **WHEN** a terrain fetch has finished
- **THEN** every stored tile is in the manifest with its SHA-256, and every SHA-256
  matches its file

#### Scenario: Tiles named in the manifest

- **WHEN** the terrain of Kamikōchi is fetched for tiles of 1 000 m in point mode
- **THEN** the manifest names point mode, the area's system, the edge 1 000 m and the 100
  tiles from (−5, −5) to (4, 4)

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
- **THEN** its User-Agent is `terrabake/<version>` and it carries no cookie or
  authorization header

### Requirement: Fetched region from the area's tiles

The terrain fetch SHALL cover the tiles the terrain bake bakes for the area: per tile, the
box in degrees of its border points at the grid spacing, mapped with the inverse of the
tile's system, widened by the sampling margin of max(50 m, 3 · `cell_m`). The fetched
region SHALL be the union of these boxes.

#### Scenario: Area smaller than its tiles

- **WHEN** an area of 2.5 × 2.5 km centred on its anchor is fetched for tiles of 1 000 m
- **THEN** the fetched region covers the 16 tiles from (−2, −2) to (1, 1), 4 × 4 km, and
  the terrain bake of those tiles passes its check that the fetch covers its grid

#### Scenario: Test area

- **WHEN** a 10 × 10 km test area centred on its anchor is fetched for tiles of 1 000 m
- **THEN** its fetched region reaches past the area by the sampling margin and less than
  1 m more, since its 100 tiles cover the area exactly and their edges turn by less than
  0.1° against the meridians there

### Requirement: Existing fetch that does not cover the tiles

`terrabake fetch-terrain` SHALL not skip an area whose terrain fetch of the same day does
not cover the area's fetched region, or, for Mapterhorn, asked for a coarser zoom than the
current settings give; it SHALL fetch the area again as with `--force`.

#### Scenario: Area grown after a fetch

- **WHEN** an area was fetched today for tiles of 1 000 m, its area grows so that it needs
  a row of tiles more, and `terrabake fetch-terrain` runs again without `--force`
- **THEN** the area is fetched again and its manifest names the new tiles

#### Scenario: Spacing made finer after a fetch

- **WHEN** Boston was fetched today with the shipped settings and `cell_m` 5 m (zoom 15),
  `cell_m` is set to 1 m, and `terrabake fetch-terrain boston` runs again without `--force`
- **THEN** Boston is fetched again and its manifest names zoom 16

### Requirement: Mapterhorn's zoom in the settings

The Mapterhorn provider of `terrain.toml` SHALL give `min_zoom` (12 as shipped) and
`zoom`, `max_zoom` or both, each a whole number from `min_zoom` to 22. `zoom` is the zoom to
fetch at, set by hand; `max_zoom` is the finest zoom the provider serves (16 as shipped),
the cap of the zoom the fetch chooses. The shipped file SHALL leave `zoom` out.

#### Scenario: Shipped settings

- **WHEN** the shipped `terrain.toml` is read
- **THEN** the Mapterhorn provider has `min_zoom` 12, `max_zoom` 16 and no `zoom`

#### Scenario: Settings written before `max_zoom`

- **WHEN** a `terrain.toml` or a preset gives the Mapterhorn provider `zoom = 15` and
  `min_zoom = 12` without `max_zoom`
- **THEN** the settings are accepted and the fetch asks for zoom 15, as before this change

#### Scenario: Neither key

- **WHEN** the Mapterhorn provider gives neither `zoom` nor `max_zoom`
- **THEN** the command exits with code 1, names both keys, and makes no network request

### Requirement: Mapterhorn zoom chosen from the spacing

Without `zoom`, the fetch SHALL take the coarsest zoom from `min_zoom` to `max_zoom` whose
pixel is at most half of the larger of `cell_m` and the finest resolution the coverage
index lists over the region, or `max_zoom` if none is. A pixel of zoom z at latitude φ is
2π · 6 378 137 m · cos φ / (512 · 2^z), φ being the region's latitude nearest the equator
(0 when the region crosses it), computed by the project's own functions.

#### Scenario: Shipped spacing in Boston

- **WHEN** Boston (finest source 1 m, φ = 42.3°) is fetched with the shipped settings
- **THEN** the zoom asked for is 15 (pixel 1.77 m, at most 2.5 m; zoom 14 gives 3.54 m)

#### Scenario: One metre in Boston

- **WHEN** Boston is fetched with `cell_m` 1 m and no `zoom`
- **THEN** the zoom asked for is 16, since no zoom up to `max_zoom` gives a pixel of 0.5 m
  or less there

#### Scenario: Coarse source in Bangkok

- **WHEN** Bangkok (finest source Copernicus GLO-30, 30 m, φ = 13.7°) is fetched with the
  shipped settings
- **THEN** the zoom asked for is 13 (pixel 9.3 m, at most 15 m; zoom 12 gives 18.6 m), and
  the stored tiles are those of zoom 12 where zoom 13 answers 404

#### Scenario: Same choice on every system

- **WHEN** the zoom of an area is chosen on two systems from the same coverage index and
  settings
- **THEN** both choose the same zoom

### Requirement: Zoom of a fetch recorded

The manifest of a Mapterhorn fetch SHALL hold the zoom asked for, whether it was set by
hand or chosen, and, where `max_zoom` is given, the zoom the rule of "Mapterhorn zoom chosen
from the spacing" gives; a fetch SHALL print the same in one line per area.

#### Scenario: Zoom set by hand

- **WHEN** Boston is fetched with `cell_m` 1 m, `zoom = 15` and `max_zoom = 16`
- **THEN** the fetch asks for zoom 15, and the manifest and the printed line say that zoom
  15 was set by hand and that the rule gives 16

#### Scenario: Zoom chosen

- **WHEN** Boston is fetched with the shipped settings
- **THEN** the manifest says that zoom 15 was chosen and that the rule gives 15

### Requirement: Recommended spacing

The fetch SHALL print and write into the manifest the area's recommended spacing and the
source it comes from: the finest, over the sources found, of the larger of a source's
resolution and the pixel of the provider's finest tiles for it, rounded up to the smallest
spacing that divides the tile edge and is a whole multiple of 0.5 m.

#### Scenario: Sources counted

- **WHEN** the recommendation is worked out
- **THEN** for Mapterhorn the sources are those the coverage index lists over the region,
  with the pixel of `max_zoom`, or of `zoom` where `max_zoom` is not given (512 px tiles);
  for GSI they are the levels of which at least one tile was stored, with the pixel of the
  level's zoom (256 px tiles)

#### Scenario: Boston in 1 km tiles

- **WHEN** Boston is fetched for tiles of 1 000 m
- **THEN** the recommended spacing is 1 m, from `us1lb` (1 m; pixel of zoom 16 there
  0.88 m)

#### Scenario: Lisbon finer than the provider's tiles

- **WHEN** an area in central Lisbon is fetched for tiles of 1 000 m, where the finest
  source `pt` has 0.5 m and a pixel of zoom 16 is 0.93 m
- **THEN** the recommended spacing is 1 m, from `pt`

#### Scenario: Bangkok rounded to the tile edge

- **WHEN** Bangkok is fetched for tiles of 1 000 m and its only source is GLO-30 (30 m)
- **THEN** the recommended spacing is 40 m, the smallest whole multiple of 0.5 m at or
  above 30 m that divides 1 000 m

#### Scenario: GSI level absent

- **WHEN** Osaka is fetched and no DEM1A tile is stored, but DEM5A tiles are
- **THEN** the recommended spacing is 5 m, from `gsi-dem5a`
