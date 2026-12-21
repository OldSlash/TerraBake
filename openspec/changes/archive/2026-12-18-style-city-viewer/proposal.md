# City viewer lighting and motion

## Why

The example viewer renders pale water, vegetation and distant blocks with little depth separation. The recorded flyovers used stronger colours, directional lighting, fog and shadows that users cannot reproduce with the normal controls. Shadow rendering can add substantial GPU time and memory.

## What Changes

Bring the colour, lighting and distance cues into the standard viewer. Offer independently switchable shadows, a smooth flight and an optional tile assembly. Compare Tokyo with the previous viewer, the new defaults and shadows enabled.

## Capabilities

- viewer — Render city maps with depth cues and optional presentation controls.

## Impact

The change affects the static Three.js viewer, tests and documentation. Data, baking, the reader contract, the bake panel, streaming and release packaging are outside scope.
