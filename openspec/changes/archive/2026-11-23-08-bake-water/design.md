# Design

## Context

See proposal.md for why. The data report of change 02 gives water per area by subtype and
geometry type, and the area of `physical` features overlapping other water. Shapely runs
GEOS, the same engine PostGIS and DuckDB's spatial extension use, so a separate engine
for checking the merge would only repeat it.

## Goals / Non-Goals

**Goals:**
- No seams, islands kept, water where the data says, nothing lost silently.

**Non-Goals:**
- Kinds on water polygons, depth, coastlines from other sources.

## Decisions

### Clip first, then merge

Each polygon is projected and intersected with the box, then all are merged with
`shapely.union_all` in projected metres. Intersection distributes over union, so the
result equals merging first, and clipping first keeps large ocean pieces small.
Alternative: `coverage_union`, faster for polygons that only touch, rejected because
water polygons also overlap.

### One feature per connected polygon

The merged geometry is split into its polygons; each is simplified with the water
tolerance (1.0 m), rounded, cleaned and validated with the fallback of change 03, then
assigned to a block, or to the whole-map block when its bounding box is larger than a
block.

### Failure handling

A GEOS error during the merge is caught; the clipped polygons are then baked one by
one, unmerged, and the report counts the failure with the number of polygons. A
`make_valid` pass runs on inputs that are invalid before the merge, and the count of
repaired inputs is reported.

### Water line kinds

Mapped from Overture's water classes to the six codes of the format table; the mapping
is a table in the water module, tested entry by entry, unknown classes to 0.

### Viewer

Water polygons triangulated with earcut, holes included, one colour; water lines as
ribbons with widths per kind (river 12 m, canal 6 m, stream 3 m, drain and ditch 1.5 m,
the planner's starting values), same colour. Order: after green areas, before roads,
without depth writes, with polygon offset between the layers.

## Risks / Trade-offs

- [Merging all water of a dense area is slow] → timed in the report; if slow, merge per
  block with a margin and then merge the blocks' results.
- [A river given both as a polygon and as a centre line shows a line inside the river] →
  same colour, so it disappears in the picture; judged in the screenshots.
- [Invalid inputs make the merge fail on a whole area] → repaired before the merge, and a
  failure keeps the polygons, so the area is never without water.

## Departures made while applying

- **Two registry entries.** The layer registry maps one module to one layer, so the
  rules live in `citybake.layers.water` and two small modules, `water_areas` and
  `water_lines`, register the layers. Each reads the whole raw `water` type and counts
  the other layer's geometry type as a drop reason ("line (in water_lines)", "polygon
  (in water_areas)"), so each layer's accounting adds up on its own.
- **Accounting of a merge.** Merged polygons are fewer than their inputs; the report
  states the inputs that went into the written polygons (`into_written`), and the check
  is inputs + dropped = read. Every input is credited in the notice; a merged polygon
  takes the id of its first input for its order and `.ids.tsv`.
- **A step "merge"** is timed between filter and simplify.
- **A merged polygon with no area** (a sliver left by clipping, one in Osaka) fails
  validation and is counted under "merged_polygons_dropped_no_area_or_invalid".
