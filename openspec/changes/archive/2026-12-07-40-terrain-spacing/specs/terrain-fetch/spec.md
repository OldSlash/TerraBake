# Spec Delta

## MODIFIED Requirements

### Requirement: Mapterhorn tiles with a coarser tile where one is missing

For Mapterhorn the fetch SHALL request the tiles over the area's fetched region at the
zoom the settings give, or else at the zoom it chooses ("Mapterhorn zoom chosen from the
spacing"). Where the server answers 404, it SHALL request the tile of the next coarser zoom
that contains it, down to `min_zoom` (12 by default), and record which zoom each stored
tile has.

#### Scenario: Only a coarse source over the area

- **WHEN** Bangkok is fetched and the server has no tile finer than zoom 12 there
- **THEN** the stored tiles are of zoom 12 and the manifest says so for each, beside the
  zoom the fetch asked for

### Requirement: Existing fetch that does not cover the tiles

`citybake fetch-terrain` SHALL not skip an area whose terrain fetch of the same day does
not cover the area's fetched region, or, for Mapterhorn, asked for a coarser zoom than the
current settings give; it SHALL fetch the area again as with `--force`.

#### Scenario: Area grown after a fetch

- **WHEN** an area was fetched today for tiles of 1 000 m, its area grows so that it needs
  a row of tiles more, and `citybake fetch-terrain` runs again without `--force`
- **THEN** the area is fetched again and its manifest names the new tiles

#### Scenario: Spacing made finer after a fetch

- **WHEN** Boston was fetched today with the shipped settings and `cell_m` 5 m (zoom 15),
  `cell_m` is set to 1 m, and `citybake fetch-terrain boston` runs again without `--force`
- **THEN** Boston is fetched again and its manifest names zoom 16

## ADDED Requirements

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
