# Reduce viewer submissions

## Why

The viewer draws every loaded tree and pier in one instanced submission per kind. On the Kamikochi approach, all 84,712 trees reach the GPU even when the camera sees a fraction of the valley. Dividing buildings by square and ground by tile also produces many calls. In the Tokyo terrain control frame, 35 ground draws, 35 shadow receivers and 18 elevated draws contribute to 100 calls after shadow caching.

## What Changes

Cull bounded groups within large draws, retain instancing and batch the terrain and buildings. Keep the appearance, placement rules, controls, class visibility and shadow coverage. Compare equivalent camera paths, the overview and shadow refreshes.

## Capabilities

- viewer — Reduce geometry and draw submissions while preserving map contents.

## Impact

Only the Three.js example, documentation and tests change. Baking, source data, file formats, reader APIs, package versions and fetching policies are out of scope.
