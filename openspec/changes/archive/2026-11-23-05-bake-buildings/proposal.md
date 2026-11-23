# Proposal: 05 bake buildings

## Why

The format exists and is read by two readers, but nothing bakes real data into it yet.
Buildings are the first layer because they are the most numerous features and the ones
a picture judges first; taking them from raw data to the screen before the other layers
exposes faults early. This change builds the bake itself, its report and its licence
outputs, with buildings as the first layer and a module per layer for those that follow.

## What Changes

- `citybake bake <area>`: reads the area's latest complete fetch, applies the settings
  in `bake.toml`, runs the fixed order of steps, and writes the city file, a JSON bake
  report and a notice file into `data/baked/`. The same input and settings give the same
  bytes.
- The building rules: what is kept and dropped, multipolygons as one feature, the height
  chain and its source, the parts flag, the lower height, the group code, block
  assignment and order inside a block.
- The building layer's columns in the format spec.
- The bake report: every input feature accounted for by reason, sizes, times, memory;
  `citybake stats <file>` prints the size figures of an existing file.
- The licence outputs: the header's licence and attribution built from the sources found,
  through a table mirroring Overture's attribution page; a dataset missing from the table
  stops the bake; the notice file next to every city file.
- `citybake bake --ids` writes a side file of Overture ids in file order, for debugging.
- One module per layer in the bake, so that roads, water and green areas add files.

Out of scope: drawing (change 06), building parts as geometry, other layers, heights from
other sources.

## Capabilities

### New Capabilities

- `bake-pipeline`: the bake command, its input checks, the order of steps, its outputs
  and reproducibility.
- `bake-report`: what the bake reports and how sizes of a file are printed.
- `bake-buildings`: the rules that turn Overture buildings into the building layer.

### Modified Capabilities

- `city-file-format`: adds the building layer and its columns (introduced by change 04).
- `licensing`: adds the licence fields of a city file and the notice file next to it
  (introduced by change 01).

## Impact

- New code: `src/citybake/` pipeline, report and building module; `citybake_cli` bake,
  stats and the attribution table.
- New outputs, kept out of git: `data/baked/<area>.*`, report and notice per area.
- Problems solved: no real city file exists; no proof that every input building is
  accounted for; licence duties for baked files not yet met by the tool.
