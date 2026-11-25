# bake-terrain Specification

## Purpose

Turns the fetched elevation tiles of an area into its terrain file, with the source and
credit of every height, a notice and a report.

## Requirements

### Requirement: Terrain bake from the newest terrain fetch

`citybake bake-terrain <area>... | --all` SHALL read the newest folder under
`data/raw/<area>/terrain/`, check every tile against the manifest's SHA-256, and write
`data/baked/<area>.terrain.parquet`, `<area>.terrain.NOTICE.txt` and
`<area>.terrain.report.json`. It SHALL neither read nor change the city file.

#### Scenario: Tile changed after the fetch

- **WHEN** one stored tile's bytes differ from its SHA-256 in the manifest
- **THEN** the command exits with code 1, names the tile, and writes nothing

#### Scenario: No terrain fetched

- **WHEN** an area has no terrain folder
- **THEN** the command exits with code 1 and says which fetch command to run

### Requirement: Heights sampled from the finest level that covers the point

For each grid point the bake SHALL take the provider's levels in the order of the
settings and use the first level whose four tile pixels around the point all hold data,
interpolating them bilinearly at the point. Heights SHALL be rounded to the height unit,
halves away from zero.

#### Scenario: Gap in the finest level

- **WHEN** a point of Kamikōchi lies where DEM1A has no data and DEM5A has
- **THEN** its height comes from DEM5A and its source is DEM5A

#### Scenario: Pixels decoded by the provider's rule

- **WHEN** a GSI pixel holds (R, G, B) = (0, 1, 44)
- **THEN** its height is (2¹⁶ · 0 + 2⁸ · 1 + 44) · 0.01 m = 3.00 m, and (128, 0, 0)
  means no data

### Requirement: Sources of Mapterhorn's points

Mapterhorn's tiles do not say which source gave a pixel. For Mapterhorn each point's
source SHALL be the finest source (the smallest resolution) that the manifest lists for
the zoom-12 tile holding the point, and every source the manifest lists over the box SHALL
be credited, whether or not any point is given to it.

#### Scenario: Two sources over a tile

- **WHEN** the manifest lists a 1 m source and a 30 m source for every zoom-12 tile of a
  box
- **THEN** every point with data has the 1 m source, and the attribution credits both

### Requirement: Points without data

A point that no level covers SHALL get height 0 and source 0, and the report SHALL count
such points.

#### Scenario: Harbour water

- **WHEN** a point of Osaka lies on the sea where GSI has no data
- **THEN** its height is 0 and its source is 0

### Requirement: Source kind and credit from a table

Each source used SHALL be looked up in the tool's table of elevation sources, which
gives its credit worded as its producer asks, its licence, its kind (bare earth or
surface) and its vertical datum. The file's `attribution` SHALL be built from the credits
of the sources used, in the table's order. No credit SHALL be written by hand elsewhere.

#### Scenario: Bangkok's surface model marked

- **WHEN** Bangkok's terrain comes from Mapterhorn's Copernicus GLO-30 source
- **THEN** that source's kind in the file is `surface` and the attribution carries the
  Copernicus credit as the table words it

### Requirement: Unknown elevation source stops the terrain bake

When a used source is missing from the table, the terrain bake SHALL stop before writing
and name the source.

#### Scenario: New source in Mapterhorn

- **WHEN** the manifest names a Mapterhorn source that the table does not hold, and points
  of the box come from it
- **THEN** the command exits with code 1 and names that source

### Requirement: Terrain settings recorded

The grid settings of `terrain.toml` (point spacing, height unit, block edge, zstd level)
SHALL be checked before any tile is read and written into the file's header.

#### Scenario: Spacing that does not divide the block

- **WHEN** the block edge is 2 000 m and the spacing is 3 m
- **THEN** the command exits with code 1 and names both settings

### Requirement: Terrain report

`<area>.terrain.report.json` SHALL hold the points per source and without data, the
smallest and largest height, the tiles read per level and zoom, the file size and the
size of the stored heights, the step times and the settings.

#### Scenario: Counts add up

- **WHEN** a terrain report is read
- **THEN** its points per source plus the points without data equal the grid's points

### Requirement: Reproducible terrain file

The same fetched tiles and settings SHALL give the same bytes on every run and on every
system, Windows and Linux among them.

#### Scenario: Two bakes

- **WHEN** the terrain of Tokyo is baked twice from the same fetch
- **THEN** both files have the same SHA-256

#### Scenario: Terrain baked on Windows and on Linux

- **WHEN** the terrain of Tokyo is baked from the same fetch on Windows and on Linux
- **THEN** the two terrain files and the two terrain notices have the same SHA-256, and the
  two terrain reports are equal once their step times are left out

### Requirement: Grid points through the inverse projection

Each grid point's longitude and latitude SHALL be computed from its x and y by the inverse
of the file's transverse Mercator, and its pixel position in an elevation tile, and the
zoom-12 tile that gives a Mapterhorn point its source, by the project's own Web Mercator
functions (`bake-geometry`, "Our own functions on the way to a file").

#### Scenario: Point at the anchor

- **WHEN** the grid point at x = 0, y = 0 is sampled
- **THEN** it is sampled at the anchor's longitude and latitude

#### Scenario: Pixel position checked

- **WHEN** the pixel positions at zoom 17 of seeded random points of Tokyo's area are
  computed by our functions and by Python's `math`
- **THEN** they differ by less than 1e-6 pixel

### Requirement: Terrain fetch covers the grid

The terrain bake SHALL stop before writing, naming the area and the fetch command to run,
when a grid point needs a tile of a level that the fetch neither stored nor recorded as
absent.

#### Scenario: Area larger than its fetch

- **WHEN** an area's size is widened after its terrain was fetched, so that its east edge
  lies past the tiles the fetch asked for
- **THEN** `citybake bake-terrain` exits with code 1, names the area and says to run
  `citybake fetch-terrain` with `--force`, and writes nothing
