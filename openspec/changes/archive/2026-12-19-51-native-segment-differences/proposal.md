# Proposal

## Why

The native bake of roads and rail still differs from the reference in cases the test areas
do not reach. They were found by reading both bakers and have not been run; where they
apply, the native tiles differ from the reference's without an error.

Problems the change solves (all read in both bakers):

- **Light lines.** The reference counts a line as light when its deck is thinner than
  `deck_thickness_m`; the native bake counts footways, paths, cycleways and steps as light
  whatever the settings. With `light_deck_thickness_m` at or above `deck_thickness_m` the
  heights differ.
- **Settings of 0 in `[heights]`.** The reference asks for more than 0 only for the grades
  and `reach_m`; the native baker refuses 0 for every key, among them `low_bridge_m`.
- **Segments of several parts.** The reference drops a segment whose geometry is not one
  line; the native bake writes each part as a row with the same identifier.
- **A stretch that is not a pair of numbers.** The reference drops a rule whose `between`
  is malformed; the native bake applies it to the whole segment.
- **Links.** The reference marks a link only where the subclass is not given, for any flag
  entry; the native bake also where the subclass is a name it does not know, and only for
  entries with a stretch.
- **Knees and humps.** The reference rounds the distance of an added knee or hump to six
  decimals before it adds the vertex; the native bake does not, so a vertex can come out
  one unit away.
- **A loop smaller than the tolerance.** Where simplification leaves only the two ends of a
  closed line, the reference keeps the line as it was; the native bake drops it.

## What Changes

- Each difference is first reproduced by a paired bake of both bakers; one that does not
  reproduce is recorded and dropped.
- The native baker reads `[heights]` and counts light lines as the reference does.
- The native bake drops segments of several parts and malformed stretches, and marks links,
  as the reference does.
- The native bake rounds the distances of knees and humps as the reference does, and keeps a
  line that simplification would reduce to its ends.

Out of scope: the other layers (`52-native-layer-differences`) and the joins
(`49-native-join-differences`).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native segments equal the reference's in the cases above.

## Impact

- `native/network.rs`, `native/raw.rs`, `native/lines.rs`, `native/lib.rs` (settings); cases
  in `native/tests/offline.py`.
- `docs/native.md`.
- No file of the five test areas changes; this is checked in both tile modes.
