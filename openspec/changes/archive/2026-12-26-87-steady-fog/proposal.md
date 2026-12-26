# Proposal

## Why

The fog of the viewer limits nothing. Its distance is worked out from how far the camera is from the
point it looks at, so it comes nearer when one zooms in and goes away when one zooms out. Where that
point hangs in the air close to the camera, the fog begins some 200 m away and covers the houses in
front. Behind the fog all is drawn: the far plane never lies nearer than 50 km. In Tokyo and Kobe, from
150 m, three quarters of the triangles drawn lay behind fog that covered 90 % of them.

## What Changes

- The fog stands at a distance from the camera that does not change while one zooms in: by default it
  is whole at 1.5 km. It goes farther off only where it would cover what the camera looks at.
- Where the fog is whole nothing is drawn, and it ends in the colour of the sky or the backdrop behind
  it, so that no edge shows.
- One rule for the three looks and for the shapes of a GLB of a map.
- A tool **Fog** in the bar opens a slider from 500 m to 20 km, with no fog at its right end. `?fog=`
  keeps it in the address.
- The natural look without shadows draws the walls of the houses again: their shader read a value that was
  declared only with shadows, so that it did not compile and the roofs hung in the air.

Out of scope: fewer triangles for a map seen from afar; keeping the setting from map to map; a slider
on the page of a GLB's shapes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: where the fog lies, what is drawn behind it, and how it is set.

## Impact

- `viewer/fog.js` (new) with its test; the lights and materials of the three looks; the camera and the
  held views (`main.js`, `visibility.js`); `glb.js`.
- `viewer/controls.js`, `controls.css`, `params.js`, the 24 files of `viewer/words/`.
- `docs/viewer.md`, `docs/viewer-drawing.md`.
- No change of a file format or of the bake.
