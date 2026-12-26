# Proposal

## Why

- From some height the fog covers the upper half of the picture. Over Tokyo from 1.25 km it is whole at 2.5 km,
  sets in right behind the point the camera looks at, and the Imperial Palace fades away. In the natural look it
  was much lighter before.
- The slider does nothing over a part of its way. It sets metres, but from afar the fog lies farther off than
  what is set, so that the picture changes only beyond that, and the number told is not where the fog lies. Its
  low end, 500 m, puts the houses in front into fog.

## What Changes

- From afar the fog lies four times as far off as the target, not twice, and five times the height over the
  ground, not three times.
- That is the nearest the fog comes. The slider goes from there only farther off, up to no fog, alike from every
  height, and tells how far from the camera the fog is whole now.
- `?fog=` takes percent, so that a page can open a map with as much fog as it wants: 100 the nearest, 50 twice as
  far off, 0 none.

Out of scope: fog nearer than 1.5 km; keeping the setting from map to map.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: how far off the fog lies from afar, and how it is set.

## Impact

- `viewer/fog.js`, `controls.js`, `params.js`, `main.js` with their tests, `docs/viewer.md`,
  `docs/viewer-drawing.md`.
- An address with `?fog=<metres>` is refused above 100.
- More is drawn than with the present fog from more than 375 m off; nearer it stays the same.
