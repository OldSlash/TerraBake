# Proposal

## Why

Deck branches can show internal walls, and clearance measured along a centre line can leave a support in the edge of a lower route. Terrain near a bridge end can also produce a false hump.

## What Changes

- Join the visible edges of connected decks while keeping independent spans apart.
- Keep lower routes clear across their full width and remove false bumps at bridge approaches.
- Accept a correction only after comparing the same place before and after with photographs of the real scene. Deliver a separate offline HTML page for this change with a draggable curtain, the photographs and both verdicts.
- Develop the rules independently from project data, observations and tests. Do not consult, import or adapt outside implementations.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer` — Keep deck edges continuous and supports clear of lower routes.
- `hill-placement` — Bring the ground approach to the fixed bridge profile.
- `visual-acceptance` — Check connected ramps, separate decks and the space under a crossing against photographs.

## Impact

Bridge bodies, barriers, inferred supports and the adjoining road profile in the viewer and corresponding GLB geometry.

### Out of scope

Changing bridge identities, resolving building footprints and assigning new deck heights. Keep existing file layouts and dependencies. No place-specific fixes.
