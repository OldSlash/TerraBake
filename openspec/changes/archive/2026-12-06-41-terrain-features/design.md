# Design: 41 terrain features

## Context

See `proposal.md` for why. Today the land use layer maps `land` subtype rock to sand and
skips glaciers; the wall layer reads only `infrastructure` barriers; no layer reads the
points of `land`. A file's schema is shared by all its layers: a column that one layer adds
is written, empty, in every row group of the file. Every layer writes one row group per
block it has features in.

The numbers below were measured on this machine on the joined files of the five test areas
(release 2026-11-18.0) with the project's own writer: the files were read, the new features
added through the bake's projection, clipping and simplification and the join's block
order, and written again; the rewrite without the new features equalled each file on disk
byte for byte. Scripts outside the repository; the commands that repeat the measurement are
tasks of this change.

## Goals / Non-Goals

**Goals:**

- Rock, scree and glacier, cliffs and terrain points in the file at a cost that stays small
  for cities.
- No new column in the schema of any file.

**Non-Goals:**

- Names, valleys and ridges, drawing terrain points (see the proposal).

## Decisions

### 1. Into existing layers, terrain points in one new layer

Rock and glacier become land use kinds, cliffs a wall kind, terrain points one new layer.

Alternative: three new layers (rock polygons, cliff lines, terrain points). Measured added
bytes, three new layers against this layout:

| Area | three new layers | this layout | this layout, % city | % city + terrain |
|---|---|---|---|---|
| Bangkok | 5 880 | 26 | 0.00 % | 0.00 % |
| Tokyo | 84 738 | 3 677 | 0.06 % | 0.05 % |
| Osaka | 46 946 | 3 067 | 0.05 % | 0.04 % |
| Kamikōchi | 173 172 | 84 602 | 22.89 % | 1.97 % |
| Boston | 125 012 | 7 120 | 0.19 % | 0.13 % |

A new layer pays about 2.9 KB of Parquet metadata per block it holds (13 points of Tokyo:
23 228 B in 8 row groups, 3 081 B in one). Kamikōchi's cost is mostly its cliffs
(69 607 B): the area has no wall layer, so the cliffs bring one with about 15 row groups.

Two corrections to the table, to be measured again by the tasks: the rock polygons were
added on top of the file, which already holds them as sand, so the rock column overstates
the cost (Kamikōchi: 11 818 B); and the elevation was measured in a 16-bit column, not in
`zs` (decision 3).

### 2. Terrain points in the whole-map block

Every terrain point of a file with a whole-map block lies in it, so the layer pays one row
group. Measured: 3 053 to 3 203 B per area in one group, against about 2.9 KB per block
when the points follow the block rule. A reader of part of the map reads all terrain points;
they are few (30 in Kamikōchi's 10 km, 13 in Tokyo's).

### 3. Elevation in `zs`

A new elevation column would be written in every row group of the file: measured 34 KB in
Tokyo for 13 values (57 125 B with the column, 23 228 B without, in the same 8 groups).
`height_dm` already exists but is 16-bit unsigned, so it stops at 6 553.5 m, below many
summits. `zs` is an existing list of 32-bit integers, holds any summit and an empty list
says "not stated". Its meaning in this layer is the elevation above sea level, not a height
above the ground as in segments; the spec says so per layer.

### 4. Cliffs as walls of height 0

A cliff is a line along the top of a rock wall; the wall layer already holds lines with the
tile rules, cut pieces and joins that cliffs need. Its height is the terrain's, which the
city bake does not read, so it is 0 with source unknown. The viewer draws it as a band on
the ground, not as a wall body. Alternative: a line layer of its own, measured above as part
of the three-layer row (more row groups for the same lines).

### 5. Kinds and tolerances

Rock (bare_rock, rock, stone), scree (scree, shingle) and glacier are three kinds, the
grouping a map colours them by; the classes are those seen in the fetches of the five areas.
Rock and glacier use the land use tolerance (2.0 m) and merge per kind as land use does;
cliffs use the wall tolerance (0.5 m).

## Risks / Trade-offs

- [Every area with rock changes bytes, since rock stops being sand] → The areas are baked
  again after the old files are moved to `data/baked-before/41-terrain-features/`, and the
  comparison names the land use layer as the one expected to change.
- [Code that assumes a wall has a height draws a cliff as a wall of height 0] → The viewer
  leaves kind 4 out of the wall bodies; a test covers it.
- [A cliff band on a steep slope may be hidden by the ground] → Judged on Kamikōchi's
  pictures; the band lies on the ground mesh as the flat layers do.
- [Tile sets pay a new layer's metadata per tile, not per block] → Measured by the tasks on
  both tile modes; no estimate is given here.
- [Overture may add classes] → An unknown class of subtype rock gets kind rock, of subtype
  physical kind 0, counted in the report.

## Migration Plan

Formats have no versions: the spec, both readers, the dump and the golden files change
together, and the five test areas are baked again; files baked before read with the new
readers as before, since nothing is removed.
