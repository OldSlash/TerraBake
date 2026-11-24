# Proposal: 14 bake walls

## Why

The city files hold no walls. The palace in Tokyo and the castle in Osaka are walled
grounds inside moats, and walls stand in gardens, along embankments and around grounds
everywhere else; the map shows none of them. After change 11 the raw data holds
Overture's walls: in Tokyo 537 walls, 352 retaining walls and 15 city walls; in Osaka 680
walls and 388 retaining walls (measured on a read of the `infrastructure` type for both
boxes, release `2026-11-18.0`). Few carry a height: 107 and 21 walls and 27 and 12
retaining walls in the two boxes. The owner decided on 2026-11-23 that walls take a
default height by kind where the data has none, from simple real values, and are judged
from pictures. Fences and hedges are not wanted.

Problems this solves:

- No wall, retaining wall or city wall in any city file.

## What Changes

- A new layer `walls` (code 7): walls, retaining walls and city walls from
  `infrastructure`, as lines; a polygon wall becomes its outline.
- A height for every wall: the data's height where given, otherwise a default by kind.
  The height source is stored with the existing codes (measured, class default).
- Wall figures in the bake report.
- The viewer draws walls as thin bodies standing on the ground, one mesh.
- New named views of the palace walls in Tokyo and the castle walls in Osaka, with wall
  items to judge them by.

No rule looks at where a wall stands (along water, in a park, in an area of a given
name): the map is general, and the heights come from the data and the wall's kind alone.
The palace and castle walls, mapped as retaining walls without a height, are therefore as
low as any retaining wall.

The format version stays as it is; the owner decides whether to raise it.

Out of scope: fences, hedges, guard rails, kerbs and gates; which side of a retaining wall
is higher (there is no terrain to raise); bridge outlines and platforms; heights from
anything but the data and the kind.

## Capabilities

### New Capabilities

- `bake-walls`: the rules that turn Overture's walls into the wall layer, with heights.

### Modified Capabilities

- `city-file-format`: the layer code and the wall layer with its kind table and columns.
- `bake-report`: wall figures.
- `viewer`: walls drawn.
- `visual-acceptance`: wall items per area and the new views.

## Impact

- Code: a new layer module of the bake reading `infrastructure`; the format's schema,
  writer, both readers and dumps; the viewer.
- File size, measured on an emulation (the city files of change 10 written again by the
  project's writer with the layer added): +74.7 KB for Tokyo (904 walls, 3 778 vertices
  at a 0.5 m tolerance) and +76.9 KB for Osaka (1 068 walls, 4 282 vertices); about
  31 KB of each is the fixed cost of a new layer's row groups.
- Draw calls: one more.
- `bake.toml` (`[walls]`: a wall tolerance and the heights by kind), `docs/ARCHITECTURE.md`.
- Depends on change 11 for the raw `infrastructure` files.
