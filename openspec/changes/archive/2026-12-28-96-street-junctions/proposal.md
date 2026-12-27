# Proposal

## Why

At a bend or a change of width, a street can show a wedge of ground or a painted line across an opening. On a hillside, one corner of a side street may meet the road while the other leaves a step.

## What Changes

- Keep pavement and walk edges continuous through ground junctions, changes of width and tight bends.
- Keep paint on its own level and meet the main street across the full width of an entrance.
- Accept a correction only after comparing the same place before and after with photographs of the real scene. Deliver a separate offline HTML page for this change with a draggable curtain, the photographs and both verdicts.
- Develop the rules independently from project data, observations and tests. Do not consult, import or adapt outside implementations.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer` — Keep edges and markings coherent through bends, forks and crossings.
- `hill-placement` — Join both corners of a sloping street to the receiving road.
- `visual-acceptance` — Compare street openings, pavement edges and protected islands with photographs.

## Impact

Ground streets, walks, junctions and road paint in the viewer, plus shared street geometry in GLB exports.

### Out of scope

Bridge structure, building placement and changing the road network. Keep existing file layouts and dependencies. No place-specific fixes.
