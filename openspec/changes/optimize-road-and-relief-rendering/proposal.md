# Optimize road indices and terrain rendering

## Why

The Tokyo approach spends milliseconds selecting and copying geometry. Short road runs still span unrelated blocks, while terrain shading evaluates full mountain colours even on low surfaces. The cost is especially visible with the terrain and shadow options enabled.

## What Changes

Reduce the submitted and rewritten indices for roads and terrain layers, preserve their order and trim terrain shading work. Measure equivalent camera paths with and without shadows, including CPU work, uploaded indices and the cost of refreshing shadows.

## Capabilities

- viewer — Keep ordered, conservative draws while reducing repeated work on terrain.

## Impact

Only the static Three.js viewer, its tests and documentation change. Baking, data, readers, distribution archives, existing branches and public versions are out of scope. Existing switches, defaults, tree density, camera paths and shadow resolution stay the same.
