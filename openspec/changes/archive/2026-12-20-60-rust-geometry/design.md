# Design

## Context

Read on the tree of `feature/python-to-rust` (this machine):

- GEOS is called in ten modules of `native/`: polygon repair (`make_valid`, in clipping with
  the structure method and collapsed parts dropped), union and difference on a grid of one
  unit (`unary_union_prec(1.)`, `difference_prec`, `set_precision(1., ValidOutput)`),
  intersections with rectangles (tiles, boxes), the tile test DE-9IM `T********`, `covers`
  and `intersects` (areas, world cells), a buffer of 5 m with 8 segments a quarter (report
  figures), Douglas–Peucker simplification of polygons and lines, areas, lengths,
  distances, and the intersection of two edges for deck crossings.
- `geo` 0.33.1 (MIT OR Apache-2.0) is in the local registry; its dependencies are fetched
  once from crates.io, with the owner's consent. `i_overlay` (MIT) is taken at the version
  `geo` 0.33.1 uses (4.5.x), so the build holds one version of it; 9.2.0, also in the
  registry, would bring a second one.
  `geo` offers `BooleanOps` and `unary_union`, `Relate` with `IntersectionMatrix::matches`,
  `Covers`, `Intersects`, `Buffer` with a `BufferStyle`, `Simplify`, `Area`, `Distance`,
  lengths, `line_intersection`, `Validation` and `MakeValid`; its `MakeValid` repairs by a
  constrained Delaunay triangulation under the even-odd fill rule (read: the module's
  documentation). `i_overlay` overlays integer coordinates under the even-odd or non-zero
  fill rule (`core`, `FillRule`).
- The bake clips in integer units and refuses a coordinate at or beyond 2^29 units
  (`native-byte-parity`), so every coordinate fits an `i32`.

## Goals / Non-Goals

**Goals:**

- The layers' rules of the specs still hold: repaired where invalid, merged per kind, valid
  on the unit grid, no piece of zero area, tiles chosen by the interiors.
- Every difference from the GEOS bake is measured and looked at.

**Non-Goals:**

- Reproducing GEOS's output vertex by vertex.
- Changing a rule of a layer.

## Decisions

### Overlay on the unit grid with `i_overlay`'s integer API

Unions, differences and intersections that GEOS runs on a precision grid of one unit run on
`i_overlay`'s integer coordinates, which are the bake's units. Alternative rejected: `geo`'s
floating-point `BooleanOps` followed by rounding, since rounding after the overlay can make
a valid result invalid, which the precision grid of GEOS avoided.

### Repair as shells minus holes, under the non-zero rule

A polygon that is not valid is rebuilt as the union of its outer rings under the non-zero
fill rule, minus the union of its holes, parts without area dropped, as GEOS's structure
method builds it. Alternative rejected: `geo`'s `MakeValid`, whose even-odd rule leaves
unfilled the part where an outer ring overlaps itself, which the structure method fills
(read: both libraries' documentation). Buildings stay unrepaired, as `native-byte-parity`
asks.

### Predicates and measures from `geo`

Lengths, areas and distances use `geo`'s Euclidean measures; the report's 5 m buffer uses
`Buffer` with round joins and caps of π/16 a step, 8 segments a quarter exactly; lines are
cut by polygons with `BooleanOps::clip`. Douglas–Peucker simplification uses `Simplify` and
`SimplifyIdx`.

### The tile test and the world cells by edges and centres

Decided while building. The DE-9IM test `T********` of a tile against the outline's part
rounded to units is computed in integers: a tile counts when an edge of the part enters the
open square, or when the square's centre lies inside the part by parity. For a valid part
this is the interior test exactly (a boundary point of a valid polygon inside the open
square brings interior points with it; an open square no edge enters lies wholly inside or
outside); for a part rounding has collapsed, an edge inside the open square is the
collapsed line GEOS's repair kept, so the outline cases need no repair at all. `Relate`
would need such a repair, which `geo` lacks without the `spade` feature, and a relate for
each of the 90 000 squares of the 1 000 km outline. The world planner's cells likewise:
a cell meets the land when an edge meets its widened box or its centre lies inside a
polygon; the excluded countries cover a box when no edge enters the open box and its centre
lies inside; the bare-land test overlays the land and the mask cut to the box. The probe
shows `Relate` answering as this rule does on small shapes (a polygon or a line along the
square's edge: no; a sliver over it or a line through its interior: yes). The outline's cut at the strip's
meridians keeps its points where a ring crosses each meridian at most twice (cut edge by
edge), and uses a floating-point overlay otherwise.

### Validity of our own

Decided while building. `geo`'s `Validation` compares every pair of a ring's edges (too slow
for the land outline and large water) and lets a ring that touches itself at a vertex or
turns back on itself pass. `planar::valid` sweeps the edges in x with exact orientations
and checks rings, their meeting points, holes inside shells and polygons outside one
another.

### A simplified polygon repaired as a buffer of zero distance

Decided while building. Repaired under the non-zero rule, the bow-tie building of the test
suite came out of simplification as two loops, a split part, and the building was dropped,
against `native-byte-parity`'s scenario that such a building is written. A simplified
building or infrastructure area left invalid is therefore repaired as GEOS's simplifier
repaired it, by a buffer of zero distance: the loops turning the way the shell mostly turns
are kept (the `Positive` fill rule after turning the shell counter-clockwise), the others
dropped, its holes subtracted. Other invalid polygons keep the non-zero repair above.

### What the overlays leave out

An overlay leaves out output vertices on a straight line between their neighbours, so a
merged polygon has no vertex where pieces met along a straight edge. Floating-point overlays
(the repair in metres, the inspection, the world planner) use `i_overlay`'s own scale, a
power of two from the extent's logarithm by `libm`, the same on every system.

### Deck crossings from `line_intersection`

Two edges that cross meet at the point `line_intersection` gives; two edges along one line
cross at the end of their shared stretch that comes first along the upper edge, the same
end on every bake (`segment-heights`, "Edges along the same line cross").

### Measured layer by layer

Before baking over them, the five test areas' files in `data/baked/` are moved to
`data/baked-before/60-rust-geometry/`. Old and new bakes are compared per area, mode, layer
and kind: features, vertices, total area or length, tiles whose files differ, and the
features that appear or vanish, listed in `acceptance.md`; the grid strips are checked with
`citybake-dev seams`; every named view is shot and judged.

## Risks / Trade-offs

- [Merged or repaired shapes differ visibly] → every view is shot and judged against the
  `visual-acceptance` spec and the visual acceptance list; a difference that breaks a rule
  stops the change.
- [The tile test chooses other tiles] → the test suite's outline cases (strips, a part
  rounded to a line, a strip without a tile, an outline without a tile) must keep their
  recorded tile lists; a change there is a fault, not a re-recording.
- [`i_overlay`'s integer API overflows or changes between versions] → its arithmetic is read
  and probed first on coordinates near 2^29; the versions stay those in `Cargo.lock`.
- [The bake is slower] → the times of the five bakes of 4.1 are written beside those of the
  bakes before; no target is set.
