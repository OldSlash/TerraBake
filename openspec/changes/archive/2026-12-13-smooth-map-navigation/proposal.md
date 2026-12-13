# Proposal

## Why

The desktop map feels slow. In the bake panel, panning, zooming and changing a selection replay the entire visible map geometry. Detailed files load on the input thread. The Three.js view also submits full frames while idle.

## What Changes

- Measure the existing packaged map with a repeatable hidden interaction test.
- Keep the panel interactive during navigation, editing and the transition to fine data. Keep overlays aligned and use full detail when settled.
- Reduce redundant work in the Three.js viewer while preserving its visuals and controls.
- Recheck the packaged application and record before and after results. Map data, bake execution, format changes, new dependencies and new UI features are outside this change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bake-panel` keeps navigation and selection responsive during map redraws.
- `viewer` avoids rendering unchanged 3D scenes and resumes on change.

## Impact

Viewer scripts, tests, verification tools, documentation and local Windows release. No change to the native API or user data.
