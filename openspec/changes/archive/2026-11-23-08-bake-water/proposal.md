# Proposal: 08 bake water

## Why

Water is what makes the test areas recognisable: the Chao Phraya, the palace moats, the
rivers around Nakanoshima, the Charles. It is also where maps break: the ocean arrives as
many small polygons with seams between them, rivers and canals also arrive as lines with
no width, some features exist only for labels and overlap the real water, and moats are
polygons with islands. This change bakes water so that it is seamless, keeps its islands,
and lines up with bridges and banks.

## What Changes

- The water layers of the bake: label-only features (`physical`) and points dropped;
  polygons merged into one seamless set, intersected with the box, simplified, with
  holes kept; lines clipped and simplified with their kind; a merge that fails keeps
  the unmerged polygons and is counted.
- Two layers in the format: water polygons, and water lines with a kind code.
- Water figures in the bake report.
- The viewer draws water polygons and water lines in their place in the drawing order.
- Visual acceptance with water items per area, and regression of earlier views.

Out of scope: depth, shorelines styling, tides, ferry routes (dropped in change 07),
green areas.

## Capabilities

### New Capabilities

- `bake-water`: the rules that turn Overture water features into the two water layers.

### Modified Capabilities

- `city-file-format`: adds the water polygon and water line layers and the water kind
  table.
- `bake-report`: adds water figures.
- `viewer`: adds water drawing.
- `visual-acceptance`: adds the water items per area.

## Impact

- New code: `citybake.layers.water`; water drawing in the viewer.
- City files grow by two layers; golden files gain water with islands.
- Problems solved: seams in the ocean, label features drawn as water, rivers given only
  as lines, moats losing their islands.
