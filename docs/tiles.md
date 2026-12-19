# Tiles

## The grid

**Tiles** (`citybake.tiles`). A tile grid (`citybake.tiles.grid.TileGrid`) is one transverse
Mercator system and a tile edge of n metres that must be a whole number N of coordinate units
(n × 1/unit, scaled as `round_half_away` scales metres; 1 000 m at 0.1 m is 10 000 units,
1 000.05 m is refused; `edge_units`). Tile (i, j) covers x from i·N inclusive to (i+1)·N
exclusive and y likewise, in units from the system's origin; i and j may be negative. Every
border so lies on the integer grid of the coordinates. In point mode the system is the area's
anchor system, and the anchor is the corner shared by four tiles. In grid mode strip k covers
longitudes [k, k + 1) for k = −180 … 179, longitude 180 counting as −180 (`strip_of`), and its
system is the anchor system at (k + 0.5°, 0°): central meridian k + 0.5°, origin on the
equator (`strip_system`); a grid tile (k, i, j) is the same square in every run, and grid mode
needs no projection of its own. A strip's tiles are whole squares of its system and reach past
its meridians; nothing is cut, joined or converted at a strip border, so a band up to one tile
wide along each border is held by both strips, each in its own coordinates (about 1.1 % of a
strip's width per side at 1 km tiles at Tokyo's latitude, computed; not measured). Strip
borders cut nothing because a meridian is a curve in both systems: cut points on it would lie
on neither integer grid, and joining across strips would have to convert vertices.

A point belongs to tile (⌊x / N⌋, ⌊y / N⌋), by integer floor division: a tile's west and south
edges are its own, its east and north edges its neighbours', and every corner belongs to one
tile. The tiles of an area are the tiles whose square's interior meets the interior of the
area's outline (DE-9IM `T********`, `tiles_of_units`), found on the outline densified as the
bake densifies, projected and rounded to units; in grid mode the outline is first cut in
degrees at the strip's two meridians (`tiles_of_outline`, `grid_tiles` per strip from west to
east), and a strip whose part holds no tile is left out (a part that rounds to a point or a
line on tile edges). A tile touching the outline only along an edge or at a corner is not among them: a
10 × 10 km area centred on its anchor has 100 tiles at 1 km (i and j from −5 to 4), where
every tile the closed outline touches would be 121, and 36 at 2 km (computed, and checked in
the tests). Every tile is baked whole: which tiles exist depends on the outline, what a tile
holds does not.

## The cut function

For a border line x = X and an edge from P to Q, the crossing's y is the exact fraction
(P_y (Q_x − P_x) + (Q_y − P_y)(X − P_x)) / (Q_x − P_x) of integers, rounded to a whole unit with
halves away from zero by integer division, and likewise with the axes swapped
(`citybake.tiles.cut.cut_points`, `divide_half_away`). The exact value does not depend on the
edge's direction, so both tiles of a border get the same point. GEOS cannot give this point: its
fixed precision rounds halves upward (measured with Shapely 2.2.0 and GEOS 3.14.1). A vertex on
the border is itself the cut point. Coordinates must lie within ±2^29 units, so every product
fits in 64 bits (`check_coordinates`). The same function cuts lines and polygon rings.

## Lines

Lines (segments, water lines, walls) come simplified, rounded and cleaned whole, and are cut
after that (`cut_lines`), so that both pieces of a cut leave the border at the same point: cut
first, each side would simplify its piece alone and leave the border at another point. The
simplification of a segment keeps the vertices of every edge crossing the lattice of `[heights]
reach_m`, so that it does not depend on which chunk bakes the line ([bake-layers.md](
bake-layers.md)). Every
crossing of a border line inside an edge is inserted; crossings of two border lines that round
to one point (a tile corner) are kept once. Each edge then belongs to the tile owning its
midpoint, taken in doubled coordinates so that it stays an integer; a stretch along a border
therefore belongs to the tile east or north of it. Consecutive edges of one tile form a piece.
An added point that ends up inside a piece (two crossings within a unit of a corner) is no cut
and is not stored. A feature whose edges all belong to one tile stays whole, all its parts in
one row, without a key; a line ending exactly on a border stays whole in the tile its edges
belong to. A cut feature becomes one row per piece, one part each, its kind and columns copied,
with:

- its key: the first 8 bytes of the SHA-256 of its Overture id in UTF-8, unsigned and
  big-endian (`line_key`, through `hashlib`);
- its distance: the position of the piece's first point along the feature before
  simplification and rounding. Each line layer gives every stored vertex that position in
  metres (`FlatGeometry.along`: the running sum of `ieeemath.norm` over the line as projected,
  span boundaries included, parts in order with nothing between them; a vertex the height
  rules insert takes the position of the vertex before it plus its distance from it). A
  piece starting at a stored vertex takes its position; one starting at a point the cut
  added takes the position of the last stored vertex before it plus the length to the point
  in whole units (√(dx² + dy²) from `ieeemath.norm` on exact integer squares) times the
  unit; in decimetres with halves away from zero, at most 2^32 − 1 (the column is unsigned
  32-bit; a longer distance stops the bake). Without positions (tests building lines
  directly) the stored vertices are the line. Summed along the stored vertices instead, a
  segment 10 to 17 km long got distances 1 dm apart in two bakes, since far outside the
  area its simplification follows heights set from a network the bake read only in part;
- its cut codes at its first and last vertex: 0 the line's own end, 1 a cut at an added point,
  2 a cut at a vertex of the line lying on the border. A flag alone could not tell an added
  point from a vertex lying on the border, and joining must remove the one and keep the other
  once.

Spans of one kind and value that overlap or meet are merged first, on every line, cut or not
(`merge_spans`), so that at most one span of each kind and value meets a vertex and pairing
spans when joining is unique. Each span goes to every piece holding a stretch of it, trimmed to
the piece (`piece_spans`); an added point never carries a span boundary, so a span across it
is split there. At a cut of code 2 every span beginning or ending exactly at that vertex is
also written in both pieces as a span of that vertex alone, so that each tile knows whether,
for example, a bridge begins at its border. An added point's height (`heights_at`) is the exact
fraction z_P + (z_Q − z_P)(X − P_x) / (Q_x − P_x) of the decimetre heights of its edge's two
ends, rounded with halves away from zero; where that gives 0 while an end of the edge is off
the ground it takes 1 or −1 (the sign of the exact height, or of the nearer end's when that is
exactly 0, 1 when both are as near), so that a cut point on the ground is one where the line
lies on the ground, and the joined line, which drops the point, loses no anchor; a vertex of
the line keeps its height; a piece whose heights are all 0 stores none. A test joins the pieces
of random lines back by key, distance and cut codes and gets every line as it was, its equal
spans merged; on Tokyo's segments, water lines and walls cut at 500 m it gives every line back
whose pieces all lie in the area's tiles (measured on the city file baked from release
`2026-11-18.0`).

## Seam anchors

For a road or rail piece's cut end whose height is not 0, the anchor beyond it comes from the
line the tiles hold (`citybake.tiles.seams`): each tile's segment rows with a cut end off the
ground become `Piece`s (`pieces_of`: key, distance, ends with their point, height, cut code and
whether the edge there is in a tunnel, length, first and last own anchor by the format's rule,
`rule_anchors`, its cut ends off the ground not ends); `resolve` joins pieces of one key and
strip at their cut points off the ground (the same point, height and code; of two, the
nearest in distance at or after the piece's own), and from each cut end walks the joined
line outward to the first anchor: a tunnel mouth at a cut point (the edge before it and the
edge after it differ) or a piece's own first or last anchor. The distance is summed along
the stored vertices in the walk's order (`ieeemath.norm` of whole differences times the
unit, in centimetres with halves away from zero), so any set of pieces holding the line
gives the same integers; the anchor's point less the cut point's; −1, 0, 0 where the walk
leaves the pieces before an anchor. A line with no anchor anywhere is anchored at its two
ends there: each cut end takes the end in its direction, and the rows of it with an end of
their own are listed (`anchorless_rows`). A walk only ever passes through pieces with a cut
end off the ground: it stops at the first vertex at height 0, and a cut point off the ground
is off the ground in both pieces. Each chunk writes its tiles with the anchors of the lines
through its own tiles (`tile_fields`, `header_changes`); the bake completes the seams after its
last chunk ([bake.md](bake.md)). A tile writes `cut_anchors` in the order of its rows and only
when it has such a cut end; a tile whose cut ends all lie on the ground keeps its bytes.

## Road graph in tiles

With the road graph, a segment's node references (each a vertex of the line and a node key)
go to every piece holding the vertex, counted from the piece's first vertex: a node on a vertex
at a cut of code 2 is the last node of one piece and the first of the other, and a point the cut
adds never holds one. When a tile's rows are in their order, its node keys become node numbers
from 0 by first appearance (rows in file order, nodes by vertex; `citybake.graph.number_nodes`);
the keys are not written, so a tile's numbers depend on its own rows only, whatever the chunks
or workers.

## Areas

Areas (water areas, green areas, land use) arrive rounded at full detail and repaired. Each ring
of a feature overlapping a tile is clipped against the tile's four border lines one after the
other (Sutherland–Hodgman) in integers (`citybake.tiles.clip.clip_ring`); every crossing comes
from the one cut function applied to the ring's own edge as it came, never to an edge an earlier
border line shortened (from the shortened edge the two tiles of a border could compute points a
unit apart), and a stretch the clip lays along a border line meets the next border line only at
the tile's corner. GEOS's own clip is not used, as its points are not those of the cut function.
A ring that leaves the tile and comes back comes out as one ring running along the border and
back; GEOS takes it apart on the unit grid (`make_valid` with the method `structure` where the
ring is invalid, then `set_precision` at grid 1, which alone failed with a topology error on
some such rings). Holes are clipped like outer rings and taken out by a difference at grid 1.
The pieces of one kind in the tile (water areas all together, green areas and land use per
kind) are merged by a union at grid 1 (`merge_pieces`, `shapely.union_all`; a coverage union
would fail on overlapping water). Clipping before merging keeps large sea polygons small. GEOS
snaps a point where two pieces cross to the grid, and one lying within half a unit of a border
line can land on it and change the stretches of the border the merged polygon covers on that
side only; a union that changes them (`border_runs` before and after), or that fails with a
GEOS error, is not used, and the pieces of that kind stay unmerged in that tile and are
counted. Each merged polygon stands for the smallest Overture id of the inputs merged into it and lists them all. Then the polygon steps
run as in the bake with every vertex on the tile's border protected (`finish_tile_polygons`):
simplify (Douglas–Peucker between protected vertices, `simplify_rings`; a ring without a
protected vertex is one closed stretch from its first vertex; a stretch between two vertices on
one border line that Douglas–Peucker reduced to its ends keeps its vertex farthest from that
line, `_keep_off_border`, so that simplification never lays an outline along the border on one
side of a seam), clean, validate with the unsimplified fallback, wind. A tile holds no piece of
zero area. An edge whose two ends lie on the same border line of its tile is that border; no
column marks it, and a real outline lying exactly on a border line is taken for the border.

Rounding to whole units still leaves two kinds of seam difference by construction: a polygon
edge crossing two border lines within half a unit of a tile corner has its crossing rounded onto
the corner, so a sliver along the border becomes a border stretch on one side only; and an
outline or hole crossing a border by less than half a unit leaves a piece of no area on the far
side, so the near side shows a border stretch of one unit that the far side lacks. On random
polygons in tiles of 2 to 10 m (the test, 9 428 shared borders) the first kind appeared 25 times
and the second not at all; on Tokyo, Osaka (1 km) and Kamikōchi (500 m) every shared border
agreed (measured on the polygons as stored in the city files baked from release `2026-11-18.0`
and simplified again in each tile).

## Buildings and points

Buildings stay whole and once, in the tile owning the centre of their bounding box (half the
sum of the extremes rounded down, as for blocks), so that a tile's buildings are exactly those
a block of the same square holds; a building may reach past its tile, and each tile reports the
largest such overhang in units (Tokyo at 1 km: 165.5 m, Osaka 278.0 m; measured on the city
files baked from release `2026-11-18.0`). Infrastructure features (code 11: points, lines and
areas) follow the same rule, whole and once, never cut or clipped, and each tile reports their
largest overhang apart (`infrastructure_overhang_m`), only when the bake has the layer. Trees,
road points and terrain points go unchanged to the tile owning their vertex.

## Tile layers and header

`citybake.tiles.tiling.cut_area` gives each tile's layers in the writer's form: one block,
index 0; features along the Morton curve of their box centre counted from the tile's corner,
ties broken by Overture id and then by distance; the four line piece columns on every line
layer (`line_key` and `piece_start_dm` null on a line that was not cut); a tile holding no
feature has no layer. Its header (`tile_header`): `unit_m`, `block_m` (the tile edge),
`system`, `extent_m` (the tile's square in metres), `box` (the smallest box in degrees holding
the tile's four corners, from the system's inverse), `block_min` [i, j], `blocks_x` 1, the
`tile` object, and the release, licence, credit line, tool and settings the caller gives; no
`area`, so a grid tile's header is the same whichever area it was baked for.

Measured on this machine with the city files baked from release `2026-11-18.0` (every layer,
polygons simplified again in each tile): Tokyo cut into 100 tiles of 1 km in 2.6 s and into
400 tiles of 500 m in 3.9 s, Osaka into 100 tiles of 1 km in 2.9 s, Kamikōchi into 400 tiles of
500 m in 0.5 s; writing Tokyo's 100 tiles with zstd at level 19 took 4.8 s more.
