# Design

## Context

See proposal.md for why. A layer is a module in `citybake/layers/` behind the registry;
it reads one raw type or several, and lines go through the shared line steps: project,
cut at the box, simplify, round, clean, validate. Columns of a layer are declared in the
format's schema and in `reader.js`; a column name shared by two layers must have one type.
After change 11 the raw files hold `infrastructure`.

Facts read in the release `2026-11-18.0` (change 11's inspection gives them per area):
Tokyo has 537 walls (34 as polygons), 352 retaining walls and 15 city walls; Osaka 680
walls and 388 retaining walls and no city wall. Heights are given on 107 and 21 walls
(median 2.0 m in both cities) and on 27 and 12 retaining walls (median 1.0 m and 0.5 m).
Every infrastructure feature names OpenStreetMap as its source. The palace and castle
walls are mapped mostly as retaining walls without a height, and their tags say nothing
more (in Osaka Castle Park only `source` and, once, `material=stone`).

## Goals / Non-Goals

**Goals:**
- Every wall of the three kinds in the file, with a height and where it came from.
- Rules that hold in any city: nothing depends on where a wall stands.

**Non-Goals:**
- Terrain or terraces behind retaining walls; real wall heights where the data has none.
- Rules for particular kinds of grounds (castles, palaces) or particular neighbours
  (moats, rivers).

## Decisions

### A layer of its own

Walls are lines of their own meaning; no existing layer fits (water lines are water,
segments carry spans and classes of travel). Measured on an emulation (the city files of
change 10 written again by the project's writer with the layer added): +74.7 KB for Tokyo,
of which the data is 43.5 KB and the rest the footer of the layer's 24 row groups; +76.9 KB
for Osaka. Alternative: walls as extra kinds of another layer, which saves the footer but
mixes unrelated codes in one kind table; rejected.

### Polygons as outlines

43 walls in Tokyo are polygons (34 walls, 8 retaining walls, 1 city wall). Their outlines
become line parts, so a wall drawn as an area (a thick wall or an enclosure) is drawn as
walls along its edge. Alternative: dropping polygons, which loses the city wall polygon
around part of the palace.

### Heights: data, then kind

The data's height wins where it is above 0 (source "measured"). Otherwise the wall takes
its kind's height (source "class default"): wall 2.0 m (the median of measured walls in
both cities), retaining wall 1.0 m (Tokyo's median; Osaka's 0.5 m from 12 values), city
wall 6.0 m (an estimate: one value of 2 m in the data). All are settings. The layer reads
`infrastructure` alone.

A first version of this change also raised walls along moats and inside areas tagged as a
castle to a castle height of 10 m. It was removed before the change was committed: it
fitted two places of the test areas, missed dry moats and walls inside the grounds, and
looked at a wall's neighbours where the map's rules should hold anywhere. The palace and
castle walls are now as low as the data and their kind make them.

### Viewer walls

Each wall becomes a ribbon of its kind's width with mitred joins, as roads are, extruded
from 0 to its height with a top and two sides; flat-shaded like the buildings. All walls
go into one geometry with vertex colours. Widths and colours are a table in the viewer by
kind alone: city walls in stone, the others in concrete.

## Risks / Trade-offs

- [Castle and palace walls mapped as retaining walls stand 1 m tall] → the data gives no
  more; a rule from the data alone (a height tag, terrain) can follow when the data has
  it.
- [Retaining walls along rivers are often taller than 1 m] → they keep the default, as
  every retaining wall does.
- [Which side of a retaining wall is higher is not used] → without terrain a retaining
  wall stands free; nothing reads the line's direction.
