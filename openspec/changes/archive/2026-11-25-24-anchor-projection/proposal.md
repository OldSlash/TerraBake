# Proposal: 24 anchor projection

## Why

Every city file and terrain file is drawn on a plane fitted at its box's centre
(`citybake.projection.LocalProjection`): x = (λ − λ_west) · m_x, y = (φ − φ_south) · m_y,
with the WGS84 radii at the centre's latitude, counted from the box's south-west corner.
That plane has three faults, and a fourth lies in how the vertices reach it.

- **It stretches east to west away from the centre's latitude**, by about tan φ₀ · Δφ.
  Computed on 2026-11-25 with `geographiclib` as the reference, for 100 m along the north
  edge of each test box: 19.2 mm (Bangkok), 56.3 mm (Tokyo), 54.3 mm (Osaka), 57.5 mm
  (Kamikōchi), 71.4 mm (Boston), 54.3 mm (Kobe, a local area); on 1 000 seeded random
  pairs per box the worst error is 0.19 to 0.71 mm per metre. At the edges of an area
  100 km across it would be 1.9, 5.6 and 7.2 m per km (Bangkok, Tokyo, Boston; formula).
  A transverse Mercator with its central meridian through the area has no error along
  that meridian and x² / 2R² across it: the same computation gives 0.03 mm per 100 m at
  the edges of a 10 km area and 0.29 to 0.30 µm per metre on the random pairs.
- **It cannot give the same bytes on every system** (`AGENTS.md`: "The same bytes on every
  system"). Its constants, the span boundaries' ellipsoid lengths, the heights' lengths
  and the elevation tiles' pixel positions go through `math.sin`, `math.cos`, `**`,
  `np.sin`, `np.cos`, `np.tan`, `np.arcsinh`, `np.hypot` and `math.dist`. IEEE 754 fixes
  the bits of +, −, ×, ÷ and the square root only; the others come from the C library or
  NumPy's own loops and may differ in the last bit between Windows and Linux, and every
  vertex inherits a different m_x. Nothing has ever been baked on a second system.
- **Its layout binds what follows.** Coordinates and 2 km blocks counted from the box's
  south-west corner, and a header that describes the plane by `origin` and
  `m_per_degree`, give every area its own grid; no two areas, and no tiles of one area,
  share one. The owner said on 2026-11-25 that this layout was the proof of concept's
  choice, not the owner's (`AGENTS.md`), and decided the anchored system this change
  builds.
- Overture's edges are straight in longitude and latitude; projected, a long edge bends.
  Computed for Tokyo: 1.4 cm for a 1 km edge, 8.8 to 9.4 cm for 2.5 km, 1.4 to 1.5 m for
  10 km; today only the ends are projected and the edge is drawn straight between them.

The owner's decisions of 2026-11-25 for this change: a transverse Mercator of our own
(Krüger's series, EPSG method 9807) written with +, −, ×, ÷ and the square root only, its
sine, cosine, arctangent, inverse hyperbolic functions, logarithm and exponent our own
approximations, and the same for every other transcendental computation that reaches an
output; one system per area with its origin at an anchor point; `anchor` and `size_m` in
the area files, the anchor at the centre of each test area's box and the area as large as
the box, 10 × 10 km;
blocks counted from the anchor; edges over 1 km densified in degrees before projecting;
header fields for the system instead of `origin` and `m_per_degree`; files that hold
coordinates ready to draw, which no reader converts (`AGENTS.md`: "No reprojection on
load"); a viewer that converts only a camera given in degrees; a distortion test against
`geographiclib`; one area baked on Windows and on Linux with equal SHA-256 for its files.
Still one file per area: the tiles are the next changes of this line.

Problems this solves:

- Shapes and distances on the map off by up to 7 cm per 100 m at the edges of today's
  areas, and by metres per kilometre in a large area.
- Files whose bytes may depend on the C library and the CPU they were baked on, with no
  check.
- A coordinate grid and a block grid per area, which tiles and neighbouring areas cannot
  share.
- Long straight edges of the data drawn as chords.

## What Changes

- **Our own math** (`citybake`): sine, cosine, arctangent, arcsine, exponent, logarithm
  and the hyperbolic functions and their inverses, from +, −, ×, ÷ and the square root,
  with fixed argument reduction and a fixed order; one code path for NumPy arrays and
  single numbers. Tests pin their output bits and check that no module of the bake path
  calls the system's math library, NumPy's transcendental functions, `hypot`, `dist` or a
  power with a non-integer exponent.
- **The transverse Mercator** of EPSG method 9807 on WGS84, forward and inverse, built
  only on that math: central meridian and natural origin at the area's anchor, scale 1, no
  false easting or northing. x and y are metres east and north of the anchor.
- **Area files** gain `anchor = [lon, lat]` and `size_m = [width, height]`, the area being
  the rectangle of that size centred on the anchor. Without them the anchor is the box's
  centre and the size the box's width and height through it, in whole metres. The five
  test areas and Kobe get anchor = the box's centre and `size_m = [10000, 10000]`. The
  fetch still takes the box; an anchor outside the box is refused; the 50 km refusal stays
  until the tile bake replaces it.
- **The bake covers the area**, not the box: lines are cut at its edges, areas intersected
  with it, buildings kept by the centre of their bounding box inside it, points inside it.
  Edges longer than 1 km are divided in degrees into pieces of at most 1 km before
  projecting. Span boundaries are placed by ellipsoid lengths from our own math; the
  heights' lengths, the protection of grade changes and the snapping of boundaries use our
  own norm instead of `hypot` and `dist`.
- **BREAKING (format):** the city file's header holds `system` (projection, ellipsoid,
  origin, scale) and `extent_m` (the area in metres from the origin) instead of `origin`
  and `m_per_degree`; coordinates are counted from the origin and may be negative; blocks
  are squares counted from the origin, with `block_min` the column and row of the first
  block. `box` stays, as the box the data was fetched for. `format_version` stays 0
  (`AGENTS.md`); the spec, the golden files and both readers change.
- **BREAKING (terrain format):** the terrain file holds the same `system` and `extent_m`;
  its points lie at whole multiples of the spacing from the origin, from `first_point`,
  over the area's extent; its blocks are counted from the origin like the city file's.
  Each point is mapped to degrees by our inverse projection and to its pixel in the
  elevation tiles by our own Web Mercator. The terrain bake stops when a point needs a
  tile the fetch did not ask for.
- **The viewer** converts the camera of `?cam=` and of the named views with the same
  projection (a JavaScript copy), compares a terrain file with the city file by `system`
  and `extent_m`, draws the ground over the extent, and fails on a file without `system`.
  It converts no vertex.
- `citybake inspect` and `tools/find_views.py` measure in the area's projection; the
  named views are written again.
- Reports: the area's anchor, size and how far the area reaches past the fetched box; sums
  of areas in a fixed order.
- **Checks:** a test of distances against `geographiclib`; one area (Tokyo, city file and
  terrain file) baked on Windows and on Linux with equal SHA-256 for every file but the
  reports, which must be equal without their run times, memory peaks and geodesic check.
  Linux is not on this machine (WSL is not installed, checked on 2026-11-25); setting it
  up is a large install that the owner confirms first.
- The old files move to `data/baked-before/24-anchor-projection/`; every area and its
  terrain are baked again; the pictures are taken again and judged by eye.
- `docs/ARCHITECTURE.md` and `AGENTS.md`.

Out of scope:

- tiles of either kind, the 1° strips, the edge rules, cut keys and joining;
- the fetch of the area plus a margin, raw rows ordered by place, area polygons, and the
  warning that replaces the 50 km refusal;
- the warning for point areas wider than 128 km;
- terrain tiles, tile sets in the viewer;
- a change of the block edge, the coordinate unit or any other setting;
- vertical datums; a reader other than the two in this repository;
- `geographiclib` as the reference of the tests, of the report's check of span boundaries
  and of the inspection's range check, which stays.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bake-geometry`: the transverse Mercator around the anchor instead of the local plane;
  our own functions for every transcendental step; clipping to the area; long edges
  densified.
- `bake-pipeline`: densifying in the order of steps; the same bytes on every system.
- `bake-report`: the area figures.
- `bake-terrain`: points through the inverse projection; a fetch that must cover the grid;
  the same terrain bytes on every system.
- `city-file-format`: the system, the extent, coordinates and blocks from the origin.
- `data-inspection`: lengths measured in the area's projection.
- `overture-fetch`: anchor and size in the area files.
- `terrain-file-format`: the same system as the city file; the grid and its blocks from
  the origin.
- `viewer`: the camera through the file's system; terrain matched by system and extent;
  the ground over the extent; files without a system refused.

## Impact

- Code: `src/citybake/projection.py` and a new module of our own math in `citybake`;
  `src/citybake/geometry.py`, `blocks.py`, `pipeline.py`, `spans.py`, `heights.py`,
  `terrain.py` and every module in `src/citybake/layers/`; `src/citymap/schema.py`,
  `writer.py`, `reader.py`, `dump.py`, `terrain.py`; `src/citybake_cli/areas.py`,
  `bake.py`, `terrain_bake.py`, `terrain_fetch.py`, `inspect_data.py`;
  `experiments/format-bench/inputs.py` and `bench.py`; `tools/find_views.py`,
  `viewer/views.json`; `viewer/params.js`, `viewer/main.js`, `viewer/drape.js`,
  `viewer/terrain.js`, `viewer/reader.js` and a new `viewer/projection.js`;
  `areas/*.toml`.
- Tests: every test that builds a `LocalProjection` or a header with `origin`,
  `m_per_degree` or `box` (44 lines in `tests/`, counted with `grep` on 2026-11-25), the
  golden city and terrain files and their hand-written dumps.
- Size: blocks counted from the anchor give a 10 km area 6 × 6 blocks of 2 km instead of
  5 × 5. Measured on 2026-11-25 on the owner's machine on the files baked 2026-11-24,
  re-encoded with `citymap.city_bytes` at `935f1da` with their coordinates moved to the
  box's centre and their blocks counted from it (an emulation): +1.8 % (Osaka)
  to +10.1 % (Kamikōchi), Tokyo +3.0 %; moving the coordinates alone changed the size by
  −0.07 to +0.16 %. The block edge is a setting the owner may change later (see design).
- Time: our own functions cost more than one multiplication per vertex; the bake and the
  terrain bake are measured against the files of change 23.
- Pictures: every view moves slightly (by up to a few metres at the areas' edges, where the
  old plane was off), and template trees stand on a grid counted from the anchor; every
  view is looked at and explained against the accepted images.
- Docs: `docs/ARCHITECTURE.md` (components, geometry, bake, terrain, data and formats,
  inspection, testing, decisions), `AGENTS.md` (area files, the Linux check, facts).
- Order: applied after `23-trees-from-data` is merged into `tile-map`. This change was
  written before 23 was applied. The two modify none of the same requirements: 23 changes
  the tree requirements of `city-file-format`, `bake-green-areas`, `bake-report` and
  `viewer`, this change the place, system, block, terrain and camera requirements of
  those specs and others. Both touch the same files, though: 23 rewrites the golden files
  `green` and `land_use`, this change every golden file, and both bake every area again;
  23's grid of template trees is counted from the file's origin, which this change moves
  to the anchor. So this change's deltas and golden dumps are reconciled with 23's when
  this change is applied (task 1.2). Change 20 (`20-no-credit-on-screen`), planned and not
  applied, is independent; if it is applied first, the comparisons of this change's
  pictures follow its rules.
