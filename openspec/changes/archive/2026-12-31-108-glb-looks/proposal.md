# Proposal

## Why

A GLB opens in Blender, Unity and other 3D programs in the plain look only: one flat colour a surface, no windows, no road markings, no texture. The natural and the model look exist only in the project's viewer, whose shaders work them out from the embedded map. Somebody who takes the GLB into another program should get the map as the viewer shows it, as far as a file can hold that.

## What Changes

- Add a choice of the look to the export, `--style natural` and `--style model`; without it, or with `--style plain`, the export stays as it is, byte for byte.
- Both looks carry their colours, textures and materials in the GLB by means every glTF 2.0 program has: façades with windows, roofs, road markings and rails, ground, water, and the trees of the look.
- The look goes together with `--editable`, `--trees`, `--small`, `--flat` and `--shapes-only`.
- Offer it through the program, Rust, C and C#; the file and the report say which look it has.
- With `&shapes=1` the viewer shows such a GLB in its own materials.
- Measure what each look adds in bytes, time and memory on the five test areas.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `glb-export`: the looks of the viewer as a choice.
- `viewer`: the shapes of a GLB are drawn in the look the file has.

## Impact

The GLB library, its program, its C and C# interfaces, their documentation and tests, a set of small textures made from the viewer's own patterns, the viewer's page for the shapes of a GLB. No new version of a package or a format and no new dependency.

### Out of scope

- The bake, the city file and the terrain file.
- What belongs to the scene of a program and not to a file: shadows, haze, sky, moving water, the mirror of the houses across the street, the fading of small things from afar.
- Levels of detail, compressed textures and meshes (KTX2, Draco, meshopt).
- A choice of the look in the panel of the bake or in the desktop client.
