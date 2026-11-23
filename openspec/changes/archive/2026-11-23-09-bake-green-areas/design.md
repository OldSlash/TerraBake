# Design

## Context

See proposal.md for why. The data report of change 02 compared the two forest sources on
the mountain area, found the finest `land_cover` level, and counted single trees; the
owner decided the forest source and whether single trees become a layer. Water (change
08) already merges, clips and splits polygons; green areas reuse that code per kind.

## Goals / Non-Goals

**Goals:**
- Parks, grass and forest where the data has them, without seams inside a kind.
- Trees that every reader places identically, without storing them.

**Non-Goals:**
- Realistic vegetation, species, density from data, terrain.

## Decisions

### Reuse of the water polygon path

`merge_clip_split(polygons, box, tolerance)` from the water module becomes shared and is
called once per kind. Green tolerance: 2.0 m (starting value in `bake.toml`).

### Forest source as a setting

`[green] forest_source = "land_cover" | "land" | "both"` and `land_cover_level = <n>` in
`bake.toml`, set from the owner's decision after change 02. With "both" the two sources
are merged as one kind.

### The tree rule in integers

The rule in the spec uses only 32-bit unsigned integer arithmetic on cell indices and
coordinates in units, so Python (`& 0xFFFFFFFF`) and JavaScript (`Math.imul`, `>>> 0`)
give identical results. The point-in-polygon test uses the even-odd crossing rule with
products of coordinate differences, which stay below 2⁵³ for a box of 10 km at 0.1 m
units, so JavaScript doubles hold them exactly. A Python implementation lives in the tests
only, to check the viewer's positions; the bake does not place trees.
Alternative: random positions from a seeded generator, rejected: generators differ
between languages.

### Trees in the viewer

Candidates are generated per block over the forest polygons' bounding boxes and tested
against the block's forest polygons. A tree is left out when its position lies within the
half-width of any drawn road, rail or trail ribbon; this test is the viewer's, not the
format's, because ribbon widths are the viewer's. One `InstancedMesh` per block: a
cone on a trunk, 8 m tall at size 1, scaled by the size factor.

### Drawing order

Ground, park and grass, forest, water, ground-level ribbons; trees and buildings with
depth.

## Risks / Trade-offs

- [Hundreds of thousands of trees in the mountain area are slow to draw] → instancing per
  block; counters show the cost; if needed, trees beyond a distance are left out.
- [The chosen forest source leaves gaps or covers towns] → judged in the screenshots;
  the source is a setting and the other can be tried without code changes.
- [Trees on hand-drawn paths the bake drops by class] → only drawn ribbons clear trees;
  hidden classes keep their trees, which the reviewer notes if it shows.

## Departures made while applying

- **Grass in `land_use`.** The release has no `land_use` features of subtype grass;
  grass there is class grass of subtype managed. Grass is taken from `land_use` of class
  grass and from `land` of subtype grass.
- **Several raw types.** The layer registry gained `RAW_TYPES` with `COLUMNS_BY_TYPE`
  (the command line concatenates the types with a `raw_type` column) and an optional
  `enabled(settings)`, so the `trees` layer exists only when single trees are on.
- **The level setting** `land_cover_level` is the `min_zoom` of the level used (8, the
  finer of the two levels in the release).
- **Clearance.** Besides drawn road, rail and trail ribbons, the viewer keeps trees off
  water polygons, water line ribbons and building footprints, so that every tree stands
  on a forest surface.
- **Tree spacing** is written into the header of every city file, as `tree_spacing`.
- **The Python tree rule** lives in `tests/tree_rule.py`, as planned; the shared polygon
  path is `citybake.layers.water.merge_in_box`.
