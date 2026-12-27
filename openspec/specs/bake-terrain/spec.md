# bake-terrain Specification

## Purpose

Turns the fetched elevation tiles of an area into its terrain file, with the source and
credit of every height, a notice and a report.

## Requirements

### Requirement: Terrain bake from the newest terrain fetch

`terrabake bake-terrain <area>... | --all` SHALL read the newest folder under
`data/raw/<area>/terrain/`, check every stored tile against the manifest's SHA-256, and
write the area's terrain as "Terrain output of a set" and "Joined terrain file from the
tiles" say. It SHALL read the anchors of the area's city files and SHALL not change a city
file or the city part of a set's `set.json`.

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
the zoom-12 tile holding the point, and a terrain file SHALL credit every source the
manifest lists for the zoom-12 tiles that hold any of its points, whether or not any point
is given to it.

#### Scenario: Two sources over a tile

- **WHEN** the manifest lists a 1 m source and a 30 m source for every zoom-12 tile of a
  box
- **THEN** every point with data has the 1 m source, and the attribution credits both

#### Scenario: Tile inside one zoom-12 tile

- **WHEN** every point of a terrain tile lies in one zoom-12 tile whose list names one
  source, and a neighbouring zoom-12 tile of the area lists a second
- **THEN** the terrain tile credits only the first source

### Requirement: Points without data

A point that no level covers SHALL get height 0 and source 0, and the report SHALL count
such points.

#### Scenario: Harbour water

- **WHEN** a point of Osaka lies on the sea where GSI has no data
- **THEN** its height is 0 and its source is 0

### Requirement: Source kind and credit from a table

Each source used SHALL be looked up in the tool's table of elevation sources, which
gives its credit worded as its producer asks or, where the producer states no wording, as
its licence asks, its licence, its kind (bare earth or surface) and its vertical datum. The
file's `attribution` SHALL be built from the credits of the sources used, in the table's
order, a source the table lacks after them. No credit SHALL be written by hand elsewhere.

#### Scenario: Bangkok's surface model marked

- **WHEN** Bangkok's terrain comes from Mapterhorn's Copernicus GLO-30 source
- **THEN** that source's kind in the file is `surface` and the attribution carries the
  Copernicus credit as the table words it

#### Scenario: Portugal's source credited as its licence asks

- **WHEN** an area in Lisbon takes points from Mapterhorn's source `pt` (Direção-Geral do
  Território, CC BY 4.0)
- **THEN** the attribution names the producer, the licence with its link and that the
  heights were changed, as CC BY 4.0 asks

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
- **THEN** `terrabake bake-terrain` exits with code 1, names the area and says to run
  `terrabake fetch-terrain` with `--force`, and writes nothing

#### Scenario: Edge of the finest zoom

- **WHEN** a Mapterhorn fetch holds a tile of its finest zoom beside an absent one that
  lies under another tile of the next coarser zoom, with the coarser tiles under both, and
  a grid point of the stored tile lies within half a pixel of the absent one
- **THEN** the bake does not stop, and the point takes its height from the coarser zoom

#### Scenario: Fetch without the coarser tile beside the edge

- **WHEN** the same fetch holds the coarser tile under the absent tile only, as fetches
  made before stored it
- **THEN** the bake does not stop, and the point is written as a point without data

### Requirement: Terrain tiles of an area

The terrain bake SHALL bake every tile of the area that the city bake bakes, by the same
rule and the same `[tiles]` settings of `bake.toml` (mode and tile edge), each tile whole,
and SHALL refuse a `cell_m` that does not divide the tile edge before any tile is read.

#### Scenario: Test area in 1 km tiles

- **WHEN** the terrain of a 10 × 10 km test area centred on its anchor is baked in point
  mode with tiles of 1 000 m
- **THEN** 100 terrain tiles are written, with i and j from −5 to 4

#### Scenario: Spacing that does not divide the tile

- **WHEN** the tile edge is 1 000 m and `cell_m` is 3 m
- **THEN** the command exits with code 1, names both settings, and reads no tile

### Requirement: Grid points from whole indices

Each grid point SHALL lie at x = I · `cell_m`, y = J · `cell_m`, computed from its whole
indices I and J counted from the system's origin, and its height and source SHALL depend
only on (I, J), the system, the fetch and the settings, never on the tile, chunk or area
it is baked for.

#### Scenario: One point in two tiles

- **WHEN** the point I = 200, J = 57 is sampled for tile (0, 0) and for tile (1, 0) of
  1 000 m at 5 m
- **THEN** both give it the same x and y bits, the same height and the same source key

### Requirement: Shared edge rows identical

Two terrain tiles of a set that share a border SHALL hold the same height and the same
source key at every point on it, bit for bit. After writing the tiles the bake SHALL
compare every shared border of the set and, on any difference, exit with code 1 naming the
two tiles and the first point that differs, before anything is moved into place.

#### Scenario: Every border of a set

- **WHEN** the terrain set of Kamikōchi has been baked
- **THEN** every border shared by two of its tiles holds equal heights and source keys
  from both sides, and so does every corner from all four tiles

#### Scenario: Difference found

- **WHEN** a test changes one height on the east column of one tile before the comparison
- **THEN** the comparison fails, naming that tile, its east neighbour and the point

### Requirement: Chunks of tiles

The terrain bake SHALL go through the area's tiles in chunks of the size the city bake
uses, and for each chunk SHALL load, level by level, only the elevation tiles its points
need, so that the elevation tiles held at once depend on the chunk and not on the area.

#### Scenario: Other chunk size

- **WHEN** the same area is baked once in chunks of 2 × 2 tiles and once in chunks of
  8 × 8 tiles
- **THEN** every terrain tile has the same SHA-256 in both

### Requirement: Sources of a tile

A terrain tile SHALL list in its header the sources of its own points: for GSI the levels
that gave at least one of its points, for Mapterhorn as "Sources of Mapterhorn's points"
says. Its `attribution` SHALL be built from their credits in the table's order.

#### Scenario: Tile covered by the finest level

- **WHEN** every point of a GSI terrain tile takes its height from DEM1A
- **THEN** its header lists DEM1A only and its attribution is DEM1A's credit

### Requirement: Terrain output of a set

The terrain tiles SHALL be written as `<i>_<j>.terrain.parquet` beside the city tiles of
the set, in `data/baked/<area>/tiles/` in point mode and in `data/baked/grid/<strip>/` in
grid mode, with `terrain.NOTICE.txt` beside the set's `set.json` and `terrain.report.json`
in the set folder (point) or the strip folder (grid).

#### Scenario: Point set

- **WHEN** the terrain of Kamikōchi is baked as tiles
- **THEN** `data/baked/kamikochi/tiles/` holds `0_0.terrain.parquet` beside
  `0_0.city.parquet`, and `terrain.NOTICE.txt` and `terrain.report.json` beside its
  `set.json`

### Requirement: Grid tiles never mixed

In grid mode the terrain bake SHALL stop, writing nothing, when the grid folder's
`set.json` already holds a terrain part whose provider, provider version, fetch date,
settings or tool version differ from this bake's, naming the field.

#### Scenario: Same grid tile from two areas

- **WHEN** two areas fetched on the same day from the same provider version both hold one
  grid tile of strip 137 and are baked one after the other
- **THEN** the second bake writes that tile with the same SHA-256 as the first

#### Scenario: Another fetch date

- **WHEN** the grid's `set.json` gives terrain fetched on one date and an area fetched on
  another date is baked into the same grid folder
- **THEN** the command exits with code 1, names the fetch date, and writes nothing

### Requirement: Joined terrain file from the tiles

With `[output] join = true`, or with `terrabake join` on a set that holds terrain tiles,
the terrain SHALL be joined into `data/baked/<area>.terrain.parquet` with
`<area>.terrain.NOTICE.txt` and `<area>.terrain.report.json`, from the baked tiles alone:
each point once, from the tiles that hold it, and sources, credits and counts recomputed
from the joined points. With `keep_tiles` the tiles SHALL stay.

#### Scenario: Joined grid equals the tiles

- **WHEN** the terrain tiles of Kamikōchi are joined
- **THEN** every point of every tile has the same height and source key in the joined
  grid, and the joined file's `system` and `extent_m` equal those of the joined city file

#### Scenario: Point no tile holds

- **WHEN** a set whose tiles form an L is joined, so that one corner of the joined extent
  lies in no tile
- **THEN** the points there have source 0 and height 0, and the joined report counts them
  apart from the points without data

### Requirement: Joining within one system

Joining SHALL take the terrain tiles of one point set or of one strip only, and SHALL
refuse tiles of two strips with an error naming both, writing nothing.

#### Scenario: Tiles of two strips

- **WHEN** `terrabake join` is asked to join terrain tiles of strips 139 and 140 into one
  file
- **THEN** the command exits with code 1, names both strips, and writes nothing

### Requirement: Terrain report of a set

`terrain.report.json` SHALL hold the tiles baked, the points per source and without data
with each point counted once however many tiles hold it, the lowest and highest height,
the elevation tiles read per level and zoom, the most elevation tiles held at once, the
bytes of the tiles (total, smallest, median, largest), the shared borders compared, the
chunks, the step times and the settings.

#### Scenario: Counts add up

- **WHEN** a set's terrain report is read
- **THEN** its points per source plus its points without data equal the points of the
  set's tiles counted once each

### Requirement: Same terrain tiles on every system

Terrain tiles and joined terrain files baked on Windows and on Linux from the same fetch
and settings SHALL be byte-identical, and so SHALL their notices and `set.json`; the
terrain reports SHALL be equal once their step times are left out.

#### Scenario: Kamikōchi and Boston on two systems

- **WHEN** the terrain sets of Kamikōchi (GSI) and Boston (Mapterhorn) and their joined
  files are baked on Windows and on Linux from the same fetches
- **THEN** every terrain tile, joined terrain file and terrain notice has the same SHA-256
  on both, the `set.json` files are equal, and the reports are equal without their step
  times

### Requirement: Terrain joined block by block

The terrain join SHALL hold the points of one block of the joined grid at a time, besides
the edge rows of the tiles already read that a later tile shares, and SHALL write the
joined terrain file block by block. The joined terrain file, its notice and its report but
for run figures SHALL NOT depend on this.

#### Scenario: Same joined terrain as before

- **WHEN** the terrain tiles of each test area and Kobe are joined by this change's code
  and by the code before it
- **THEN** every joined terrain file and notice has the same SHA-256, and the reports are
  equal once their run times are left out

#### Scenario: Neighbours still checked

- **WHEN** one terrain tile of a synthetic set disagrees with its neighbour at a shared
  edge point in another block of the joined grid
- **THEN** the join exits with code 1, names the tile and the point, and writes nothing

### Requirement: Unknown elevation source credited from the provider's listing

When a used source is missing from the table, the terrain bake SHALL NOT stop: it SHALL
credit the source from the provider's own listing of it (for Mapterhorn its coverage
index's name, producer, licence and resolution), its kind taken as bare earth and its datum
as not stated, list it after the table's sources, and say in the notice that the table of
credits has no entry for it. The source's points SHALL stay as the fetch gives them.

#### Scenario: New source in Mapterhorn

- **WHEN** the manifest names a Mapterhorn source that the table does not hold, and points
  of the box come from it
- **THEN** the bake writes the tiles, each listing that source after the table's sources
  with the name, producer and licence of Mapterhorn's listing, its credit in the
  attribution, and the notice says the table has no entry for it

### Requirement: Grid points around the anchors

For each anchor of the city tile beside a terrain tile, the terrain bake SHALL write into the
terrain tile the four grid points around it, equal to those grid points of the terrain tile
that holds them: sampled as grid points are, from their whole indices, by the finest level
that covers them, where the fetch covers them; else taken with their sources from the
terrain tile of the strip that holds them.

#### Scenario: Anchor inside the area

- **WHEN** an anchor lies in a neighbouring tile of the area
- **THEN** its four points have the heights and sources of the same grid points in that
  neighbour's terrain tile

#### Scenario: Anchor in another area's tile

- **WHEN** an anchor of a grid tile lies in a tile of the strip that another area baked with
  its terrain, past this area's fetch
- **THEN** its four points are those of that area's terrain tile

### Requirement: An anchor never stops the terrain bake

A point's source that the fetch does not list SHALL be listed with the header entry the
terrain tile holding the point gives it. Where neither the fetch nor a terrain tile holds an
anchor's points, they SHALL be written as not baked (source −1, height 0) and the bake SHALL
go on, its report counting those anchor cells and its log naming the tiles holding them.

#### Scenario: Anchor from a source this fetch lacks

- **WHEN** the terrain tile of another area that holds an anchor's points names a source this
  area's fetch does not list
- **THEN** the terrain tile beside the anchor's city tile lists that source with `points` 0 as
  the other tile's header gives it, its anchor points name it, and its credit line credits it

#### Scenario: Anchor where no terrain is baked

- **WHEN** an anchor of a grid tile lies in a tile of the strip whose area has city tiles but
  no terrain, past this area's fetch
- **THEN** the bake writes every tile, the anchor's four points hold the source −1 and the
  height 0, and the report gives `anchor_cells_without_terrain` 1

### Requirement: Terrain tiles of other areas brought up to date

As its last step, the terrain bake SHALL rewrite the header of every other terrain tile in
the strip that no longer answers its city tile's anchors, or that holds an anchor in a
tile this bake wrote, whose four points it takes again from that tile; the bytes before
its footer kept. Points not baked SHALL thus be filled in by the terrain bake of the area
holding them, whichever area is baked first.

#### Scenario: Neighbour area baked later

- **WHEN** an area is baked into a strip beside another area's tiles, its city bake
  completes the seams of the other area's edge tiles, and its terrain is baked
- **THEN** the other area's terrain tiles beside those city tiles answer their anchors
  again, and only their headers have changed

#### Scenario: Neighbour's terrain baked later

- **WHEN** a terrain tile holds an anchor of source −1 in another area's tile, and that
  area's terrain is then baked
- **THEN** the terrain tile's anchor holds the four points of that area's new terrain
  tile, only its header has changed, and the report gives `tiles_brought_up_to_date` 1

### Requirement: Anchors of the joined terrain file

The joined terrain file SHALL take the anchors of the joined city file, each anchor's four
points from a terrain tile holding an anchor in the same grid cell, or, in the terrain bake,
taken as "Grid points around the anchors" says when no terrain tile holds one, and as not
baked (source −1) when the join alone finds none.

#### Scenario: City tiles removed by the bake's join

- **WHEN** an area is baked with `[output] join = true` and `keep_tiles = false`, so that its
  city tiles are gone when its terrain is baked
- **THEN** the terrain tiles hold no anchor points, and the joined terrain file holds the
  anchor points of the joined city file, sampled from the fetch

### Requirement: Terrain bake needs the city files

The terrain bake SHALL stop before writing, naming the area and `terrabake bake`, when the
area has neither its city tiles nor its joined city file in the output folder.

#### Scenario: Terrain baked before the city

- **WHEN** `terrabake bake-terrain tokyo` runs on an output folder without Tokyo's city set or
  joined city file
- **THEN** the command exits with code 1, names Tokyo and `terrabake bake`, and writes nothing

### Requirement: Spacing finer than the data warned

The terrain bake SHALL name every source that gave grid points whose resolution, or the
pixel of the coarsest fetched tile its points were sampled from, is coarser than `cell_m`:
one warning line per source on standard error, and an entry in the report. Such a source
SHALL never stop the bake and SHALL not change a file the bake writes.

#### Scenario: Coarse source

- **WHEN** Bangkok, whose points all come from GLO-30 (30 m), is baked with `cell_m` 5 m
- **THEN** a warning names `glo30`, its 30 m and its point count, and the terrain files are
  written as without the warning

#### Scenario: Fill level of a GSI area

- **WHEN** Tokyo is baked with `cell_m` 5 m and some of its points come from DEM10B
- **THEN** the warning and the report name `gsi-dem10b` with 10 m and its point count, and
  no other source

#### Scenario: Spacing within the data

- **WHEN** Boston, fetched with `cell_m` 5 m, is baked with `cell_m` 5 m
- **THEN** no warning is printed and the report's entry is empty

### Requirement: Fetch coarser than the spacing named

When a source's tiles are coarser than `cell_m` and a Mapterhorn fetch made now with the
current settings would ask for a finer zoom than the tiles hold, the warning and the report
entry SHALL say so and name `terrabake fetch-terrain <area> --force`; when the current
settings set the zoom by hand and the rule would give a finer one, they SHALL say that the
zoom is set by hand and name the rule's zoom.

#### Scenario: One metre after a fetch for five

- **WHEN** Boston, fetched with `cell_m` 5 m (zoom 15, pixel 1.77 m), is baked with
  `cell_m` 1 m and no `zoom`
- **THEN** the warning names `us1lb` with the pixel 1.77 m and says that
  `terrabake fetch-terrain boston --force` would fetch zoom 16, and the terrain files are
  written

#### Scenario: Zoom set by hand

- **WHEN** Boston, fetched with `zoom = 15`, is baked with `cell_m` 1 m and `zoom = 15`
- **THEN** the warning names `us1lb` with the pixel 1.77 m and says that zoom 15 is set by
  hand and that the rule gives 16, and the terrain files are written

### Requirement: Report entry for a spacing finer than the data

The terrain report of an area and of a set SHALL hold `finer_than_data`: per source named
by the warning its key, resolution, the pixel of its coarsest tile, its point count,
whether a new fetch would give finer tiles, and whether the zoom is set by hand; an empty
list when there is none.

#### Scenario: Entry read back

- **WHEN** the report of Bangkok baked with `cell_m` 5 m is read
- **THEN** `finer_than_data` holds one entry, `glo30`, with resolution 30 m, the pixel of
  zoom 12 there, its point count equal to the report's points of `glo30`, and no new fetch
  that would help

### Requirement: Terrain facts of a set

The `terrain` part of `set.json` SHALL give the provider's name, version and fetch date,
the cell, the height unit, the settings, the tool version and the sources used. The
terrain bake SHALL rewrite only that part, and SHALL stop, writing nothing, when
`set.json` holds another mode, anchor, tile edge or unit, naming the field.

#### Scenario: Terrain baked first
- **WHEN** the terrain of an area is baked as tiles before its city
- **THEN** `set.json` holds the mode, system, tile edge and the terrain part, and the city
  bake run afterwards adds its part and keeps the terrain part

#### Scenario: Another tile edge
- **WHEN** `set.json` was written for 1 000 m tiles and the terrain bake runs with 500 m
- **THEN** the command exits with code 1, names the tile edge, and writes nothing

### Requirement: Workers of the terrain bake

`terrabake bake-terrain` SHALL share the tiles of a chunk among up to N workers, N being the
value of `--workers`, else 6 and at most the number of processors the system reports. The
browser build SHALL use one worker, or with threads at most 4. The number of workers SHALL NOT
change any byte of a terrain tile, a joined terrain file, a notice or `set.json`, nor any figure of the terrain report but
its step times and memory figures.

#### Scenario: Same terrain with six workers

- **WHEN** the terrain of Tokyo (GSI) and of Boston (Mapterhorn) is baked with `--workers 1`
  and with `--workers 6`
- **THEN** every terrain tile, `set.json` and the terrain notice have the same SHA-256 in both,
  and the reports are equal once their step times and memory figures are left out

#### Scenario: Strip beside another area

- **WHEN** an area is baked in grid mode beside another area's terrain tiles, with anchors
  whose points only those tiles hold, with 1 and with 6 workers
- **THEN** the terrain tiles list the copied sources in the same order and have the same
  SHA-256 in both

#### Scenario: Elevation tile missing from the fetch

- **WHEN** a chunk needs elevation tiles the fetch did not ask for and is baked with 1 and
  with 6 workers
- **THEN** both bakes stop before the set changes and name the same elevation tile

### Requirement: Memory of the terrain bake

The workers SHALL share one store of decoded elevation tiles, whose size does not depend on
their number. With the default workers the peak working set of the terrain bake SHALL be at most
59 MB for Bangkok and 88 MB for Tokyo (10 × 10 km, 5 m spacing), measured on this project's
machine as the median of three bakes. These are 120 % of the 49 MB and 73 MB of one worker with
a table of all grid points of a chunk in memory.

#### Scenario: Peak of Bangkok and Tokyo

- **WHEN** the terrain of Bangkok and of Tokyo is baked three times each without `--workers`
- **THEN** the median `process_peak_resident` is at most 59 MB and 88 MB
