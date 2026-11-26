# Design

## Context

See proposal.md for why. What exists, read in the code at `935f1da` and in the planned
changes this one builds on:

- `citybake.terrain.build_grid` samples every point of one grid: positions from the grid's
  index, each point to degrees, to a Web Mercator pixel per level, the bilinear mix of the
  four pixels around it from the first level that has all four, rounded to the height unit
  halves away from zero. Every step is per point; nothing sums or reduces over the grid.
  Change 24 puts the positions on the system's origin (`first_point`), the inverse
  projection and the pixel position on the project's own functions, and blocks on the
  origin.
- `citybake_cli.terrain_bake.run_terrain_bake` reads the newest fetch, checks every
  elevation tile's SHA-256, loads one level at a time over the whole fetch (`_loader`),
  keeps the GSI sources some point used and every Mapterhorn source the coverage lists
  over the box (`plan_sources`), and writes the file, notice and report. It reads
  `bake.toml` only for the tool's source line.
- `citymap.terrain` writes and reads one grid as square blocks, one row group each; its
  header has `cell_m`, `height_unit_m`, `block_m` and no coordinate unit.
- `viewer/drape.js` `Ground` builds one mesh from one grid; `square` clamps to it and
  `heightAt` extends the edge planes; `shadeAt` takes the slope over one step to each side
  and bakes it into vertex colours (the ground is drawn unlit, `main.js` `ground`);
  `surfaceAt` is bilinear in the file's grid; `segmentBases` anchors a part's ends;
  `levelLine` uses neighbouring sections for pulls and `miters` at a part's ends.
- Change 25 gives the tiles of an area, half-open ownership, the `tile` header object,
  cut lines with a key, a distance and cut codes, and grid-mode strips whose border tiles
  stay whole. Change 26 gives `[tiles]` and `[output]` in `bake.toml`, chunks, set folders
  with `index.json`, and `citybake join`; change 27 draws a set by placing its tiles in one
  scene. Where this design names a field or setting of 26 or 27 it means theirs, whatever
  their final names (task 1.2).

## Goals / Non-Goals

**Goals:**
- A terrain tile that is a function of its square, the fetch and the settings alone, the
  same bits whichever area, chunk or system it is baked in.
- A seam that cannot be seen: equal points on both sides in the files, equal vertices,
  shade, heights and bases in the viewer.
- A joined terrain grid that is exactly the tiles.

**Non-Goals:**
- Loading terrain tiles by distance, levels of detail, very large sets in the viewer.
- Any change to how a height is sampled or credited for one point.

## Decisions

### The terrain bake finds its tiles itself

The terrain bake computes the area's tiles with change 25's function from the area file
and the `[tiles]` settings of `bake.toml`, the city bake's own, and does not read the city
set. Read: the terrain bake neither reads nor changes the city file (`bake-terrain`, "Terrain
bake from the newest terrain fetch"), and both bakes already read `bake.toml`
(`_tool_source`). Alternative considered: the tile list from the city part of the set's
`index.json`; rejected because terrain could then only be baked after the city, and a
list taken from another command's output must still be checked against the settings.

### A tile's grid is its closed square

(n / cell + 1)² points from `first_point` = (i · n / cell, j · n / cell), as the owner
decided; for 1 km at 5 m, 201 × 201. Read: `Ground.surfaceAt` and `heightAt` interpolate
within one grid and clamp at its edges; with both borders in the tile, every point of its
square is interpolated from its own grid, so no lookup inside a tile needs the neighbour.
Change 24's grid rule already gives this grid when `extent_m` is the tile's square (the
last point on the east and north edges). The cell must divide the tile edge, or the
borders would not be grid lines; the bake refuses otherwise. Cost (measured, proposal):
1.0 % more points at 1 km, 1.12 to 1.27× the one file in bytes.

### Positions from whole indices

A point is x = I · cell, y = J · cell with I and J its indices from the origin, never the
tile's corner plus an offset. Computed on 2026-11-25 with the project's Python: at a cell
of 5 m both ways give the same doubles for every I from −10 000 to 10 000; at 0.2 m (a cell
that divides 1 km) 1 308 of the 5 001 points of one tile's column differ in the last bit
(I = 5 002: 1 000.4 against 1 000.4000000000001). From there on every step is per point
(read above, and change 24's functions have no reductions), so a border point gets the same
height and source in both tiles, in any chunk, from any area. Alternative considered:
sampling each border once and copying it into both tiles; rejected because the result is
the same by construction and the copy would tie tiles to their bake order.

### One block per terrain tile

Read: change 24's block rule ⌊I / k⌋ with k = n / cell puts a tile's east column and north
row into the next block, four row groups for one tile; change 25 measured about 95 bytes per
row group for city tiles. A tile file therefore holds one block, number 0, as the city tile
does (change 25), with `block_m` the tile edge, `blocks_x` 1 and `block_min` the tile's
(i, j). The measurement of the proposal wrote its tiles this way. Joined files keep
`[grid] block_m` of `terrain.toml` and change 24's blocks.

### The tile header

`system`; `tile` with `mode`, `strip` (grid only), `size_m`, `i`, `j`; `extent_m`, the
tile's square; `box`, the box of the tile's four corners by the inverse projection; no
`area`. Read: change 25's city tile header, which also drops `area` and takes `box` from the
corners so that a grid tile has the same bytes from any area; `REQUIRED_HEADER` in
`src/citymap/terrain.py`, which has no coordinate unit, so the city tile's `corner` (in the
city file's units) has no meaning here and `first_point` already places the grid. A reader
matches a terrain tile to a city tile by `system` and the five `tile` fields. Alternative
considered: a `corner` in metres; rejected as a third copy of `first_point` · `cell_m`.

### Sources and credits per tile

GSI: the levels that gave a point of the tile. Mapterhorn: every source the coverage lists
for the zoom-12 tiles holding the tile's points. Read: `plan_sources` and the `used` list in
`terrain_bake.py`; change 18's record (`openspec/changes/archive/2026-11-24-18-terrain-file/acceptance.md`):
Boston's 4 006 002 points all came from `us1lb`, while `usgs3dep13` and `glo30` were
credited with 0 points because Mapterhorn's tiles do not say which source gave a pixel.
Alternative considered: credit every source of the whole fetch in every tile; rejected
because a grid tile's header would then depend on the area it was baked for. The set's
attribution and notice are built from the tiles' sources in the table's order.

### The fetch covers the tiles

Per tile, the degree box of its border points at the grid spacing through the inverse
projection, widened by today's sampling margin, max(50 m, 3 · cell) (`margin_m` in
`terrain_fetch.py`); the union over the tiles is fetched, level by level, as today. Computed:
a tile's edges turn against the meridians by the grid convergence, about Δλ · sin φ, under
0.05° within 5 km of an anchor at Boston's latitude but about 0.34° at a strip's edge in grid
mode (5.9 m over a 1 km edge), and an edge straight in metres bends in degrees (change 24:
1.4 cm per km at Tokyo, growing with the square of the length); the border points at the
grid spacing hold every extreme the grid can reach. The provider is chosen by the box of
the region. `fetch-terrain` reads `[tiles]` from `bake.toml` for this. Alternatives
considered: the area's box as today (rejected: tiles reach up to one tile edge past an area
that is not a whole number of tiles); the city fetch's margin of change 26 (rejected:
computed for a 10 km area with a 3 km margin, 2.56 times the elevation tiles, for points no
tile holds). A fetch of the same day that does not cover the region is not taken as done,
as change 26 rules for the Overture fetch. A fetch made before this change has no tile list
in its manifest; the bake
accepts it, and change 24's check that the fetch covers the grid decides. The six areas'
fetches of 2026-11-24 cover their boxes plus 50 m and the areas reach at most 6.3 m past
their boxes (change 24's design), so they should pass without a new fetch (task 7.2).

### Chunks of tiles, level by level

The bake goes through the tiles in the city bake's chunks (change 26's `[tiles]` chunk,
8 × 8 tiles by default) and per chunk loads, one level at a time, only the elevation tiles
under the chunk's points widened by the sampling margin. Estimate (computed): DEM1A tiles at
zoom 17 measure about 246 m at Kamikōchi's latitude, so an 8 km chunk needs about 35 × 35
of them, about 0.3 GB as 32-bit heights, against about 43 GB for a whole 100 km area. Tiles
under the border of two chunks are decoded twice. Alternative considered: one pass over the
whole area as today; rejected by the estimate. The chunk changes no byte (the per-point
rule above), which a test checks with chunks of 2 × 2 and 8 × 8 tiles.

### Shared borders compared by the bake

After writing a chunk the bake compares each tile's border points with those of every
neighbour already written, from rows it keeps in memory (201 points per border at 1 km),
and stops before `index.json` is written on any difference. Read: the owner's rule that any
difference across systems is a bug applies within a set too, and the rows cost nothing to
keep. Alternative considered: rely on construction alone; rejected because a later
optimisation (a cache, a vectorised path) could break it silently.

### One index, two parts; the terrain's own notice and report

`index.json` holds the set's mode, anchor or strip, tile edge and unit, the city part
(change 26) and a `terrain` part. Each bake rewrites only its part, writing to a temporary
file and renaming it, and stops when the common fields differ from its own. The terrain
writes `terrain.NOTICE.txt` and `terrain.report.json` beside the index. Read: the terrain
bake does not write the city's files (above), and change 18's design keeps terrain apart
because its data is under other terms than the city's ODbL (GSI's terms, US public domain,
Copernicus). Alternative considered: one notice and one report per set for both; rejected
because each bake would rewrite the other's text.

### Grid strips: one fetch per strip

In grid mode a strip's terrain tiles are shared by every area baked into it. The terrain
part names the provider, its version, the fetch date, the settings and the tool version; a
bake whose values differ stops. Read: every terrain header holds `provider.fetched`
(`terrain_bake.py`), so tiles of two fetch dates differ in bytes even where the heights are
equal, and the strip's one notice could not describe both. Alternative considered: a
provider per tile in the index; rejected because the owner ruled that tiles of different
releases, settings or tool versions are never mixed, and for terrain the fetch is the
release.

### Joining from the tiles alone

`citybake join`, and the bake with `[output] join = true`, glue the baked terrain tiles
into one grid over the joined city file's `extent_m`, with change 24's blocks of
`[grid] block_m` (a whole multiple of the tile edge, as change 26 asks of the joined city
file's blocks) and the joined city file's `tile_grid` in the header: each point
from a tile that holds it (all holders agree, checked), sources remapped to the joined
list by key, counts and credits recomputed. A point of the extent that no tile holds (a set
shaped like an L, if change 26's joined extent is the box of the tiles) gets source 0 and
height 0 and is counted apart in the report. Read: `terrain_bytes` takes a full
rectangular grid and requires height 0 at source 0; change 26's join works from baked
tiles. Alternative considered: sampling the missing points from the fetch; rejected because
the join would then need the fetch and could differ from what any tile holds. Joining
across strips is refused, as for the city.

### The viewer: one mesh per tile, one lookup for the set

Each terrain tile gets its own ground mesh over its square, every `?terrainstep=` metres
from its first point; the step must be a multiple of the cell (today's check) and divide
the tile edge, so the meshes of two neighbours share their border points. Every mesh is
placed by the scene translation change 27 uses for the city tiles, and a node's position is
computed from its index from the origin, so a border node is the same number in both meshes;
separate translations per tile would pass the same point through two float32 matrices on
the GPU. Heights, the file's surface and the shade are looked up across the loaded set: the
tile holding the point, beyond the set the nearest tile, extended as today. Read: the ground
is unlit and carries its shade in vertex colours (`main.js`), so equal shade at the shared
vertices is all a seam needs; `shadeAt` reaches one step past a border, which only the
neighbour can give. Alternatives considered: one mesh for the whole set (rejected: the owner
asked for meshes per tile, which a later change can load and drop one by one); meshes per
tile each with its own lookup and skirts under the edges (rejected: skirts close cracks but
the shade along the border would still come from extended planes on each side).

The viewer also compares the border points of loaded neighbours on load and fails on a
difference: a set copied together from two bakes would otherwise show a step.

### Cut lines on terrain as one line

The loaded pieces of a cut line (one key in a layer, ordered by distance) are chained at
their cut points, each cut point once, and anchors, bases, the level line's added points,
miters, pulls and faces are computed on the chain; each piece draws its stretch. Read:
`segmentBases` anchors a part's first and last vertex unless in a tunnel, so a deck cut at a
tile edge would be pulled to the ground there, and a piece wholly on a deck would be
anchored at both cut ends; `levelLine` takes pulls from neighbouring sections and miters at
a part's ends, which differ on the two sides of a cut. A cut end with no loaded neighbour
keeps today's end rule. Alternatives considered: no anchor at cut ends and bases from the
piece alone (rejected: a piece wholly on a deck has no anchor to interpolate from); bases
stored by the bake (rejected: they depend on the terrain, which the city bake does not
read, and change 21 keeps them a viewer rule). Change 27 already joins the loaded pieces of
a line into one line before anything is drawn (`viewer/tiles.js` `mergeLayers`: one row per
key and run of pieces, the cut codes kept at the ends of the loaded run), so anchors, bases,
level lines, pulls and miters are computed on the joined line with no step of their own here;
a cut end on the edge of the loaded tiles carries its cut code and keeps today's end rule.

### Pictures and the check across systems

Views: Kamikōchi `slope-corner` (the tile corner nearest `slope-road`'s target: a steep
gorge with a road along it) and Boston `hill-corner` (nearest `boston-common`'s target, by
Beacon Hill), written by `tools/find_views.py`; Kobe, a local area without named views, at
tile corners near Omote-Rokko, Shin-Kobe and Kitano by addresses, as change 21 looked at it
(`openspec/changes/archive/2026-11-24-21-roads-on-slopes/tasks.md`, 4.4). Boston is the flat
city: read in change 18's record, its box holds three Mapterhorn sources, so its tiles test
the per-tile credits of the coverage; Bangkok holds one source at zoom 12 only. The
Windows/Linux check runs on Kamikōchi (GSI's PNG, three levels with data and holes in the
finest) and Boston
(Mapterhorn's lossless WebP) with change 24's `tools/compare_bakes.py` as change 26 leaves
it for sets.

## Risks / Trade-offs

- [Pillow decodes PNG or WebP differently on Linux] → lossless formats leave no freedom,
  and the check on Kamikōchi and Boston would show it; the first differing point is
  traced to its elevation tile.
- [Two commands write one `index.json`] → each rewrites only its part, through a
  temporary file and a rename, and checks the common fields first.
- [Change 26 writes a set into a partial folder and moves it into place, which would drop
  the terrain tiles beside the city tiles] → the city bake moves its own files only and
  keeps the terrain files and part (task 4.3); reconciled with 26 in task 1.2.
- [Memory of terrain in the viewer for a large set] → estimate: 201 × 201 heights and
  sources per tile (about 0.2 MB) and a 51 × 51 mesh with its index (about 0.1 MB); about
  30 MB for 100 tiles, about 3 GB for the 10 000 tiles of a 100 km set, which is out of
  scope.
- [Changes 26 and 27 name or shape things otherwise] → task 1.2 reconciles the deltas and
  this design's names; the decisions above do not depend on the names.
- [A border node of the drawn ground at the set's outer edge] → beyond the set heights
  extend the edge planes as today, the same in the set and the joined file.
- [Tiles of a chunk border decoded twice] → time measured per area against change 24's
  terrain bake (task 7.2).
- [The joined file's extent differs from the tiles' box] → every point inside a tile
  equals that tile's; points outside every tile are source 0 and counted apart.

## Migration Plan

1. Move the terrain files of change 24 (`<area>.terrain.parquet`, notices, reports) to
   `data/baked-before/28-terrain-tiles/`. 2. Bake the terrain of the five test areas and
Kobe as sets beside their city tiles, and join them. 3. Shoot and judge. Rolling back is
restoring the moved files and the branch; terrain tiles are new files that can simply be
deleted.
