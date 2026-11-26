## MODIFIED Requirements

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

## ADDED Requirements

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
