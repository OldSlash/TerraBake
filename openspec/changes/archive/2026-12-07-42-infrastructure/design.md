# Design: 42 infrastructure

## Context

See `proposal.md` for why. The bake reads `infrastructure` today in three layers: walls
(barriers of class wall, retaining_wall, city_wall), road points (transportation crossing,
stop, give_way) and land use (transit parking areas). A file's schema is shared by its
layers, so a column one layer adds is written, empty, in every row group of the file; each
layer writes one row group per block it has features in. The tile rules clip areas and merge
them per kind inside a tile, and the join merges pieces of one layer and kind that share a
border stretch; lines are cut at tile borders with four piece columns. `[segments] graph`
already shows how a setting that is off leaves every file's bytes as they were.

Facts read on the fetches of the five test areas (release 2026-11-18.0) on this machine:

- 18 subtypes and 133 subtype and class pairs occur; 127 remain once walls and road points
  are taken out.
- Bridge lines are copies of roads and rail on decks: in Tokyo's fetch 7 269 of them carry a
  `highway` tag and 2 356 a `railway` tag, in Boston's 2 285 and 263; Kamikōchi has only
  bridge lines (163, all `highway`). Bridge outlines (`man_made=bridge`) are polygons: 954 in
  Tokyo, 270 in Boston.
- Heights are rare: Boston's street lamps have 1 076, power towers in Tokyo 85.

A trial on Kamikōchi's joined file (109 features of all types in its 10 km) measured the
added bytes of two layouts: three layers by geometry, 69 656 B (18.85 % of the city file);
one layer per type and geometry, 120 310 B (32.55 %). The trial counted the transit parking
areas the land use layer already holds; the layout chosen here was not measured.

## Goals / Non-Goals

**Goals:**

- Any set of types chosen per bake, nothing changed when none is chosen.
- Each structure one whole feature with its class, as a game would place it.
- No new column in the schema of any file.

- The viewer shows the large structures of a file as an example of use.

**Non-Goals:**

- Drawing small things, tags and single classes (see the proposal).

## Decisions

### 1. One layer for all types and geometries

The owner's choice. In the trial the cost was mostly Parquet metadata per row group (about
2.9 KB each, measured on terrain points in change 41), so fewer layers cost less: three
layers by geometry cost 58 % of one layer per type and geometry. One layer is expected to
cost less again (estimate); the tasks measure it before any area is baked with types on.

### 2. Geometry by part roles

Roles 2 line and 3 point join 0 outer and 1 hole in the existing `part_roles` column.
Alternatives: a geometry column, or the kind deciding the geometry. A new column is written
in every row group of the file (measured in change 41: 34 KB in Tokyo for 13 values); the
kind cannot decide it, since one class comes as a point, a line or an area (toilets, piers,
bridge supports in the fetches above).

### 3. Type in the class code

Each code belongs to one type, with an "other" code per type, so a reader knows the type of
any feature without a type column (same measurement as decision 2). The table lists the
classes seen on the five fetches; 145 codes fit the 8-bit kind.

### 4. Height in `height_dm`

The existing 16-bit decimetre column of buildings and walls; it holds up to 6 553.5 m, far
above any structure. 0 means not stated; no height source, since the layer has no rule
that makes one up.

### 5. Whole features by the centre of their box

As buildings are. Alternative: the line and area tile rules. Read in the tile-grid and
tile-join specs: areas are merged per kind inside a tile and again across borders, which
would fuse two platforms or two bridge outlines of one class that touch; lines would need the
four piece columns on every row of the layer, points included. Whole features keep every
structure one feature. Trade-off: a long power line or a runway gives its tile a large
overhang; the tasks measure the largest overhang per area.

### 6. Off means no trace

With no type chosen there is no layer and the header's settings do not name
`[infrastructure]`, as with the graph. The tolerance lives in `[infrastructure]`, not in
`[tolerance_m]`: read in `src/citybake/settings.py`, every tolerance of `[tolerance_m]`,
optional ones with their defaults, is written into every header, which would change every
file.

### 7. Nothing twice

Walls, road points and parking areas keep their layers; bridge lines are left out, since the
segment layer holds the same roads and rail with their decks (facts above).

### 8. The viewer draws only the large structures

The bake and the format are the product; the viewer only shows them, so it draws what is
large and simple and nothing else. Drawn, by geometry and class code: areas of the types
bridge, pier and quay and of the class platform (code 116) as flat polygons under the roads;
lines of the types power and aerialway as thin ribbons raised above the ground; points of the
classes power_tower (88) and pylon (5) and of the type tower (codes 98 to 105) as thin
columns of the stated height, or a starting height where none is stated. Every other class is
read and counted, not drawn. The module follows the walls' (pure functions over the reader's
arrays, tested under Node) and reuses the existing ribbon, polygon and lift-to-ground code;
widths, heights and colours are starting values judged from pictures. Stop rule: if a part
needs new geometry code beyond that (for instance a curved cable or a mesh per class), it is
left out and named in the report; if the whole drawing grows past a module of about 200 lines
and a short block in the scene builder, the drawing task stops, the viewer keeps only its
reading, and the owner is told.

## Risks / Trade-offs

- [Drawing makes the example viewer heavy] → The stop rule in decision 8.
- [Raised ribbons float over uneven ground] → The viewer lifts them from the terrain when
  there is one; where there is none they sit at a fixed height above the plane.

- [Large overhangs make a tile read past its neighbours] → Measured per area by the tasks
  and reported; no area is refused for it.
- [Parking points go into infrastructure while parking areas stay in land use] → The report
  counts both; a reader that wants all parking reads both layers.
- [Overture adds a class] → It gets its type's "other" code and the report names it; a new
  type is not offered until the table lists it.
- [The format grows a role table that other layers must refuse] → Both readers refuse roles
  2 and 3 outside the layer; golden variants cover it.

## Migration Plan

Formats have no versions: the spec, both readers, the dump and the golden files change
together. With the shipped settings no file changes bytes; the five test areas are baked
again to prove it, after their files are moved to `data/baked-before/42-infrastructure/`.
