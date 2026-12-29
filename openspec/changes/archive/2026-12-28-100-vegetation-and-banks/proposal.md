# Proposal

## Why

Tree trunks on pavement and flickering strips along banks obscure the shapes of paths, islands and waterways. Removing every narrow strip would also remove real features.

## What Changes

- Keep mapped and generated trunks clear of travelled surfaces at their level.
- Remove competing surfaces along shores and planted edges while retaining real narrow features through camera motion.
- Accept a correction only after comparing the same place before and after with photographs of the real scene. Deliver a separate offline HTML page for this change with a draggable curtain, the photographs and both verdicts.
- Develop the rules independently from project data, observations and tests. Do not consult, import or adapt outside implementations.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer` — Keep trees on eligible ground and boundaries stable across viewing distances and tile seams. Let a stated width end at a row of trees.
- `bake-land-use` — Let a car park below the ground give way to the park above it.
- `glb-export` — Place the trees and end the widths as the viewer does.
- `visual-acceptance` — Compare planting and shoreline detail with photographs and inspect the view in motion.

## Impact

Placement of mapped and schematic trees and the visible boundaries of vegetation, paving, land and water. The land use of a few tiles changes, so the areas are baked again; the file format stays as it is.

### Out of scope

Storing template trees, redrawing source shorelines or changing water levels. Keep existing file layouts and dependencies. No place-specific fixes.
