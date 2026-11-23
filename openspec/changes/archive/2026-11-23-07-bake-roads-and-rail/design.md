# Design

## Context

See proposal.md for why. The pipeline already has a step "place span boundaries" between
projection and clipping, and the geometry steps already protect marked vertices (change
03). The data report of change 02 says how range fractions are measured and how many
segments carry ranges, rail flags and widths. The JSON copies of `road_flags`,
`rail_flags`, `level_rules` and `width_rules` are in the raw files.

## Goals / Non-Goals

**Goals:**
- Bridges, tunnels, levels and widths in the right places, through clipping and
  simplification.
- Every segment in is one segment out or a counted drop.

**Non-Goals:**
- Connectors and the road graph; names; one-way and access rules.

## Decisions

### Placing boundaries

For each segment: cumulative geodesic length per vertex with `geographiclib` on WGS84
(one inverse problem per edge); each boundary fraction becomes a distance; the edge
holding it is found by binary search; the point is interpolated linearly inside that edge
in projected coordinates. Linear inside one edge is exact enough because edges are
short against the earth's curvature; the placement check of the spec measures it. If
the change 02 report corrected the measure to planar, the same code runs on planar
lengths. Alternative: cutting the line into pieces at boundaries, rejected for the reasons
in the proposal.

### Snapping and marking

A boundary within one unit of an existing vertex takes that vertex; otherwise a vertex
is inserted. Either way the vertex is marked protected. Spans hold vertex indices, which
keep their meaning through clipping and simplification, unlike fractions.

### Clipping with spans

Shapely clips the line; the bake then maps each kept piece back to original vertex
indices (pieces keep their original vertices plus the new edge points), re-indexes the
spans per feature, trims them at the edge points, and drops spans with no length.

### Class tables

Road and rail class tables and the subclass table are written from Overture's documented
values and the classes change 02 counted, each with 0 for unknown. A deprecated
`is_link` is read as the link subclass when the subclass is missing.

### Viewer ribbons

Per segment and part: a ribbon of two vertices per line vertex, offset by half width
along the miter, with the miter limited at sharp corners. Stretches between span
boundaries become separate draw ranges only where their height or tint changes, so a
ribbon stays one strip where nothing changes. Bridge stretches rise by 6 m per order
level, at least one level, with a short ramp over the first and last edge. Widths per
class in a table in the viewer, the planner's starting values (motorway 20 m down to
path 1.5 m, rail 4 m).

### Viewer drawing order

Ground, green areas, water, then ground-level ribbons by class from minor to major,
all without depth writes and with growing polygon offset; raised stretches and
buildings with depth.

## Risks / Trade-offs

- [Overlapping rules of several kinds make many short stretches] → the report counts
  spans per segment; the viewer merges stretches that look the same.
- [Clipping maps pieces back to wrong indices] → a randomized test clips synthetic lines
  with spans at random boxes and checks every span against an independent computation.
- [The bridge step looks wrong next to buildings] → a setting in the viewer, judged in
  the screenshots.

## Departures made while applying

- **Edge lengths.** One `geographiclib` inverse problem per edge took 11 of Tokyo's 33
  seconds of bake. Each edge is measured instead with the WGS84 ellipsoid's meridian and
  prime-vertical radii of curvature at its middle latitude, on whole arrays; on 11 556
  edges of Tokyo (longest 690 m) it differs from the geodesic by at most 5e-8 of the
  edge's length. `geographiclib` stays the reference: the tests compare the two, and the
  bake checks the boundaries of every fifth placed segment against their exact geodesic
  positions and reports the largest distance against the bound.
- **Ramps.** A ramp over the first and last edge of a bridge stretch drew short
  footbridges (Kamikōchi) as peaks. The deck is flat over its whole stretch; every vertex
  where a bridge edge ends stands at the deck's height, and a line that ends there rises
  to it over its own last edge. Only a deck end that no line meets comes down within the
  deck, over at most 25 m.
- **Layer names.** The layer is `segments` (code 2); the format's other planned layers
  are named as their changes name them (`water_areas`, `water_lines`, `green_areas`). The
  tolerance key in `bake.toml` is `segments` as well.
- **Regression.** The bottom strip carries the file's hash and credit line, which change
  with every bake; the comparison with accepted images counts the pixels above it.
