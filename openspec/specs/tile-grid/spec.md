# tile-grid Specification

## Purpose

Defines the two tile grids, which tile owns each point and feature, and the rules per layer
that turn an area's baked features into tiles that meet exactly at their edges and can be
joined back.

## Requirements

### Requirement: Tile edge in whole units

The tile edge SHALL be given in metres and SHALL be a whole number of coordinate units;
any other edge SHALL be refused before anything is cut, so that every tile border lies on
the integer grid of the file's coordinates.

#### Scenario: Edge of 1 000 m

- **WHEN** tiles of 1 000 m are asked for with a coordinate unit of 0.1 m
- **THEN** a tile spans 10 000 units on each side

#### Scenario: Edge that is not whole

- **WHEN** tiles of 1 000.05 m are asked for with a coordinate unit of 0.1 m
- **THEN** the library refuses with its error, naming the edge and the unit

### Requirement: Tiles of an anchor point

In point mode, tile (i, j) of edge n SHALL cover x from i·n inclusive to (i+1)·n exclusive
and y from j·n inclusive to (j+1)·n exclusive in the anchor's transverse Mercator system,
x east and y north in metres from the anchor. i and j SHALL be integers and MAY be
negative; the anchor is the corner shared by four tiles.

#### Scenario: Anchor at a corner

- **WHEN** the anchor itself and a point one unit west and one unit south of it are
  assigned to tiles
- **THEN** the anchor lies in tile (0, 0) and the other point in tile (−1, −1)

### Requirement: Tiles of the world grid

In grid mode, strip k SHALL cover longitudes from k inclusive to k + 1 exclusive, for k
from −180 to 179, longitude 180 counting as −180. Its system SHALL be the transverse
Mercator with central meridian k + 0.5° and origin on the equator on that meridian, and
tile (k, i, j) SHALL be the square of edge n at (i, j) in that system, as in point mode.

#### Scenario: Longitude on a strip border

- **WHEN** points at longitude 139.0° E and 138.9999999° E are assigned
- **THEN** the first lies in strip 139 and the second in strip 138

#### Scenario: Longitude 180

- **WHEN** a point at longitude 180.0 is assigned
- **THEN** it lies in strip −180

#### Scenario: South of the equator

- **WHEN** a point at 33.87° S, 151.21° E is assigned
- **THEN** it lies in strip 151, its y is negative and so is its tile's j

#### Scenario: Same tile from two areas

- **WHEN** the same tile of strip 139 is computed while tiling two different areas that
  both overlap it
- **THEN** both give the same square in the same system

### Requirement: Strip borders cut nothing

A tile of strip k SHALL be a whole square of strip k's system even where it reaches past
longitude k or k + 1, and SHALL hold every feature in its square, so that land along a
strip border is held by tiles of both strips, each in its own system. Nothing SHALL be
cut, joined or converted between systems at a strip border.

#### Scenario: Building across a strip border

- **WHEN** an area covers both sides of 140° E and a building's bounding-box centre lies
  30 m west of that meridian
- **THEN** the building is in one tile of strip 139 and in one tile of strip 140, each
  time in that strip's own coordinates

#### Scenario: Road across a strip border

- **WHEN** a road crosses 140° E
- **THEN** in each strip it is cut only at the edges of that strip's tiles, and no piece
  ends at the meridian

### Requirement: Tiles of an area

The tiles of an area SHALL be every tile whose square shares more than an edge or a corner
with the area's outline, found on the outline rounded to units; in grid mode they SHALL be
found per strip from the part of the outline inside the strip's longitudes. Every tile
SHALL be baked whole: its content does not depend on the outline.

#### Scenario: 10 km box in 1 km tiles

- **WHEN** an area of 10 × 10 km centred on its anchor is tiled at 1 000 m
- **THEN** its tiles have i and j from −5 to 4, 100 tiles

#### Scenario: 10 km box in 2 km tiles

- **WHEN** the same area is tiled at 2 000 m
- **THEN** its tiles have i and j from −3 to 2, 36 tiles

#### Scenario: Contact along an edge only

- **WHEN** a tile's square touches the outline only along its edge
- **THEN** it is not a tile of the area

#### Scenario: Area across a strip border

- **WHEN** an area spans from 139.9° E to 140.1° E
- **THEN** it has tiles in strip 139 and tiles in strip 140

### Requirement: One owner for every point

A point SHALL belong to the tile (⌊x / N⌋, ⌊y / N⌋), with N the tile edge in units,
computed in integers: a tile's west and south edges belong to it, its east and north edges
to its neighbours, and every corner to exactly one tile.

#### Scenario: Crossing on an east edge

- **WHEN** a road crossing lies exactly on the border between tiles (2, 0) and (3, 0)
- **THEN** it is in tile (3, 0) only

#### Scenario: Tree on a corner

- **WHEN** a tree lies exactly on the corner shared by tiles (−1, −1), (0, −1), (−1, 0)
  and (0, 0)
- **THEN** it is in tile (0, 0) only

### Requirement: Points in the tile that owns them

Road points, trees and terrain points SHALL each go, unchanged, to the one tile that owns
their vertex.

#### Scenario: Every point once

- **WHEN** an area's road points, trees and terrain points are tiled
- **THEN** each appears in exactly one tile, at its own coordinates

### Requirement: Buildings whole by the centre of their box

A building SHALL be stored whole and once, in the tile that owns the centre of its
bounding box, computed in integers as half the sum of its extremes rounded down, as for
blocks. It MAY reach past the tile.

#### Scenario: MultiPolygon building with parts in two tiles

- **WHEN** a building of two outer rings has one ring in tile (0, 0) and one in tile
  (1, 0), and the centre of its whole bounding box lies in tile (1, 0)
- **THEN** tile (1, 0) holds the whole building with both rings and tile (0, 0) holds
  nothing of it

#### Scenario: Centre on a west edge

- **WHEN** a building's box centre lies exactly on the west edge of tile (1, 0)
- **THEN** the building is in tile (1, 0)

### Requirement: Largest overhang reported

For every tile the library SHALL report, in units, the largest distance by which any of
its buildings reaches past the tile's square, and 0 when none does.

#### Scenario: Overhang to the east

- **WHEN** a tile's buildings reach past its east edge by 120 units at most and past no
  other edge
- **THEN** the tile's overhang is 120

### Requirement: One cut function

Every point where a line or a polygon ring crosses a tile border SHALL come from one
function of the crossing edge's two integer ends: the exact crossing, rounded to the unit
grid with halves away from zero, the same whichever end the edge starts from. A vertex
lying on the border SHALL itself be the cut point.

#### Scenario: Halfway crossing

- **WHEN** the edge from (0, 0) to (2, 1) and the edge from (2, 1) to (0, 0) are cut at
  x = 1
- **THEN** both give the cut point (1, 1)

#### Scenario: Negative halfway crossing

- **WHEN** the edge from (−2, 0) to (0, −1) is cut at x = −1, from either end
- **THEN** the cut point is (−1, −1)

#### Scenario: Vertex on the border

- **WHEN** a vertex of a line lies exactly on the border x = 10 000
- **THEN** that vertex is the cut point and no point is added

### Requirement: Lines simplified whole before cutting

Segments, water lines and walls SHALL be simplified, rounded and cleaned as whole lines
before they are cut at tile borders.

#### Scenario: Same end on both sides

- **WHEN** a road crossing a border is cut
- **THEN** the last vertex of its piece on one side equals the first vertex of its piece
  on the other, and every other vertex of both pieces is a vertex of the whole line

### Requirement: Line pieces

A line SHALL be cut at every crossing of a tile border. Each stretch between cuts SHALL
belong to the tile owning the midpoints of its edges, so that a stretch along a border
belongs to the tile east or north of it; a stretch of no length after rounding SHALL be
dropped. A feature the grid does not cut SHALL stay whole; a cut feature SHALL become one
row per piece, one part each, with its kind and columns.

#### Scenario: Line through a tile corner

- **WHEN** a line passes exactly through the corner shared by four tiles, from the
  south-west tile to the north-east one
- **THEN** it becomes two pieces meeting at the corner, one in each of those two tiles, and
  the other two tiles hold nothing of it

#### Scenario: Line along an edge

- **WHEN** a line runs for 300 m exactly along the border between tiles (0, 0) and (1, 0)
- **THEN** that stretch is in tile (1, 0)

#### Scenario: Switchback

- **WHEN** a path crosses the border between two tiles five times
- **THEN** it becomes six pieces, three in each tile, all with the same key

#### Scenario: Line inside one tile

- **WHEN** a line lies wholly inside one tile
- **THEN** it is written once, whole, with all its parts, and with no key

### Requirement: Keys and distances of pieces

Each piece of a cut feature SHALL carry the feature's key, the first 8 bytes of the
SHA-256 of its Overture id in UTF-8 read as an unsigned big-endian integer, and its
distance as "Distance along the unsimplified line" gives it, in decimetres with halves away
from zero. An uncut feature SHALL carry neither key nor distance.

#### Scenario: Key from the id

- **WHEN** a road with the id `0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d` is cut
- **THEN** every piece of it carries the key 4099652992400148496

#### Scenario: Distances in order

- **WHEN** a straight road from x = 500 m to x = 3 000 m is cut by tiles of 1 000 m
- **THEN** its three pieces carry the distances 0, 5 000 and 15 000 decimetres

#### Scenario: Uncut line

- **WHEN** a line is not cut
- **THEN** it carries no key and no distance

### Requirement: Cut ends

Each piece SHALL state for its first and for its last vertex what ends there: 0 the
line's own end, 1 a cut at a point the cut added inside an edge, 2 a cut at a vertex of
the line lying on the border. A cut end means that the line goes on in the neighbouring
tile, so no abutment, portal or end face belongs there.

#### Scenario: Cut inside an edge

- **WHEN** a border crosses a road between two of its vertices
- **THEN** the piece before the border ends with code 1 and the piece after it starts with
  code 1

#### Scenario: Cut at a vertex on the border

- **WHEN** a road has a vertex exactly on a border and goes on across it
- **THEN** the piece before ends with code 2 and the piece after starts with code 2

#### Scenario: Line ending on a border

- **WHEN** a road ends at a vertex that lies on a border
- **THEN** its last piece ends with code 0

### Requirement: Spans at a cut

Spans of one kind and value that overlap or meet on a line SHALL first be merged into one.
A span SHALL go to every piece holding a stretch of it, trimmed to that piece. At a cut at
a vertex of the line, every span beginning or ending exactly at that vertex SHALL also be
written in both pieces as a span of that vertex alone.

#### Scenario: Bridge span starting exactly on an edge

- **WHEN** a bridge span begins at a vertex of a road lying on the border between tiles
  (0, 0) and (1, 0), and the bridge lies in tile (1, 0)
- **THEN** the piece in (1, 0) holds the bridge from its first vertex and a bridge span of
  its first vertex alone, the piece in (0, 0) holds a bridge span of its last vertex alone
  and no bridge stretch, and both cut ends are code 2

#### Scenario: Span across a cut inside an edge

- **WHEN** a tunnel span covers an edge that a border crosses
- **THEN** the tunnel becomes a span ending at the added point and a span beginning at it,
  and neither piece holds a span of one vertex

#### Scenario: Two equal spans meeting

- **WHEN** a segment holds two order spans of value 1, over vertices 0 to 5 and 5 to 9
- **THEN** its pieces hold one order span over the stretch from vertex 0 to vertex 9,
  trimmed to each piece

### Requirement: Heights at a cut

An added cut point SHALL take the height interpolated between its edge's two ends at the
exact crossing, in decimetres with halves away from zero; where that gives 0 and an end of
the edge is not at height 0, it SHALL take 1 or −1, the sign of the interpolated height, or
of the nearer end's when that height is exactly 0 (1 when both ends are as near). A vertex
of the line SHALL keep its height. A piece whose heights are all 0 SHALL store none.

#### Scenario: Deck across a border

- **WHEN** an edge running from a height of 50 dm to 70 dm is crossed by a border a
  quarter of the way along
- **THEN** the added point has the height 55 dm in both pieces

#### Scenario: Line leaving the ground at a border

- **WHEN** an edge running from a height of 0 to 120 dm is crossed by a border 0.2 % of the
  way along, where the interpolated height is 0.24 dm
- **THEN** the added point has the height 1 dm in both pieces, and both cut ends need an
  anchor

#### Scenario: Ramp ending before a border

- **WHEN** every vertex of a road's piece in one tile lies on the ground
- **THEN** that piece stores no heights, while the piece in the next tile keeps its own

### Requirement: Areas clipped to the tile

Water areas, green areas and land use SHALL be clipped to every tile they overlap, in
integers, with every cut point from the one cut function, and each clipped piece SHALL be
made valid on the unit grid. A tile SHALL hold no piece of zero area.

#### Scenario: Polygon covering a whole tile

- **WHEN** a forest covers a tile completely
- **THEN** the tile holds one forest polygon whose ring is the tile's four corners

#### Scenario: Ring touching an edge at one vertex

- **WHEN** a pond lies in tile (0, 0) and touches its east edge at one vertex
- **THEN** tile (0, 0) holds the pond with that vertex, and tile (1, 0) holds nothing of
  it

#### Scenario: Hole across an edge

- **WHEN** a hole of a park crosses the border between two tiles
- **THEN** each tile holds the park with a notch open to the border, and the notch's two
  border points are the same in both tiles

#### Scenario: Polygon leaving and coming back

- **WHEN** a U-shaped lake leaves a tile and comes back into it
- **THEN** the tile holds two separate polygons and no edge that runs along the border and
  back

### Requirement: Areas merged per kind and simplified in the tile

The pieces in one tile SHALL be merged per kind (water areas all together, green areas and
land use per kind) and then simplified with the layer's tolerance, cleaned, validated with
the unsimplified fallback and wound like every polygon, never removing a vertex on the
tile's border.

#### Scenario: Two lakes meeting

- **WHEN** two water polygons that share an edge lie in one tile
- **THEN** the tile holds one water polygon

#### Scenario: Border points kept

- **WHEN** a lake crosses a border at points that simplification would otherwise remove
- **THEN** the pieces in both tiles keep those points

### Requirement: Border edges are artificial

An edge of a polygon in a tile whose two ends lie on the same border line of the tile
SHALL be the tile's border and SHALL NOT stand for a shore, an outline or a wall; within
one system it SHALL be recognised from the coordinates, the tile's corner and its edge
alone.

#### Scenario: Lake cut by a border

- **WHEN** a lake crosses the border x = 10 000 between two tiles
- **THEN** its piece in each tile has its edges along the border with both ends at
  x = 10 000, and a reader finds them without any column for it

### Requirement: Seams agree from both sides

For every border two tiles share, the line pieces ending on it from one side SHALL start
on it from the other at the same points with the same keys, and the polygons of each kind
SHALL meet the border at the same points from both sides.

#### Scenario: Every edge case at once

- **WHEN** a synthetic area holding every edge case of this specification is cut in point
  mode and in grid mode
- **THEN** every border shared by two of its tiles passes this comparison

### Requirement: Pieces carry what joining needs

Joining the pieces of a cut feature by key, distance and cut ends, removing the points the
cut added and merging the spans the cut split, SHALL give back the feature as it was
before cutting, its equal spans merged: the same vertices, spans and heights.

#### Scenario: Round trip on random lines

- **WHEN** random lines with spans and heights, on fixed seeds, are cut on random grids
  and joined back by a test
- **THEN** every feature equals its form before cutting

### Requirement: Tiles ready for the writer

For each tile the library SHALL give every layer in the writer's form: every feature in
block 0, in the order of the Morton curve of its box centre counted from the tile's corner,
ties broken by Overture id and then by distance, the line piece columns on every line
layer; and the tile's header fields. A tile of the area that holds no feature SHALL be
given with no layer.

#### Scenario: Same tile twice

- **WHEN** a tile is cut and written twice from the same input
- **THEN** the two files are byte-identical

#### Scenario: Empty tile

- **WHEN** a tile of the area holds no feature
- **THEN** the library gives it with its header and no layer

### Requirement: Same tiles on every system

Tiles written on Windows and on Linux from the same input SHALL be byte-identical. The
check SHALL compare the SHA-256 of every golden tile file and of every tile of one
measured area at 500 m, 1 km and 2 km.

#### Scenario: Hashes compared

- **WHEN** the check runs on both systems
- **THEN** every hash is equal, and any difference fails the change

### Requirement: Distance along the unsimplified line

A piece's distance SHALL be the position of its first point along the feature before
simplification and rounding, summed edge by edge from the first vertex, parts in order with
nothing between them: a stored vertex's own position, or for a point the cut added the
position of the last stored vertex before it plus the length to the point in whole units.
Without positions from the layer, the stored vertices are the line.

#### Scenario: Distance of a simplified line

- **WHEN** a road with a wiggle of 0.5 m before x = 1 000 m is simplified to a straight
  line and cut at x = 1 000 m by tiles of 1 000 m
- **THEN** the second piece's distance is the wiggled line's length up to the last stored
  vertex before the cut plus the straight length from it, not the simplified line's length

#### Scenario: Far end simplified otherwise

- **WHEN** the same long line is baked twice with different vertices kept 10 km from a
  tile, and the same stored vertices around the tile
- **THEN** its pieces in that tile carry the same distances

### Requirement: Nodes at a cut

A node SHALL go to every piece that holds its vertex, its vertex index counted from the
piece's first vertex. A node on a vertex of the line where a border cuts it SHALL be in
both pieces, as the last node of one and the first of the other. A point a cut adds SHALL
never be a node.

#### Scenario: Node on a border vertex

- **WHEN** a road has a connector on a vertex lying on the border between tiles (0, 0) and
  (1, 0)
- **THEN** its piece in (0, 0) holds that node on its last vertex, its piece in (1, 0) holds
  it on its first vertex, both cut ends are code 2, and both tiles give it the same x, y
  and height

#### Scenario: Border inside an edge

- **WHEN** a border crosses an edge between two nodes of a road
- **THEN** each piece holds the node on its side and none on the added point

### Requirement: Node numbers per tile

Each tile file SHALL number its own nodes from 0 in the order they first appear in it,
whatever the chunk, the number of workers or the other tiles of the bake.

#### Scenario: Same tile from two bakes

- **WHEN** one grid tile is baked for two areas whose chunks differ
- **THEN** both tile files have the same node numbers and the same bytes

### Requirement: Anchors at a cut

For every cut end that needs an anchor, the bake SHALL write into the tile's `cut_anchors`
the nearest ground anchor of its line at or beyond the cut, the line being the one the tiles
in the output folder hold once the bake's tiles are in place (`city-file-format`, "Ground
anchors of a road or rail line"), and SHALL list in `anchorless_rows` the rows of lines
without a ground anchor that have an end of their own.

#### Scenario: Deck across three tiles

- **WHEN** a deck lands on the ground in tile (0, 0) and in tile (2, 0) and crosses tile
  (1, 0) without touching the ground
- **THEN** the piece in (1, 0) holds two anchors, at the landing in (0, 0) and the landing in
  (2, 0), and the pieces in (0, 0) and (2, 0) hold one each, the other landing

#### Scenario: Ramp leaving the area

- **WHEN** a ramp of an edge tile is cut off the ground at the area's border and lands
  1.2 km outside the area, where no tile is baked
- **THEN** the edge tile's piece holds −1, 0, 0 for that end

#### Scenario: Neighbour baked later

- **WHEN** that ramp's tile lies in a grid strip, and an area holding the tiles where the
  ramp lands is baked into the same strip folder afterwards
- **THEN** the edge tile's piece holds the landing as its anchor, and only the header of the
  edge tile has changed

### Requirement: Anchors from the baked tiles only

The anchors of a tile SHALL depend only on the tiles in the output folder: not on the chunk
size, the margin, the number of workers, or the order in which areas were baked into a strip.

#### Scenario: Deck across a chunk border

- **WHEN** a deck crosses the border between two chunks and lands 3 km beyond it
- **THEN** the cut ends of its pieces in the first chunk hold that landing, and Tokyo baked
  in one chunk and in four gives every tile the same bytes

### Requirement: Infrastructure whole by the centre of its box

An infrastructure feature, point, line or area, SHALL be stored whole and once, in the tile
that owns the centre of its bounding box, computed as for buildings; it SHALL NOT be cut or
clipped at a tile border and MAY reach past the tile. Each tile SHALL record the largest
such overhang of its infrastructure as it does for its buildings.

#### Scenario: Power line across tiles

- **WHEN** a power line runs across three tiles
- **THEN** it is stored once, whole, in the tile owning the centre of its box, and that
  tile's overhang covers it
