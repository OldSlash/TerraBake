# Proposal

## Why

On hills the map does not look like the places it stands for. Eleven hillside places were compared with photographs, and nine
baked maps were counted:

- **Houses sink into the hill.** A house stands at the lowest ground under its corners and gets its height from there. In
  Positano 47 % of the houses have their roof below the ground on their high side, in Porto and Lisbon 10 %; wedges of roof are
  left. In Boston and Tokyo it is 0.1 and 0.2 %.
- **Streets do not lie in the ground around them.** A street follows the terrain file, a point every 5 m, the ground is drawn with
  one every 20 m. In Porto one place in ten differs by more than 1.34 m, so streets get banks and ditches they do not have, on
  Beacon Hill in Boston too (`42.3587, -71.0675`).
- **Water climbs.** In Porto (`41.1399, -8.6094`) the river rises in cones of 45 m to a bridge the elevation model has kept.

A finer ground alone makes it worse: mounds the elevation model guesses beneath houses then come through their roofs.

`docs/hill-placement-rules.md` sorts this into rules, with the places and the counts.

## What Changes

- **One shaped ground** that streets, houses and water agree on, worked out from the terrain file when a map is opened, and finer
  than today only where slopes and buildings need it.
- **Houses** stand with their foot at the lowest ground of their whole outline, and at least a storey of them shows on the high side.
- **Streets** run evenly along a slope, their sidewalks climb with them, and beside a street the ground goes over to its own height, with a
  wall where that is too steep.
- **Water** is level, and a river falls along its course.
- **The GLB export** places everything the same way.
- **Acceptance by photographs**, as for roads and bridges: places, features written down first, a verdict, and a page before and after
  with a curtain and the picture of the real place under each pair.

**The rules are a starting point.** One that does not work is changed, narrowed to a special case or dropped, and the document says
so afterwards. No single rule has to cover every slope.

Out of scope: a likeness in detail (terraces, garden walls, cellars, real roof shapes); any match by pixels; a change of the city or
terrain files, of the bake or of the fetch; another elevation source; heights of houses the data does not know; bridges, widths and
junctions, which `89-roads-like-photos` deals with.

## Capabilities

### New Capabilities

- `hill-placement`: how streets, houses and water sit on sloping ground, and how that is compared with photographs.

### Modified Capabilities

- `viewer`: the ground mesh, standing features, and the faces beside a road.
- `glb-export`: places things on terrain as the viewer does.

## Impact

- Builds on `89-roads-like-photos`, which has to be merged first: both change where a street and its walks lie, and the page with the
  pictures of real places comes from there.
- `viewer/drape.js`, `viewer/prepare.js`, `viewer/mesh.js`, `viewer/blocks.js`, `viewer/roads.js`, `viewer/segments.js`,
  `viewer/water.js`, `viewer/levels.js`, the looks' materials, a new module for the shaped ground.
- `glb/src/drape.rs`, `glb/src/ground.rs`, `glb/src/buildings.rs`, `glb/src/lines.rs`.
- `docs/hill-placement-rules.md`, `docs/viewer-drawing.md`, `docs/glb.md`.
- No file format change, no new bake, no new dependency.
