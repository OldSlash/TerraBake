# Proposal

## Why

A program that opens the GLB can select a square of the map, but not move one house or remove one road segment. The shapes need to be useful in an ordinary scene editor, without the viewer that reads the embedded source files.

## What Changes

- Add an editable export, `--editable`: a separate named object per visible feature, road segments included, and per generated structure (junctions, crossings, piers, arches, portals, template trees).
- Offer it through the program, Rust, C and C#, and count the objects in the report.
- Keep the ordinary export as it is, byte for byte.
- Measure the cost of the editable scene on the five test areas.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `glb-export`: a choice between the grouped scene and one of separate objects.

## Impact

The GLB library, its program, its C and C# interfaces, their documentation and tests. No new dependency and no new version of the C interface: a library that does not know the flag refuses it by name.

### Out of scope

The bake, the map formats, reading edits back into a bake, closing the ground under what was moved, and the other looks of the viewer.
