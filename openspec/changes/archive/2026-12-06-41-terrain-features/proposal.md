# Proposal: 41 terrain features

## Why

The shape of the ground comes from the terrain file, but the city file says nothing about
what the ground is made of above the tree line, where it breaks into rock walls, or where
its summits are. Overture's `land` type holds all three, and the bake drops them or files
them under the wrong kind, so a mountain area such as Kamikōchi shows the Hotaka range in
the plain ground colour, with no cliff and no summit.

Problems it solves:

1. **Rock is baked as sand, glaciers not at all.** `land` features of subtype rock (classes
   bare_rock, rock, stone, scree, shingle) get the land use kind sand; subtype glacier is
   skipped. In the fetch of Kamikōchi (release 2026-11-18.0) there are 211 scree, 46 bare
   rock and 1 shingle polygon and 1 glacier.
2. **Cliffs are dropped.** `land` features of subtype physical and class cliff (1 049 lines
   in that fetch of Kamikōchi, 52 in Tokyo's, 56 lines and 37 polygons in Boston's) are not
   baked, so the place where the ground breaks into a rock wall is not in the file.
3. **Summits and passes are dropped.** Points of subtype physical (peak, saddle, volcano,
   hill, cave entrance, a named cliff) and named rocks are not baked; in Kamikōchi's fetch
   there are 64 peaks, 59 of them with a stated elevation (奥穂高岳 3 190 m), and 12 saddles.

## What Changes

1. **Three new land use kinds**: 21 rock (bare_rock, rock, stone), 22 scree (scree,
   shingle) and 23 glacier (subtype glacier). Rock polygons no longer take the kind sand;
   sand keeps it.
2. **Cliffs in the wall layer**: kind 4 cliff in the wall kind table. A cliff line stays a
   line, a cliff polygon becomes its rings' outlines, as walls do; a cliff has height 0 and
   height source 0 (unknown), since its height is the terrain's.
3. **A new layer `terrain_points`** (code 10): one vertex per feature, a kind from a new
   table (1 peak, 2 saddle, 3 volcano, 4 hill, 5 cliff, 6 cave entrance, 7 rock; 0 other)
   and the elevation the data states, in decimetres above sea level, in the existing list
   column `zs` (one value, empty when the data states none). In a file with a whole-map
   block every terrain point lies in it.
4. **The viewer draws the new land use kinds** in their own colours (rock grey, scree light
   grey, glacier white) and **cliffs** as a dark band lying on the ground along the line. It
   reads the terrain points and draws nothing from them.
5. The format's spec, both readers, the dump, the golden files and every bake are updated;
   the five test areas are baked again after their files are moved to
   `data/baked-before/41-terrain-features/`.

Out of scope:

- Names of any feature: the format holds no strings; labels of summits wait for a change
  that adds names.
- Valleys and ridges (named lines of subtype physical), and drawing the terrain points.
- Using a cliff, a peak or a stated elevation to change the terrain file or check it.
- Infrastructure features (a change of their own).
- The shape of the ground, the terrain file and its format.

## Capabilities

### New Capabilities

- `bake-terrain-points`: which `land` points become terrain points, their kinds and their
  stated elevation.

### Modified Capabilities

- `city-file-format`: the layer code 10, the terrain point layer and its kind table, the new
  land use kinds, the wall kind cliff.
- `bake-land-use`: rock and glacier get kinds of their own.
- `bake-walls`: cliffs from `land` join the wall layer.
- `tile-grid`: terrain points go to the tile that owns them.
- `tile-join`: terrain points are copied from their tiles.
- `format-conformance`: golden files cover the new layer and kinds.
- `viewer`: the new land use colours and cliffs drawn.

## Impact

- Code: `src/citymap/` (schema tables, reader checks, dump), `src/citybake/layers/`
  (`land_use`, `walls`, a new `terrain_points`), the tile rules and the join for the new
  layer, `viewer/reader.js`, `viewer/landuse.js`, `viewer/walls.js`, `viewer/tools/dump.mjs`,
  `testdata/`.
- Docs: `docs/ARCHITECTURE.md` (layers and codes, the bake of each layer).
- Data: every baked area changes bytes (rock now has its own kinds); the five test areas are
  baked again.
- Cost, measured on the joined files of the five test areas (see design): from 26 B in
  Bangkok to 84.6 KB in Kamikōchi (22.9 % of its city file, 2.0 % of city and terrain).
