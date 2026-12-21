# Proposal

## Why

The native join still differs from the reference in cases the test areas do not reach. One
was seen in the bakes of `46-native-bake-fixes`; the others were found by reading both
bakers and have not been run.

Problems the change solves:

- **A grid join stops where the reference joins.** In a grid whose `set.json` has a terrain
  part, the native join of an area without terrain tiles (Kamikōchi) stops on a missing
  terrain tile; the reference joins the city alone (seen in the bakes before and after 46:
  four files of the reference's grid folder have no native counterpart).
- **Pieces at the same distance.** Among pieces of a line at equal distance the reference
  puts first the one the line goes on with; the native join does not, so a line can come
  out as two rows instead of one (read).
- **Two nodes on one joined vertex.** The reference stops; the native join keeps the first
  and goes on (read).
- **A part without area in a union.** The reference drops that part and merges the rest;
  the native join leaves the whole group unmerged (read).
- **A block that does not divide the tile edge.** The reference refuses the settings when
  they are read; the native baker bakes first and refuses at the join (read).
- **A large terrain join.** The native join holds the whole joined raster and refuses more
  than 100 million points; the reference joins a band of blocks at a time, as the terrain
  bake requirement "Terrain joined block by block" says (read).

## What Changes

- Each case is first reproduced by a paired run of both bakers; one that does not reproduce
  is recorded and dropped.
- The native join joins the city of an area that has no terrain tiles.
- The native city join orders pieces, refuses two nodes on a vertex and merges around a part
  without area as the reference does.
- The native baker refuses a block that does not divide the tile edge when it reads the
  settings.
- The native terrain join works band by band and has no limit on the points of the joined
  file.

Out of scope: the other differences of the bake (`51-native-segment-differences`,
`52-native-layer-differences`) and of the terrain bake (`50-native-terrain-differences`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native joins equal the reference's in the cases above.

## Impact

- `native/join.rs`, `native/terrain.rs` (the terrain join), `native/lib.rs` (settings);
  cases in `native/tests/offline.py` and `native/tests/terrain_parity.py`.
- `docs/join.md` and `docs/native.md`.
- No file of the five test areas changes; this is checked in both tile modes.
