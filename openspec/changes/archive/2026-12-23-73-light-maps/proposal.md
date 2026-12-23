# Proposal

## Why

The viewer drew a map in one plain look, built it on the page's own thread and loaded the page
again for every choice. The looks, the background threads, the page of maps with pictures and the
bar over a map came with `change/72-viewer-looks`, without a proposal; this change records them in
the spec and finishes what was still heavy.

Measured on Tokyo (10 × 10 km, terrain, natural look, this machine) before this change:

- the overview draws 8.2 million triangles; 2.6 million are roads, which are 0.25 million without
  terrain: an edge that bended anywhere got a point every 5 m along its whole length;
- the page holds 1418 MB with the three looks ready, not counting the graphics memory, about
  750 MB with one: more than a telephone's browser is likely to allow;
- of a load of 2.7 s the page's own thread spent 0.8 s copying data to the threads.

## What Changes

- Roads on terrain get as few points as keep them within the same 0.1 m.
- The page lets go of what is on the graphics card and of what only the building of a look needed.
- A map is drawn light on a telephone or a tablet, or with `?light=1`: a coarser ground, small
  houses left out from afar, smaller shadows, one look at a time, four threads at most.
- A map opens within the page of maps, and begins to load when the pointer rests on its card.
- Large shared data reaches the threads without passing through the page's own thread, and the
  shaders are built while the map is worked out.
- "Fly over" and "Assemble" are buttons of their own beside the bar.

Out of scope: a cache of worked-out maps on the disk; fewer triangles for buildings; the bake and
the file formats.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: the looks, the bar, the page of maps, the light drawing, the memory, the road points.

## Impact

- `viewer/`: `main.js`, `scene.js`, `prepare.js`, `pool.js`, `prepare-worker.js`, `drape.js`,
  `natural.js`, `maps.js`, `controls.js`, `controls.css`, `source.js`, `params.js`, `index.html`;
  new `small.js`.
- `docs/viewer-drawing.md`.
- No file format change and no new dependency.
