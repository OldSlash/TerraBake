# Design

## Context

See proposal.md for why. What exists today, read in the code:

- `citybake.pipeline.bake` runs every layer over one map box in a fixed order: decode,
  project, place span boundaries, set segment heights on whole segments, clip at the box
  (lines by `citybake.spans.clip_line`, polygons by `shapely.intersection` with the box),
  merge (water areas all together, green areas and land use per kind, through
  `layers/water.merge_in_box`), simplify, round (`geometry.round_half_away`, halves away
  from zero), clean, validate with the unsimplified fallback, wind, assign to a block and
  sort (`citybake.blocks`: the box centre is half the sum of the extremes rounded down;
  Morton order; ties by Overture id). Lines are clipped before they are simplified.
- Segments carry spans as (kind, value, first vertex, last vertex) over the feature's
  vertices, a height per vertex in decimetres (`zs`, empty when every height is 0) and a
  one-way flag. Span boundaries are vertices placed before simplification and protected
  through it, and so is every vertex where the grade changes (`layers/segments.py`,
  `_slope_changes`), so heights are linear between kept vertices.
- The city file: one row per feature, one row group per layer and block; a layer's own
  columns are optional in the schema and null in other layers' rows, and both readers
  refuse a null in a layer's own column. The dump writes integers of 2^53 and more as
  `f64:`; the JavaScript reader turns 64-bit integers into Numbers (`readGroup` in
  `viewer/reader.js`).
- Change 24, applied before this one, gives the project's own transverse Mercator
  (forward and inverse, the same bits on every system), its central meridian and origin at
  an anchor point, every lon/lat-to-metres step of the bake through it, edges longer than
  1 km densified in degrees, the header's system fields, blocks counted from the anchor,
  `anchor` and `size_m` in area files, and the Windows/Linux byte check. This design uses
  those and does not restate them; where it names a field of change 24 it means that
  change's field, whatever its final name.

## Goals / Non-Goals

**Goals:**

- The tile rules as a library whose output for a tile depends on that tile's input
  alone and has the same bytes on every system.
- Exact seams: one integer grid per system, one cut function, one owner for every point.
- Pieces that carry everything joining needs, so that change 26 can glue tiles without
  loss.
- No change to the bake of one file per area or to its files.

**Non-Goals:**

- Feeding the library from raw data, chunks, margins and the network pass for heights
  (change 26).
- Joining code in the library; drawing; terrain.

## Decisions

### Four modules in `citybake/tiles/`

`grid.py` holds the two grids: the tile edge in units, the tile of a point, the square of
a tile, the strip of a longitude, and the tiles of an outline. `cut.py` holds the one cut
function and the line pieces with their keys, distances, cut codes, spans and heights.
`clip.py` holds the polygon path: clip, repair, merge per kind, simplify with the border
protected. `tiling.py` assigns buildings and points, orders every tile's layers for the
writer and builds the tile header fields. None reads a file or the network, as the rest of
`citybake` (read: the module docstring of `citybake.pipeline` and the stack in
`AGENTS.md`). Alternative considered: the rules inside each layer module; rejected because
one rule serves the three line layers and one the three polygon layers, and change 26 runs
them per chunk of tiles rather than per layer.

### What the library takes

Per layer, the area's features in the system's integer units, with their columns, lists
and Overture ids: lines simplified, rounded and cleaned whole, with spans and heights;
polygons rounded at full detail and repaired, unsimplified, with their kind and the rows
they credit; buildings and points finished. The order "simplify whole, then cut" is the
owner's rule and reverses today's order for lines (read: the docstring of
`layers/segments.py`): cutting first would let each side simplify its piece on its own,
and the two pieces could leave the border at different points or angles.

### The tile edge is a whole number of units

The edge in units, N = n / unit, must be an integer (10 000 for 1 km at 0.1 m); the
library checks n × (1 / unit) for an integer the way `round_half_away` scales metres (read:
its docstring; 1 / unit is an exact integer for 0.1, 0.2 and 0.25 m). Every border then
lies on an integer line, and every ownership test is an integer floor division. The
coordinates stay within the format's 32-bit columns (computed): in grid mode y reaches
about 9.3 × 10^7 units at 84° of latitude and x about ±5.8 × 10^5 units (half a strip at
the equator, 55.7 km, plus one tile of 2 km).

### Grid mode is the anchor system at (k + 0.5°, 0°)

Change 24's system has its central meridian through the anchor and its origin at the
anchor. With the anchor at longitude k + 0.5° on the equator, that is exactly strip k's
system, so grid mode needs no projection of its own, and a grid tile (k, i, j) is the
point-mode tile (i, j) of that anchor. The strip of a longitude is ⌊λ⌋, with 180 taken as
−180. Distortion, computed with k − 1 ≈ x² / 2R² and R = 6 371 km: 3.8 cm per km at a
strip's edge on the equator (x = 55.7 km), and 4.1 cm per km where a 2 km tile reaches past
the edge (x = 57.7 km), below half the 0.1 m coordinate step.

### Strip borders cut nothing

A strip's tiles are whole squares of its system; those along a border reach past the
meridian and hold every feature in their square, so a band up to one tile wide along each
border is held by both strips, each in its own coordinates. Alternative considered: clip
every feature at the border meridian so that each feature lies in one strip only. Rejected
because the meridian is a curve in both strips' systems: cut points on it lie on neither
integer grid, cannot be recognised as artificial by their coordinates, and make the edge
tiles partial squares; and nothing can be joined across a strip anyway, since that would
convert vertices (90 km from the other strip's meridian a 1 km object is about 10 cm off,
computed with the same formula). The cost is the duplicated band: at 1 km tiles about
1.1 % of a strip's width on each side at Tokyo's latitude (1 km against 90.4 km, computed),
not measured, because the measurement runs in point mode.

### The tiles of an area share area with it

A tile belongs to the area when the interior of its square meets the interior of the
area's outline (the DE-9IM pattern `T********`, Shapely on integer coordinates): the outline
is densified by change 24's rule, projected, rounded to units; in grid mode it is first cut
in degrees at the strip's two meridians, which are straight lines in degrees. Alternative
considered: every tile the closed outline touches; a 10 × 10 km area centred on its anchor
would then gain a row and a column of tiles holding nothing of it (121 tiles instead of 100
at 1 km, computed). Which tiles exist is also part of the check across systems.

### One owner for every point, in integers

A point is in tile (⌊x / N⌋, ⌊y / N⌋) with NumPy's floor division, which floors negative
values. A building is in the tile of ⌊(x_min + x_max) / 2N⌋ and likewise in y, the same
centre `blocks.box_extents` takes for blocks (read), so a tile's buildings are exactly those
a block of the same square would hold. A line stretch is owned through the midpoints of its
edges, taken in doubled coordinates so that they stay integers.

### One cut function in exact integers

For a border x = X and an edge from P to Q, the cut point's y is the exact fraction
P_y + (Q_y − P_y)(X − P_x) / (Q_x − P_x) of integers, rounded with halves away from zero by
integer division; a border y = Y is the same with the axes swapped. The exact value does not
depend on the edge's direction, so both tiles get the same point, and the products fit in
64 bits for any edge on Earth (computed: coordinate differences below 2 × 10^8 units).
Measured on 2026-11-25 with the project's Shapely 2.2.0 and GEOS 3.14.1 (`shapely.set_precision`
of points at grid 1): GEOS's fixed precision rounds halves upward, −2.5 to −2, −0.5 to 0,
0.5 to 1, 2.5 to 3, where the project's rule gives −3, −1, 1 and 3; and with integer input
exact halves occur (the edge from (0, 0) to (2, 1) crosses x = 1 at y = 0.5). A clip by
GEOS therefore cannot give the rule's cut points.

### Pieces as rows; keys; distances

A feature the grid does not cut stays whole, all its parts in one row, with no key and no
distance. A cut feature becomes one row per piece, one part each. Alternative considered:
one row per tile with the pieces as parts; rejected because each piece needs its own
distance and cut codes, and the format's columns hold one value per row.

The key is the first 8 bytes of the SHA-256 (the standard library's `hashlib`) of the
Overture id in UTF-8, unsigned and big-endian. Read: the ids in release `2026-11-18.0` are
UUID text of 36 characters (checked on Tokyo's features on 2026-11-25). Alternative
considered: the UUID's own bits; their first 64 hold a fixed version digit, and the rule
would break if ids changed form, while a hash takes any text. Computed: with 10^6 cut lines in one set the
chance that any two keys are equal is about 3 × 10^-8 (n² / 2^65), and joining also needs
the pieces to meet at their cut points. A key on every line was estimated at about +11 % of
Tokyo's file (8 random bytes do not compress; an estimate from feature counts); only cut
lines carry one (7.2 to 8.6 % of the cities' segments at 1 km, measured by assignment, see
the proposal), and the measurement gives the real cost.

The distance is the length from the feature's first vertex to the piece's first vertex
along the stored vertices, cut points included and parts in order: each edge as the square
root of dx² + dy² (exact integer squares, a correctly rounded root), added edge after edge
in line order as a running sum, times the unit, rounded to decimetres with halves away from
zero. No `hypot` (a math library function, not correctly rounded everywhere) and no NumPy
reduction (its order may depend on the CPU), as the owner's rules for equal bytes require.
Measured along the cut geometry rather than the uncut line, a distance tells a reader where
along the whole line its piece begins, for patterns such as dashes that go on across a
tile edge. 32 bits hold 429 496 km; Tokyo's longest segment is 27.7 km (measured, see the
proposal).

### Three cut codes

Joining must remove a point the cut added and keep, once, a vertex of the line that lies on
the border; a flag alone cannot tell the two apart. Each end of a piece therefore carries
0 (the line's own end), 1 (a cut at an added point) or 2 (a cut at a vertex of the line).
Computed: a vertex lies exactly on a border line with a chance of 1 in N per axis, 1 in
10 000 at 1 km tiles, so a city's hundreds of thousands of line vertices (an estimate) put
some tens on borders. Alternative considered: both ends in one column of bits; two columns
of small codes read plainly in the dump, and both are almost all zero.

### Spans at a cut: equal spans merged first, one-vertex spans at code 2

An added cut point never carries a span boundary, since boundaries are vertices of the
line (placed by `spans.place_boundaries` and protected), so every span reaching it goes on
across it and is simply split there. At a cut at a vertex of the line, a span may go on,
begin or end; without more, neither a tile alone nor the joiner can tell a bridge that
begins on the border from one that goes on across it (the edge case "a bridge span starting
exactly on an edge"). So every span with a boundary at that vertex is also written in both
pieces as a span of that vertex alone, and spans of one kind and value that overlap or meet
are merged before cutting, which leaves at most one span of each kind and value at any
vertex and makes the pairing when joining unique. With the marker each tile knows locally
whether, for example, a tunnel begins at its trench's end and a portal belongs there. Read:
both readers already accept a span whose first and last vertex are equal (they refuse only
first after last, `_check_spans` and `checkSpans`); the bake never wrote one, as `spans_of`
drops spans of no length. Alternative considered: a fourth cut code "a span boundary lies
here"; it cannot say which span when one goes on and another begins at the same vertex.

### Heights at a cut

An added point's height is the exact fraction z_P + (z_Q − z_P)(X − P_x) / (Q_x − P_x) of
the decimetre heights, rounded with halves away from zero, computed from the same crossing
as its position, so both pieces get the same value. This is exact up to the rounding,
because heights are linear between kept vertices (read: `_slope_changes`). A piece whose
heights are all 0 stores none, as the format asks.

### Areas: own clip in integers, GEOS repair and merge on the unit grid

Each ring is clipped against the tile's four border lines one after the other
(Sutherland–Hodgman) with the one cut function; a hole is clipped like an outer ring and
taken out of its clipped outer ring. A ring that leaves the tile and comes back comes out
as one ring running along the border and back. Measured on 2026-11-25 with Shapely 2.2.0
and GEOS 3.14.1 on a U-shaped ring clipped this way: `shapely.union_all` of that single
polygon returns it unchanged and invalid; `shapely.set_precision` at grid 1, `make_valid`
with the method `structure`, and a union of two or more polygons at grid 1 each return the
two proper polygons with the same vertices; and a square less a hole across its border,
taken by `shapely.difference` at grid 1, gives one valid polygon with the notch's border
points unchanged. So each clipped piece is first set on the unit grid, holes are taken out
by a difference on that grid, and the pieces of one kind are merged by a union on it. Every
input vertex is already an integer, so the grid moves none; it rounds only points where
pieces cross inside the tile, its own way (halves upward), and those are not cut points.
Then the polygon steps of `citybake.geometry` run as today, with every vertex on the tile's
border in the protected mask they already take: simplify, clean, validate with the
unsimplified fallback, wind.

Alternative considered: clip with GEOS (`shapely.intersection` with the square, as the bake
does with its box, or `clip_by_rect`) in metres before rounding, and switch to clipping in
our own integer code only if the check across systems finds a difference; that was the
owner's first order. Not chosen because it cannot meet two of the owner's other rules for
this line of work: every cut point comes from one integer function with halves away from
zero, and decisions that change a file, cuts among them, are made in integers after
rounding; the measurement above shows how GEOS's grid rounds instead. GEOS keeps the
repair, the merge and the simplification, and the check across systems decides whether they
stay.

### Border edges recognised by coordinates

No column marks an artificial edge: an edge whose two ends lie on the same border line of
its tile is the border (the owner's rule). A real shore or outline lying exactly on a
border line is then taken for the border; both its ends must lie on that integer line.

### Tile files: one block and the tile header

A tile file holds one block, index 0: the tile is already the unit of partial reading, and
blocks inside it would cost a row group header (about 95 bytes, measured, see the proposal)
per layer and block for nothing; a building larger than the tile still belongs to it, so no
whole-map block is needed. Features follow the Morton curve of their box centre counted
from the tile's corner, which keeps the coordinates `blocks.sort_order` interleaves
non-negative (read: it counts from the block's corner), ties broken by Overture id and then
by distance, since the pieces of one feature share an id. The header's `tile` object holds
mode, strip, edge, i, j and corner; the corner repeats i and j times the edge so that a
reader places a tile without arithmetic, and the readers check that it agrees. `block_m` is
the edge and `blocks_x` 1. Grid tiles must have the same bytes whichever area they were
baked for, so the header holds no `area`, and its `box` is the box of the tile's four
corners in degrees from change 24's inverse.

### Piece columns only where lines are cut; no re-bake

The four columns are written in every line layer of a tile file and nowhere else; a line
layer without them holds lines that were not cut. Alternative considered: the columns in
every city file; every area would have to be baked again and the golden segment, water and
wall dumps rewritten, for columns that would be null or 0 in every row of an area file.
Types: `line_key` unsigned 64-bit, `piece_start_dm` unsigned 32-bit, `cut_start` and
`cut_end` unsigned 8-bit. Read: hyparquet returns unsigned 64-bit columns as `BigUint64`
(`viewer/vendor/hyparquet/src/convert.js`), so the JavaScript reader keeps `line_key` as a
BigInt where it turns other big integers into Numbers. Measured on 2026-11-25 with pyarrow
26.0.1: `to_numpy` of a nullable unsigned 64-bit column holding 18351268143890333129 and a
null returns float64 and loses the key, so the Python reader takes the values and the null
mask apart. Both readers exempt `line_key` and `piece_start_dm` from the rule against nulls
in a layer's own column and check instead that the two are null together.

### The dump

The dump prints the four columns as `attr` lines like any other layer column; `line_key` is
written in decimal at any size (Python's `int`, JavaScript's `BigInt.toString()`), which
keeps it exact where the `f64:` notation would not.

### Golden files

Three golden tile files with hand-written dumps: `tile_point` and `tile_grid` written by the
writer, covering every case the format spec lists, and `tile_handmade` assembled by
`tests/handmade_parquet.py`, which learns optional INT32 and INT64 columns with definition
levels and the unsigned logical types (read: its docstring says it writes only required
INT32 columns and lists). The damaged variants every golden file gets are derived for them
too.

### The measurement

`experiments/tile-bench/bench.py <area>... | --all [--areas-dir <dir>]` reads
`data/baked/<area>.city.parquet` with `citymap.read_city` and the area's id list, rebuilds
the library's inputs from the stored features (lines as stored, already simplified whole;
polygons as stored, clipped and simplified again in each tile; buildings and points as
stored), cuts the area in point mode from its anchor at 500 m, 1 km and 2 km, writes every
tile with `citymap.city_bytes` into `data/tile-bench/<area>/<edge>/<i>_<j>.city.parquet`, and
writes `data/tile-bench/<area>/results.json`. Per edge it records: tiles and empty tiles;
bytes per layer (the sum of the header's row group lengths) and in total (file sizes),
against the one file; pieces per line layer and the share of lines cut; buildings reaching
past their tile and the largest overhang; the bytes of the four piece columns (from the
column chunk sizes); the time to cut and to write against the time to write the one file;
and the machine, Python version, commit and the input files' SHA-256. A tile's header is
the area file's with the tile fields (credits per tile come with change 26). Taken from the
baked files because the bake from raw data in tiles is change 26; the baked files give each
area's real features in its anchor system, so the sizes are those of real tiles, the
polygons simplified once more. Alternative considered: keep the earlier estimate by
assignment; it includes no cut, key or code.

### Same bytes on Windows and Linux

The check runs as change 24 sets it up: `pytest` on Linux (the golden tile files are
compared byte for byte there too) and the measurement of one area, Tokyo, at all three
edges from the same input bytes, comparing the SHA-256 of every tile with Windows'. A
difference is traced to its step (tiles of the outline, cut, repair, merge, simplification,
writer). The cut is integer code; if a GEOS step differs, the owner is asked how to replace
it before anything else is changed.

## Risks / Trade-offs

- [GEOS's repair, merge or simplification gives other bytes on Linux] → the check across
  systems finds it; the step is named in `acceptance.md` and the owner chooses its
  replacement.
- [A real shore or outline lies exactly on a border line and is taken for the border] →
  both ends of the edge must lie on that integer line; accepted, as the owner ruled.
- [Two crossings near a corner round to one point] → the stretch between them has no
  length and is dropped; the pieces on either side meet at that point, and their heights
  there may differ by the grade over less than 0.15 m (computed: the two exact crossings lie
  within a unit's diagonal).
- [A U-shaped ring whose run along the border the grid does not split] → fixtures for it;
  the validation step's fallback and its count catch what slips through.
- [The band along strip borders stored twice] → about 1 % of a strip's width per side at
  1 km tiles (an estimate above); not measured in this change.
- [Polygons in the measurement are simplified twice] → sizes may be a little smaller than
  change 26's; change 26 measures its own tiles.
- [Change 24's fields and functions differ from what this design assumes] → task 1.2
  reconciles this change's deltas with the specs as changes 23 and 24 leave them.
