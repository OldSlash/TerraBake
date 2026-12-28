# Proposal

## Why

An assumed street width or building height can suggest a collision that does not exist. A real covered passage or a building beside a bridge can also look like an error in plan view.

## What Changes

- Test whether neighbouring buildings help identify implausible fallback heights.
- Correct demonstrated conflicts between inferred geometry and mapped buildings while keeping genuine passages and separate levels.
- Accept a correction only after comparing the same place before and after with photographs of the real scene. Deliver a separate offline HTML page for this change with a draggable curtain, the photographs and both verdicts.
- Develop the rules independently from project data, observations and tests. Do not consult, import or adapt outside implementations.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer` — Protect mapped features when correcting inferred geometry around buildings.
- `visual-acceptance` — Compare suspected data errors with visible evidence and record uncertainty.
- `glb-export` — Roofs, stations, shops under decks and mouths of passages as in the plain look.

## Impact

Diagnosis of building height estimates, road widths and support placement. Trace a proven conversion error back to the bake and keep shared geometry consistent in GLB exports.

### Out of scope

Editing the upstream data, replacing the stored height precedence or deleting features on the basis of overlap alone. Keep existing file layouts and dependencies. No place-specific fixes.
