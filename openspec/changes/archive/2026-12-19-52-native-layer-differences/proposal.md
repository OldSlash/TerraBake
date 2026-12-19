# Proposal

## Why

Beside roads and rail, the native bake differs from the reference in a few cases of the
other layers and of the tiles chosen for an area. They were found by reading both bakers and
have not been run; where they apply, the native tiles differ without an error.

Problems the change solves (all read in both bakers):

- **Crossing markings.** For `crossing:markings` the native bake takes the part before the
  colon for every value; the reference takes exact values and a family only for zebra,
  ladder and lines, and everything else as "other". For a `crossing` value it does not
  list, the reference stops at "unknown"; the native bake goes on to `crossing_ref`.
- **Water lines and walls of several parts.** The distance a piece starts at counts, in the
  reference, the parts that are later dropped; in the native bake only the parts kept.
- **Buildings with `min_area_m2 = 0`.** The native bake repairs their geometry; the
  reference never repairs a building.
- **A building part that simplification splits.** The reference drops that part when the
  building has other parts; the native bake keeps every piece.
- **The first dataset of a row's sources.** The reference keeps the first entry even when
  its dataset is not given; the native bake takes the first that is given.
- **Tiles of an outline across strips.** The reference cuts the outline at the strip's
  meridians and then adds points along its edges; the native baker adds the points first,
  so the cut edges stay straight. Along 1 000 km of meridian the two differ by about 120 m
  (estimate from the curvature, not measured), and an area across strips can gain or lose
  tiles at a strip's border.
- **A raw column of another type.** The native bake reads text, 64-bit floats and 32-bit
  integers; a column of another Arrow type is read as empty, without an error, which would
  empty every class of a layer should a fetch ever write one.

## What Changes

- Each difference is first reproduced by a paired bake of both bakers; one that does not
  reproduce is recorded and dropped.
- The native bake maps crossing markings, counts the distances of pieces, treats buildings
  and takes the first dataset as the reference does.
- The native baker chooses the tiles of an outline across strips as the reference does.
- The native bake stops, naming the column, for a raw column of a type it does not read.

Out of scope: roads and rail (`51-native-segment-differences`) and the joins
(`49-native-join-differences`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native layers and the tiles of an area equal the reference's in
  the cases above.

## Impact

- `native/raw.rs`, `native/geometry.rs`, `native/lines.rs`, `native/grid.rs`; cases in
  `native/tests/offline.py`.
- `docs/native.md`.
- No file of the five test areas changes; this is checked in both tile modes.
