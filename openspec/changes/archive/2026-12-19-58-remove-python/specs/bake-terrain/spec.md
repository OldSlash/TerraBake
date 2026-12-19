# Spec Delta

## MODIFIED Requirements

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
  computed by our functions and by the Rust standard library's floating-point functions
- **THEN** they differ by less than 1e-6 pixel

### Requirement: Terrain fetch covers the grid

The terrain bake SHALL stop before writing, naming the area and the fetch command to run,
when a grid point needs a tile that the fetch neither stored nor recorded as absent at a
level the fetch asks over its whole region: every GSI level, and Mapterhorn's finest zoom.
At a coarser Mapterhorn zoom, which the fetch asks only under an absent tile, a tile the
fetch did not ask for SHALL count as holding no data, and the next level SHALL answer the
point.

#### Scenario: Area larger than its fetch

- **WHEN** an area's size is widened after its terrain was fetched, so that its east edge
  lies past the tiles the fetch asked for
- **THEN** `citybake bake-terrain` exits with code 1, names the area and says to run
  `citybake fetch-terrain` with `--force`, and writes nothing

#### Scenario: Edge of the finest zoom

- **WHEN** a Mapterhorn fetch holds a tile of its finest zoom beside an absent one that
  lies under another tile of the next coarser zoom, with the coarser tiles under both, and
  a grid point of the stored tile lies within half a pixel of the absent one
- **THEN** the bake does not stop, and the point takes its height from the coarser zoom

#### Scenario: Fetch without the coarser tile beside the edge

- **WHEN** the same fetch holds the coarser tile under the absent tile only, as fetches
  made before stored it
- **THEN** the bake does not stop, and the point is written as a point without data
