# Geometry

Every layer turns its raw rows into whole features in whole units of the tile grid's system;
the tiles then cut, clip and place them ([tiles.md](tiles.md)). Layers clip nothing to the
area or to a tile, since a tile's content must depend on its square alone
([bake.md](bake.md)). The steps (`native/geometry.rs`, `native/raw.rs`) run in a fixed
order: decode, densify, project, place span boundaries and
set heights (segments only), filter, repair (polygons), simplify, round, clean, validate with an
unsimplified fallback, wind. The order is fixed because anything placed after rounding or
simplifying would move, and because rounding can break rings, so validation comes after it.

1. **Decode** the WKB (`native/planar.rs`, the ISO and the extended forms; Z and M values
   are skipped).
2. **Densify**: an edge whose ellipsoid length (`distance` of `native/geometry.rs`, on our
   own math) exceeds 1 000 m is divided, in degrees, into the fewest equal pieces
   no longer than 1 000 m, the new vertices interpolated linearly in longitude and latitude
   (`dense`; it passes over every
   geometry whose bounding box spans less than 1 000 / 111 700 degrees, summed over both
   axes, since it cannot hold such an edge). Overture's edges are straight in degrees;
   projected, a long edge bends (computed for Tokyo: 1.4 cm over 1 km, 8.8 to 9.4 cm over
   2.5 km, 1.4 to 1.5 m over 10 km). Simplification removes the new vertices again where the
   bend stays within the layer's tolerance.
3. **Project** with the transverse Mercator of the tile grid (`native/grid.rs`): in point
   mode the system of the area's anchor, in grid mode the system of the strip
   ([tiles.md](tiles.md)). It is EPSG method 9807 on WGS84 in Krüger's fourth-order series
   (the JHS formulas of IOGP Guidance Note 7-2), central meridian and natural origin at the
   system's anchor, scale 1, no false easting or northing; x is the easting and y the
   northing from the anchor, negative west and south of it. The series stays within 0.3 µm
   per metre of the ellipsoid in the 10 km areas, and one system serves every area and tile
   of a grid; a plane at the centre of an area's box would stretch up to 71 mm per 100 m at
   the north edge of Boston's box (computed against `geographiclib`) and give every area a
   grid of its own. The tile grid (`Grid` of `native/grid.rs`) holds the system and the tile
   edge; the rectangle of a run of tiles in metres comes from `Grid::extent`, and an area
   given by `size_m` becomes the ring of that rectangle around its anchor (`grids`). The
   inverse iterates the latitude a fixed
   eight times. Every sine, cosine, arctangent, inverse hyperbolic function, logarithm and
   exponent on the way comes from `native/math.rs` (see below), so the vertices are the
   same on every system.
   The projection holds on this side of the globe only: about 90° of longitude from the central
   meridian, near the equator, the series throws a point out of the range of the cut or folds the
   plane, and what lies farther than 90° comes back towards the anchor. A few features of the
   data have parts all round the globe (nature reserves of island groups), and every place within
   their box reads them. A part of a polygon with every point more than 60° of a great circle or
   90° of longitude from the central meridian, and all on one side of it, is therefore left out
   before it is projected (`beyond` of `native/geometry.rs`); a feature with no other part counts
   as outside the tiles. Across the 180th meridian a part is as near as it is on the globe. Lines
   are projected whole: the data gives them in one part, the longest seen 70° of longitude long.
4. **Filter** by rules that need metres, in each layer: a building's area on its whole
   projected footprint; a segment whose box lies more than 1 m outside the chunk's tiles is
   part of the height network only ([bake-layers.md](bake-layers.md)).
5. **Repair**: a polygon that is not valid is rebuilt in metres (`planar::repair`, an
   overlay of the `i_overlay` crate): each shell filled under the non-zero rule, so that a
   shell that overlaps itself keeps every part it winds around, less the union of its holes,
   parts without area dropped, then the union of the polygons; the area layers and the
   infrastructure layer's areas. A building is never repaired. Valid (`planar::valid`, in
   the sense of the simple features standard, edges compared along a sweep in x with exact
   orientations) means: every ring of three distinct points or more and simple (no crossing,
   no touching itself, no spike), the rings of a polygon and different polygons meeting at
   points only, every hole inside its shell and outside the other holes, no polygon inside
   another outside its holes.
6. **Simplify** with the layer's tolerance from `bake.toml` (Douglas–Peucker, without
   topology preservation; rings through `geo`'s `SimplifyIdx`), by the form of the layer:
   - lines of water lines, walls and infrastructure: each part whole; the indices of the
     vertices kept give each its position along the line before simplification;
   - segments: only the stretches between protected vertices, so that no protected vertex
     (span boundary, grade change, node) is removed ([bake-layers.md](bake-layers.md));
   - buildings and infrastructure areas: each polygon whole, through `geo`'s `Simplify`; a
     polygon the simplification leaves invalid is repaired as a buffer of zero distance
     repairs it (`planar::repair_turned`): of a shell that crosses itself, the loops that
     turn the way the shell mostly turns are kept and those turning the other way dropped
     (the turn of a shell whose loops cancel is the turn at its highest point), its holes
     subtracted; a building part that comes out as more than one polygon is left out of the
     simplified form;
   - water areas, green areas and land use: not here. They are rounded at full detail, and
     each tile simplifies its clipped pieces with its border kept ([tiles.md](tiles.md)).
7. **Round** to the coordinate unit, halves away from zero (`quant` of `native/grid.rs`): the metres
   are multiplied by 1/unit (an exact integer for 0.1, 0.2 and 0.25 m) and rounded
   explicitly, halves never to the even neighbour.
8. **Clean** (`clean` of `native/geometry.rs`), in passes until nothing changes: first repeated vertices
   go (on a line also a vertex equal to the next one, so that no edge of no length stays
   beside a protected end); when there are none, vertices on a straight line go, tested
   exactly on the integer cross product: on a ring whether the ring runs on or turns back (a
   spike), only on rings of more than three vertices; on a line only where it runs straight
   on, never an end. A pass never removes two neighbours and never a protected vertex. The
   closing vertex of a ring is not kept.
9. **Validate** each ring (in `rings_at` of `native/geometry.rs`): at least three distinct vertices, a non-zero area
   (exact, in integers) and simple (`planar::valid_ring` on the rounded ring: no edge meets
   another but its neighbours at their shared vertex). A
   polygon is valid when every ring is, it has an outer ring and its simplified form lost no
   part; a line when at least one part keeps two distinct vertices (the failed parts are left
   out). A feature whose simplified form fails is taken unsimplified, rounded and cleaned; if
   that fails too it is dropped and counted under "invalid geometry". A segment takes the
   form that keeps more of its parts, and one with no part left is dropped as "no length
   after rounding". The polygons of the area layers, unsimplified (`Areas::add`), drop a
   ring of fewer than three vertices or no area, an outer ring taking its holes with it, and
   a feature with no outer ring left; their rings may still touch or cross themselves, since
   each tile's clip makes every piece valid on the unit grid.
10. **Wind** (in `rings_at`): outer rings counter-clockwise, holes clockwise, in the x-east,
    y-north frame, a ring that runs wrong reversed with its first vertex kept in place; each
    ring also carries its role (0 outer, 1 hole). A MultiPolygon stays one feature with
    several outer rings. Buildings and infrastructure areas are wound here, the area layers
    by the polygon steps of each tile.
11. **Blocks and order** (`native/join.rs`, used by the join for the joined file, and for
    the Morton code by the tiles): blocks are squares of the block edge B counted from the
    origin of the file's system; a feature belongs to the block of column ⌊x / B⌋ and row
    ⌊y / B⌋ of the centre of its bounding box (half the sum of its extremes, rounded down),
    clamped to the grid where rounding put the centre just past the extent's edge. A feature
    wider or taller than a block, and every feature of a layer the format keeps whole
    (terrain points), goes into the block of the whole map, index −1 (`city` of
    `native/join.rs`). The grid starts at the block of the extent's south-west corner
    (`block_min`) and counts the blocks the extent touches; a block's index is
    (r − r₀) · `blocks_x` + (c − c₀). Blocks follow the Morton curve of (c − c₀, r − r₀), the
    whole-map block last; inside a block features follow the Morton curve of their centre's
    offset from the block's corner (from the grid's corner in the whole-map block), ties
    broken by the row's place in the tiles read; in a tile the rows follow the Morton curve
    from the tile's corner, ties broken by the Overture id and then the distance (`sort` of
    `native/model.rs`). The Morton code (`morton`) interleaves the bits
    of two non-negative 32-bit integers, x in the even bits. A 10 km area around its anchor
    spans six columns of 2 km blocks, the outer ones half wide.

The output is one row per feature (`Row` of `reader/src/lib.rs`): its parts, each with its
role and its integer x and y in units from the system's origin; the drops by reason and the
features kept unsimplified go to the chunk's figures, and for lines the position of every
kept vertex along its line before simplification and rounding comes from `finish` of
`native/lines.rs`.

**Our own math** (`native/math.rs`). Every transcendental step on the way to a file uses
it, so that the same bytes come out on every system. IEEE 754 fixes the result of addition,
subtraction, multiplication, division and square root; the library functions `sin`, `tan`,
`asinh`, `powf` or `hypot` come from the C library and may differ in the last bit between
systems. The module gives `sincos`, `atan`, `asin`, `sinhcosh`, `tanh`, `asinh` and
`atanh`, with `exp`, `log` and `log1p` inside it, from those five operations, `floor`,
`abs`, `copysign` and the bits of a double only, with fixed argument reduction (sine and
cosine by multiples of π/2 split in three parts, the arctangent by four fixed points of
[0, 1] with the ratio turned over above 1, the exponent by multiples of ln 2 split in two
and its power of two built from the bits, the logarithm with its exponent and mantissa
taken from the bits and the series of atanh((m − 1)/(m + 1))), polynomials by Horner's
rule with decimal literals, and no reordered reductions; √(x² + y²) is `len` of
`native/grid.rs`, on the square root alone. The tests (`devkit/tests/numbers.rs`) check the
functions and the projection on recorded values. `geographiclib-rs` is the reference of
those tests and of the inspection's connector figures (`native/figures.rs`); it measures,
and reaches no map file.
