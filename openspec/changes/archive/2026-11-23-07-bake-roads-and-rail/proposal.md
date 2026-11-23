# Proposal: 07 bake roads and rail

## Why

Roads and rail carry the hardest rules of the bake: bridges, tunnels, drawing levels and
widths change along a segment, given as ranges along its length, and rail keeps its
bridge and tunnel flags apart from roads. Cutting segments into pieces would multiply
features and break ribbons at the cuts. This change keeps every segment whole and stores
what changes along it as spans between marked vertices, then draws roads and rail with
bridges raised and tunnels hidden.

## What Changes

- The segment layer of the bake: road and rail kept, ferry routes dropped; flags read
  from `road_flags` for roads and from `rail_flags` for rail; level, flag and width rules
  turned into spans of kind bridge, tunnel, order and width, each between two marked
  vertices placed by the measure change 02 confirmed; spans kept through clipping and
  simplification; class and subclass codes; the classes to bake set in `bake.toml`,
  all by default.
- The segment layer, its span kinds and its code tables in the format spec, read by both
  readers.
- Segment figures in the bake report.
- The viewer draws roads and rail as ribbons, raises bridges by their order and tints
  them, leaves tunnels out, and can hide classes.
- Visual acceptance with road and rail items per area, and regression of the
  buildings-only views against change 06.

Out of scope: the road graph and connectors as data, turn restrictions, names, water and
green layers.

## Capabilities

### New Capabilities

- `bake-segments`: the rules that turn Overture road and rail segments into the segment
  layer, with spans.

### Modified Capabilities

- `city-file-format`: adds the segment layer, span kinds and class tables.
- `bake-report`: adds segment figures.
- `viewer`: adds ribbons, raised bridges, hidden tunnels and class switches.
- `visual-acceptance`: adds the road and rail items per area.

## Impact

- New code: `citybake.layers.segments`; segment drawing in the viewer.
- City files grow by the segment layer; golden files gain segments with spans.
- Problems solved: rail bridges lost when only road flags are read; bridges in the wrong
  place when ranges are cut after clipping or simplifying; broken ribbons at cut points.
