# Design

## Context

See proposal.md for why. What exists, read in the code at `935f1da` and in the planned
changes this one builds on:

- `citybake_cli.bake.run_bake` reads the newest fetch, checks it against its manifest,
  reads every raw column a layer needs with `pq.read_table` (whole files), passes them to
  `citybake.pipeline.bake`, and writes one city file, its report, its notice and on request
  its id file. Every layer module projects and clips itself to the map box
  (`layers/buildings.py`, `water.py`, `green_areas.py`, `land_use.py`, `road_points.py`,
  `trees.py`, `segments.py`, `walls.py`); water, green and land use are merged over the
  whole box. Segment heights (`citybake.heights.set_heights`) run on every fetched segment
  before clipping. The header's `settings` is `BakeSettings.as_dict()` whole.
- `citybake_cli.fetch` reads each type remotely with pyarrow into one in-memory table for
  all areas of a run, writes it to a work file, and lets DuckDB write each area's file with
  `ORDER BY id` and its default row groups. The box comes from the area file;
  `citybake_cli.areas` refuses a box over 50 km a side (`MAX_SIDE_M`).
- `tests/test_conformance.py` dumps `data/baked/*.city.parquet` (one level, no subfolders)
  with both readers, one Node process per file.
- Change 24 gives `system`, `extent_m`, `block_min`, area files with `anchor` and `size_m`,
  `citybake.ieeemath`, clipping to the area's extent, and `tools/compare_bakes.py` for the
  check on Windows and Linux. Change 25 gives `citybake/tiles/` (`grid.py`, `cut.py`,
  `clip.py`, `tiling.py`): the tiles of an outline, the cut of whole lines with
  `line_key`, `piece_start_dm`, `cut_start` and `cut_end`, the polygon clip, merge and
  simplification per tile, buildings and points by their owner tile, and the tile header's
  `tile` object; strip borders cut nothing and border tiles stay whole. Change 28, written
  at the same time, puts terrain tiles beside the city tiles in the same set folder and adds
  a `terrain` part to `index.json`. Where this design names a field or function of 24, 25
  or 28 it means theirs, whatever their final names (task 1.2).

## Goals / Non-Goals

**Goals:**
- One bake path for every area, whose memory per chunk does not grow with the area.
- Tiles whose bytes depend on their square, the fetch and the settings alone: not on the
  chunks, the margin, the raw row order, the system the bake runs on, or the area a grid
  tile was baked for; checked on real data.
- A joined file that holds what the tiles hold, credited from its own features.

**Non-Goals:**
- Speed beyond what the measurements in this change show; parallel chunks.
- Drawing sets, terrain tiles, joining across strips.

## Decisions

### Every bake works by tiles; one file only by joining

`citybake bake` always writes a tile set, and a single file exists only as the join of a
set. Read: the per-layer clipping above and change 25's library, which takes whole features
and gives tiles. Alternative considered: keeping change 24's bake of one file beside the
tiles; rejected because the two would differ at the area's edge (heights with and without
the network beyond, polygons simplified whole or per tile) and the owner decided that the
bake always works by tiles. Change 24's "Clipping to the area" goes: each layer module
stops clipping and gives the library's inputs (lines simplified, rounded and cleaned whole,
with spans and heights; polygons rounded at full detail and repaired, with the rows they
credit; buildings and points finished), and the merge of water, green and land use moves
into each tile as change 25 has it.

### Area outlines

An area is `anchor` with `size_m`, or `polygon`; a file with only a box keeps change 24's
defaults. In point mode an anchor is required, also with a polygon. Read: `areas.py` and
change 24's rules; `terrain_fetch.area_box` and `tools/find_views.py` take `Area.box`, and
`tests/test_views.py` checks view targets against it, so `Area` keeps a box in degrees: the
file's when given, otherwise the box of the outline in degrees (the terrain commands keep
using it until change 28). A polygon is checked in degrees with Shapely's `is_valid`.
Alternative considered: the anchor of a polygon at the centre of its box; rejected because
editing the outline would then move every tile. The 50 km refusal goes; the size warning
takes its place.

### `[tiles]` and `[output]`, and what a tile header records

`[tiles]`: `mode`, `size_m`, `margin_m`, `chunk`; `[output]`: `join`, `keep_tiles`; unknown
keys refused, as `[heights]` and `[walls]` already refuse them (read in `settings.py`).
`size_m` takes the name of change 25's `tile.size_m`. A tile header's `settings` is
`as_dict()` without the two tables: mode and edge are in its `tile` object, and the margin,
the chunk size and the output choice must not change a byte (checked), so writing them into
the header would make the margin check compare headers that differ by construction and
would split grid strips by run parameters. They go into `index.json` and the report. A
joined file asks for `[format] block_m` to be a whole number of tile edges, so that its
blocks line up with tiles (the owner's decision); tile files hold one block (change 25) and
do not use it.

### Chunks: balanced runs from the area's tiles, one after the other

On each axis the area's tile range is split into the fewest runs of at most `chunk` tiles,
of nearly equal length. Computed: a 10 km test area at 1 km tiles gives four chunks of
5 × 5 tiles; a 4 km area one chunk; Bangkok's 100 km 169 chunks. The work a chunk adds is
its segment network over the tiles widened by the margin, so fewer and squarer chunks cost
less (below). Alternative considered: chunks counted from the system's origin; for a small
area around its anchor they always split at 0 (a 4 km area would become four chunks of 2 × 2
tiles, 256 km² of network instead of 100 km², computed), and the alignment of chunks may not
change a tile anyway. Chunks run one after the other, as the bake has no parallel work
today (`docs/ARCHITECTURE.md`, Bake, "Reproducible"): parallel chunks would multiply the
peak by the number running and are left out.

### What a chunk reads

Segments whose bounding box overlaps the chunk's tiles widened by the margin; every other
type over the chunk's tiles only; for each, the row groups whose statistics overlap the
region in degrees, then each row's own box. The rows of a chunk are sorted by Overture id
after reading. Read: on 2026-11-25 Tokyo's raw files carry the minimum and maximum of
`bbox.xmin`, `bbox.xmax`, `bbox.ymin` and `bbox.ymax` per row group (written by DuckDB
2.0.1), in row groups of 122 880 rows (its buildings: two groups); the bake depends on the
order of its input in places (a merged water polygon takes the id of its first input,
`layers/water.py`), and that order has been the fetch's `ORDER BY id`, so sorting by id
keeps today's order and makes the file's order irrelevant. Only the heights need the margin:
buildings go to the tile of their box centre and polygons are clipped to tiles, so reading
them over the margin (the basis of the owner's estimate of 1.6 GB per chunk) would read
about three times the buildings for nothing (196 against 64 km² for an 8 × 8 chunk,
computed).

### Heights per chunk, on the network widened by the margin

Each chunk sets the heights of its segments on every segment overlapping its tiles widened
by `margin_m`, before any cut; a segment in two chunks is set in both. Alternatives
considered: one heights pass over the whole area plus margin before the chunks; rejected
because its memory grows with the area
(measured on 2026-11-25: the segment layer alone peaks at 127 MB for Bangkok's 100 km²,
179 MB for Osaka's and 216 MB for Tokyo's; at Bangkok's central density 11 236 km² would
need up to about 14 GB, an estimate). Heights set once per segment by the chunk holding its
box centre and stored for the other chunks; rejected because it guarantees equal heights
within one set but not equal grid tiles baked for two areas, whose chunks differ, and adds a
store and a second pass; the property both need is that heights are local within the
margin. The owner's margin rests on that, and the first run showed that the rules as they
were did not have it; "Heights local within a reach" below makes it a rule. The checks
measure it: margins of 3 and 6 km, three tile sizes, grid tiles from two areas, and every
shared border including chunk borders. Cost: the segment
work grows with the network: computed, 484 km² of network for a 10 km test area in four
chunks (4.8 times its 100 km²) and 31 684 km² for Bangkok's 100 km in 169 chunks (3.2
times).

### Heights local within a reach

Found on the first run (2026-11-25): on Bangkok's 100 km set about 50 cut points at chunk
borders carried two heights 0.5 to 2.0 m apart (20.5 and 21.5 m, 13.0 and 14.0 m: a deck
raised by 1.0 m on one side, the step between the clearance over a road and over rail);
the 10 km test areas showed none. Read in `heights.py`: a crossing raises the upper deck's
whole stretch, the run of deck edges of one level within its segment, and segments reach
27.7 km in Tokyo, so a crossing outside one chunk's margin moves the height inside it.
Every other rule is already bounded: a bound comes from a path whose allowance (grade
times length) is below the difference of two heights.

Rule, as the owner asked: a crossing raises the upper deck only around the crossing. The
crossing point becomes a vertex of the upper line (within the knee tolerance of an
existing vertex, that vertex), and its node takes the height the crossing needs as its
value; the deck pass's lower bounds then bring the deck back to its target at its grade, a
hump of (need − target) / grade on each side (2 m at 5 % is 40 m). A footway deck that
holds its height takes, at each of its nodes, the largest of its target and the humps that
reach the node along its line. The height the lower line has at the crossing is its target
raised by its own humps that reach the point along it; levels are settled from the lowest
up as before, so a deck over a raised deck still clears it. Alternative considered: raising
the whole stretch when it is short; rejected as a second rule with a threshold of its own.

Reach: `[heights] reach_m` (default 1 400 m) bounds every search of the rules. A bound may
use an allowance of at most `reach_m` times the lowest grade of `[heights]` (rail, 3.5 %:
49 m), so it travels at most `reach_m` along the network. The search only passes nodes that
a height other than 0 can reach, and that pruning depends on heights up to one more reach
away, so a vertex's height depends on the network within twice the reach; the bake refuses
a `margin_m` below twice `reach_m` (2 800 m against the default 3 000 m). Computed from
`bake.toml`: 49 m covers every bound the shipped values make in the data's levels −7 to 5
(a level-5 deck 37.5 m up over a portal 6.5 m down needs 44 m; a level −7 tunnel 56 m down
below its portal 49.5 m), so the reach cuts no bound there. A reach set lower makes the
farthest ramps steeper, and they are counted as today.

If the checks still find two heights at a chunk border after this (the owner's fallback),
the chunks are stitched instead: neighbouring chunks share their cut points, the height at
each is fixed by one rule from both sides (the larger, so that a clearance one side saw is
kept), and each side's piece is interpolated towards it within a fixed length; the chunk
grid is then fixed by the system, not by the area, so that a tile always has the same
neighbours. Not built unless needed.

### Distances along the unsimplified line

Found on the first run: 9 cases where the same piece's distance differed by 1 dm between
two bakes (margins of 3 and 6 km, a grid tile from two areas, a chunk border in Osaka),
always on segments 10 to 17 km long. The distance was summed along the stored, simplified
vertices from the line's first vertex; far outside the area the vertices simplification
keeps follow the heights (a change of grade is kept), and there the heights follow the part
of the network the bake read. No margin cures this: a line longer than the margin always
has parts whose network is not read.

Rule: every vertex carries its position along the line before heights, simplification and
rounding: a running sum of `ieeemath.norm` over its edges as projected, span boundaries
included (they follow from the data alone), parts in order with nothing between them; a
vertex the height rules insert (a ramp end, a crossing) takes the position of the vertex
before it plus its distance from it. The position travels with each vertex through
simplification and cleaning to the cut and is not written. A piece's distance is the
position of its first point when that is a stored vertex, else the position of the last
stored vertex before it plus the length from that vertex to the point in whole units (exact
squares, `ieeemath.norm`), in decimetres with halves away from zero. The cut point already
depends on that vertex, so the distance depends on nothing the seam checks do not already
require to be equal. Water lines and walls take the same rule; their positions are those of
their stored vertices before simplification. Where no positions are given to the cut (tests
that build lines directly), the stored vertices are the line.

What follows: a piece's distance plus its drawn length is no longer the next piece's
distance, since simplification shortens the drawn line; the next is at least that, less
the rounding of the piece's vertices. The join still takes pieces in order of distance;
pieces of equal distance (a piece shorter than about 1 dm near a tile corner) are taken in
the order that continues the run. The part rule asks a next part's distance to be at least
the end of the piece before less 1 dm, and no longer sees a part that lies wholly outside
the set between two parts inside it: the six areas have one line of several parts, a wall
in Bangkok (read on 2026-11-25). A row joined at 500 m, 1 km and 2 km now has the same
distance, not one within 1 dm per border crossed, and the seam check asks the distance not
to fall across a border instead of going on within 1 dm. Cost: one float per vertex while a
chunk is baked, nothing in the file. Alternative considered: allowing ±1 dm in the checks
and the join; rejected, since the owner's rule is the same bytes.

### Polygons beyond the tolerance: the check measured outlines

Found on the first run: joined polygons farther from the unsimplified ones than the bound in
two places, Bangkok's commercial land use at 4.23 m with every tile size, and Boston's grass
at 2.42 m with 1 km tiles only. The check took the Hausdorff distance between the outlines
of each kind's union, made on the unit grid, and of the reference. Both were reproduced
(2026-11-26) around (−5967, −13527) in Bangkok and (−14263, 10091) in Boston (units):

- Bangkok: two commercial polygons lie side by side with a gap of up to 0.5 m between them
  for about 20 m; the tile's simplification closes it. No point of either filled shape lies
  more than 1.99 m from the other (the bound is 2.15 m); only the gap's outline, 4.23 m
  from the joined outline, is gone.
- Boston: the joined file keeps the tip of a thin grass wedge at that point; simplification
  removed a vertex of its other side, within the tolerance, which left the wedge narrower
  than a unit for its last 5 m. The check's union on the unit grid collapsed that sliver and
  measured the tip as lost.

No polygon step loses area beyond the bound, so the bake is unchanged. The check now
measures filled shapes (every point of either within the bound of the other, holes the
other fills included) and unions each kind exactly instead of on the unit grid; the spec
says that a gap narrower than the tolerance may close. Alternative considered: dropping a
spike in `geometry.clean` only within the tolerance; not needed, as neither case was one.

### Polygon seams the rounding leaves, told from faults

Found when Bangkok's 100 km set was baked again (2026-11-26): no line or height seam is
left, and 7 polygon stretches of its 19 800 shared borders are covered from one side only.
Each is a case change 25 accepted: five crossings rounded onto a tile corner (1 unit along
the border), one crossing 0.17 units from a corner rounded onto it, which lays 8 units of a
nearly parallel shore along the border, and one land outline lying on the border line for
20 m. The tiles alone cannot tell them from a seam fault, so the check of a stored set
accepts a stretch covered from one side only when it lies within one unit of a corner, or
when the layer's whole polygons of the two tiles, baked again from the fetch, show an
outline on the line there or an edge passing within one unit of the corner and crossing the
line within one unit of the stretch's end. Anything else stays a fault.

### Accounting and figures over chunks

Every raw feature a chunk reads gets an outcome in that chunk (written, dropped with a
reason, or not in this chunk's tiles), kept as the 64-bit key of change 25 and a code; the
set's outcome is written when any chunk wrote it, else the drop reason, else "outside the
tiles". Written tile features are counted per tile, since tiles do not overlap; figures of
whole segments are taken from the first chunk in baking order that writes a piece of the
segment; medians and percentiles are taken over the per-feature values of the whole set.
Read: `pipeline.bake` builds the accounting per layer from `LayerOutput.read`, `dropped`
and `accounted`, and the figures come from each layer module over the features it was given.
Estimate: about 0.28 M raw rows the bake reads per 100 km² of central Bangkok (the
manifest's rows of the baked types, read on 2026-11-25), so up to about 32 M rows and 0.3 GB
of keys and codes for the 100 km set.

### Outputs, the partial folder and the shared index

Paths as `tile-bake` gives them; the city bake writes into `data/baked/.<area>.partial/`
(grid: `data/baked/grid/.<area>.partial/`), and when every chunk is done it removes the
set's previous city files (city tiles, their source and id files, `NOTICE.txt`,
`report.json`), moves the new ones in, and writes the common fields and the `city` part of
`index.json` through a temporary file and a rename, keeping every other part and every file
it does not own. Read: the fetch's partial folder (`fetch.py`) and change 28's design, which
puts `<i>_<j>.terrain.parquet`, `terrain.NOTICE.txt`, `terrain.report.json` and a `terrain`
part into the same folder and index, each bake rewriting only its own part. When the index
holds another part whose mode, anchor or strip, tile edge or unit differ from the city
bake's, the city bake stops before reading, as 28 rules for its side. Alternative
considered: replacing the whole folder; rejected because it would delete the terrain tiles.

### Index of a set

`index.json` holds the common fields (mode, system, anchor or strip, tile edge, unit) and
the `city` part as `tile-bake` lists it, tiles sorted by j and then i, written with
`json.dumps(indent=1, ensure_ascii=False, sort_keys=True)` and a final newline, as the
reports are written today (read in `bake.py`), with no time in it, so that it can be
compared byte for byte across systems. Python writes a float as its shortest repr, which
does not depend on the system.

### Grid strips

Grid tiles of every area go into one folder per strip; the strip's index lists every tile
and every area baked into it, and its notice is rebuilt from all its tiles after each bake.
A strip folder holds one release, one set of tile header settings, one layer list, one tile
edge and one tool version, and a bake that differs is refused before reading; a tile baked
again must have its stored bytes, or the bake stops naming the tile. Read: change 25's "Tile
header independent of the area" and "Same header from two areas". The run's report goes
to `data/baked/grid/<area>.report.json`, since a run may write into several strips.
Alternatives considered: the release or settings in the folder name (rejected: the path is
the owner's, `data/baked/grid/<strip>/`); overwriting a tile that differs (rejected: a
difference is a fault to find, not to hide).

### A side file of sources per tile

`<i>_<j>.sources.parquet` gives per feature its layer code, index, first source's dataset
and every dataset its credited rows name. Read: the city file holds neither ids nor sources
(`bake-pipeline`, "Ids on request"), and the notice counts features per dataset (`notice_text`
in `bake.py`), so a join from tiles alone cannot recompute counts without this. Alternatives
considered: a credit column in the format (rejected: a format change for our own join; a
reader that shows a map needs only the header's credit line); counts per tile in the index
(rejected: a joined line's pieces would be counted once per tile). Size: one row per
feature, strings dictionary-encoded under zstd, a few kilobytes per tile (an estimate).

### The size warning

Printed with `citybake: warning:` to standard error for every area before the fetch's first
request and before the bake's first raw row, then the command goes on. The distortion is
the owner's formula x² / (2R²), R = 6 371 km, at the tile corner farthest east or west of
the central meridian. The estimates are per km² of a chunk's tiles for every layer but
segments and per km² of its network for segments, from Osaka's measured bake (the densest
test area; `tile-bake` gives the numbers and how they were measured). Computed with them:
Tokyo at the defaults about 0.37 GB per chunk and 74 s; an 8 × 8 chunk at Osaka's density
about 0.75 GB; Bangkok's 100 km about 0.75 GB and 89 minutes. Alternatives considered: the
owner's single figure of 8.1 MB per km² of a chunk with its margin (1.6 GB per chunk): an
upper bound when every type is read over the margin, which this design does not do; a
warning only above some size: the owner asked for the warning before fetch and bake, and
names no threshold.

### Fetch: the region, the margin and the cover

The fetch computes the area's tiles from `[tiles]` of the bake settings (`--bake-settings`,
default `bake.toml`, as `bake-terrain` already takes it), widens their rectangle by the
margin, takes its outline at points at most 100 m apart through change 24's inverse
projection, and fetches the box of those points in degrees. Computed with change 24's
figures: an edge straight in metres bends in degrees by 1.4 cm per km at Tokyo, growing with
the square of the length, so 100 m between points leaves well under a millimetre. `--margin`
overrides the margin for one fetch. One fetch per area with a margin of 6 km covers every
check (computed): 2 km point tiles of a 10 km area reach 6 km from the anchor, plus 3 km;
grid tiles reach at most one tile past the area; the 6 km check area with a 6 km margin
needs 9 km; the fetch reaches 11 km. A fetch already made from the current release counts as
done only when its box holds the new region; otherwise it stops and asks for `--force`,
since overwriting a raw folder silently would break the rule that raw files are kept. The
catalogue's current release is taken as today; no option chooses another.

### Fetch: bounded memory and rows by place

`read_type` passes the scanner's batches to a `ParquetWriter` on the work file instead of
building one table. Measured on 2026-11-25: central Bangkok's raw files take 414 MB in Arrow
memory for 100 km² (buildings 146 MB, places 140 MB), so a type of the 100 km area could
need up to about 16 GB and all types about 46 GB at that density (estimates), against
31.4 GB on the machine. DuckDB then writes each area's file with `ORDER BY` a Morton code of
the box centre, then id, and `ROW_GROUP_SIZE 16384`; DuckDB sorts beyond memory in its
spill folder (`data/duckdb/tmp`, read in `fetch.py`). The code interleaves the bits of the
centre's column and row on a fixed world grid of 2^24 × 2^24 cells (about 2.4 m of longitude
at the equator), computed in the SQL with integer shifts and masks, so any two fetches order
shared rows alike. 16 384 rows is a starting value: Tokyo's 224 624 buildings in 100 km²
put about 7 km² of dense city in one group (computed); the Bangkok run records, per chunk,
the rows read against the rows used. Alternatives considered: a key on the fetch's own box
(order would differ between fetches, which the sort by id makes harmless but debugging
harder); DuckDB's `ST_Hilbert` (needs the spatial extension, which the fetch does not load).

### Join

`citybake join` reads the index and the tiles, refuses what `tile-join` lists, and writes
the joined file with its notice, report and on request ids. Lines: pieces by key in order of
distance, joined at matching cut points, parts rebuilt at their own ends; this is change
25's test-only joiner made a module. Polygons: per layer and kind, pieces that share a
border edge are grouped by the integer coordinates of those edges and each group merged by
one union on the unit grid (change 25 measured that a union of polygons on the grid keeps
their vertices); a piece with no shared edge is copied. Vertices on former borders are kept.
Alternative considered: simplifying merged polygons again; rejected because it could move
them up to twice the tolerance from the unsimplified polygon and would make the result
depend on the tile size beyond the bound. The check compares joined polygons with the
unsimplified ones, not with a whole-polygon simplification: both lie within the tolerance of
the unsimplified polygon, so it is their common reference, and two simplified results can
only be promised within twice the tolerance of each other. Credits come from the side files;
a merged polygon is counted under the first source of its piece of smallest id, as a merged
polygon in a tile takes its first input's id (read in `layers/water.py`). The joiner holds
the whole set in memory: Tokyo's one file is 5.65 MB (measured, 2026-11-24); the 100 km set
is not joined in this change.

### The joined file's header

`tile_grid` (mode, strip, edge) and no `tile`; `extent_m` the rectangle of whole tiles;
blocks from the origin. Border edges are recognised on any tile grid line: inner border
edges are merged away by the join, so an edge left on a grid line can only be the set's
border or a real edge exactly on a grid line, the case the owner already accepted for tiles
(change 25). Alternative considered: listing the set's tiles in the header; rejected because
it grows with the set (10 000 tiles at 100 km) and the grid lines already tell the border.
A city tile's `extent_m` is its own square, which change 25 left open and change 28 uses for
terrain tiles; read: `size_figures` in `bake.py` takes the area for bytes per km² from the
header, so a tile's figures then count its own square.

### Conformance over sets

Every glued file and, per set in `data/baked/`, every tile of a set up to 100 tiles and 100
tiles drawn with a fixed seed from a larger one. Measured on 2026-11-25: five Node dumps of
`testdata/golden/buildings.city.parquet` took 0.36 s, so 10 000 tiles would take more than
12 minutes on every run, more for full tiles.

### Seam checks on real data in `pytest`

Marked `realdata`, per fetched area (the five test areas and Kobe), baked into a temporary
folder from the area's own fetch through the bake's library-level entry point, which takes
the area and the fetch folder apart:

- the 6 × 6 km area around the anchor at 1 km with margins of 3 and 6 km: equal SHA-256;
- the 4 × 4 km area around the anchor at 500 m, 1 km and 2 km, joined: equal buildings,
  points and lines, polygons within the bound; 4 km is a whole number of all three edges
  around the anchor, while 2 km tiles of the 10 km area would reach 6 km (computed);
- grid mode, the 6 km area and a diamond polygon inside it: equal tiles where both have one;
- and on every set already in `data/baked/`, the 100 km set included: every shared border
  pairs, no building twice.

"No building twice" compares buildings by geometry and columns: a building's tile is the one
holding its box centre, so the same building in two tiles can only be a fault, and no id
file is needed. Time (estimate from the bake times above): seven bakes of small areas per
area, about 3 minutes for Tokyo and about 12 minutes for all six; about 5 minutes more to
read the 100 km set's 10 000 tiles. Alternative considered: the variants baked once by a
tool and only read by `pytest`; rejected because they would go stale with every change of
the code.

### Real data again

The old raw folders move to `data/raw-before/26-tile-bake/` and the old city files to
`data/baked-before/26-tile-bake/` (`AGENTS.md`: raw files are kept, since an old release
cannot be fetched again; old baked files are kept until the owner accepts). Every area is
fetched again with `--margin 6000`, baked as a 1 km point set and joined, in the owner's
order. Change 24's terrain files stay: a 1 km set of a 10 km area joins to the extent
[−5000, −5000, 5000, 5000], which change 24's terrain files match by `system` and
`extent_m`, so the viewer draws the joined files with terrain as before. The pictures are
taken from the joined files and compared with `data/screens/accepted/24/`; the viewer is not
changed apart from reading the joined header.

### Bangkok 100 × 100 km

`data/areas-extra/bangkok-100km.toml`, beside Kobe's, so that `--all` does not fetch
11 000 km²: anchor 100.52, 13.745 (Bangkok's anchor) and `size_m = [100000, 100000]`.
Estimates (upper bounds at central density): up to 9.4 GB of raw files, 169 chunks of at
most about 0.75 GB, about 89 minutes, up to about 560 MB of tiles (change 25's estimate of
1.3 times one file at 1 km, times 100 times central Bangkok's 4.3 MB). About a fifth of the
square lies in the Gulf of Thailand (an estimate from the coast's latitude). Its set is
checked by the seam checks on stored sets; it is not joined.

### Same bytes on Windows and Linux

Tokyo's 1 km set and its joined file, baked on both systems from the same fetch:
`tools/compare_bakes.py` of change 24 compares two folders recursively, every file by
SHA-256 and the reports without their times, memory peaks and `placement_error_m`. Where
Linux runs is change 24's question: WSL is not installed on this machine, and setting it up
is a large install the owner confirms first (change 24's task 11.1); this change uses the
system the owner approved there.

## Risks / Trade-offs

- [Heights depend on more than the margin somewhere] → the reach bounds every search by
  rule; the margin, tile-size and grid checks and the shared-border check on every chunk
  border of the 100 km set measure it; if a difference stays, the chunks are stitched as
  described above.
- [Humps change the pictures] → decks over crossings rise locally instead of along their
  whole segment; the pictures are judged again against change 24's.
- [Simplification of a long line is not local] → the stretch Douglas–Peucker works on runs
  between protected vertices and can reach beyond the margin on a long line without spans or
  changes of grade; the checks found no tile whose vertices differ, and a difference would
  be named by the same checks.
- [Segment work several times that of one file] → computed at 3.2 to 4.8 times above; the
  report gives each chunk's time, and `chunk` is a setting.
- [`pytest` takes about 17 minutes more with every area fetched and the 100 km set present]
  → an estimate; the record gives the measured time.
- [A new Overture release when the areas are fetched again] → the record names the release;
  if it is not `2026-11-18.0`, sizes and pictures compared with change 24's are marked as
  from another release, and a dataset missing from the attribution table stops the bake.
- [Row groups of 16 384 rows read more than a chunk needs, or a feature with a huge box
  makes its group read by every chunk] → the Bangkok run records rows read against used.
- [The join of a large set does not fit in memory] → not attempted for the 100 km set; the
  join's peak is recorded for the six areas.
- [GEOS steps give other bytes on Linux] → the check names the first differing file and
  dump line; the owner chooses the replacement, as in changes 24 and 25.
- [Changes 24, 25 or 28 name things otherwise] → task 1.2 reconciles the deltas; the
  decisions above do not depend on the names.

## Migration Plan

1. Move the old raw folders and city files aside as above. 2. Fetch every area with
`--margin 6000`, inspect, write the named views. 3. Bake the 1 km sets and join them, shoot
and judge. 4. Bangkok 100 km. Rolling back is restoring the moved folders and the branch.
