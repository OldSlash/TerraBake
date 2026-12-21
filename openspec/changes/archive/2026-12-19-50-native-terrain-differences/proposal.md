# Proposal

## Why

After `46-native-bake-fixes` the native terrain bake still differs from the reference in
cases the test areas do not reach. They were found by reading both bakers; one is recorded
in `docs/terrain.md`, one was seen in the bakes of 46.

Problems the change solves:

- **Terrain without the city.** The reference stops when the area has neither city tiles nor
  a joined city file ("Terrain bake needs the city files"); the native bake goes on and
  writes terrain without anchors (read).
- **No warning for a spacing finer than the data.** The warning, its report entry and its
  lines on the terminal ("Spacing finer than the data warned") are not in the native bake
  (read: the word does not occur in `native/terrain.rs` or `native/elevation.rs`).
- **A strip's tiles compared by less.** Before adding to a strip the reference compares the
  tool version, the spacing and the unit of the tiles there; the native bake compares the
  provider and the settings only, so a strip can mix tiles the reference keeps apart (read).
- **Sources the fetch lacks, in another order.** When points copied from several tiles of
  one chunk name two or more sources the fetch does not list, the native tile can list them
  in another order than the reference (recorded in `docs/terrain.md`).
- **Small differences.** A source name with a wildcard is matched only at its end by the
  native bake, by the shell's rule by the reference; a latitude beyond 85.0511° is clipped
  by the reference and stops the native bake; and where a tile is not covered at a strict
  level the two bakers name different first tiles (seen in the bakes of 46: `15/9921/12126`
  against `15/9921/12119`).
- **Every other tile of the strip is read whole.** As its last step a terrain bake reads in
  full every terrain tile of the strip that it did not write, in both bakers, to read its
  header (read: `refresh_other_tiles` and its native counterpart). Its time grows with the
  strip, not with the bake.

## What Changes

- Each difference is first reproduced by a paired run of both bakers; one that does not
  reproduce is recorded and dropped.
- The native terrain bake stops without city files, warns about a spacing finer than the
  data, and compares a strip's tiles as the reference does.
- The native bake lists sources, matches source names, clips the latitude and names the tile
  it stops for as the reference does.
- The native bake reads only the footer of the terrain tiles it did not write; the time is
  measured before and after on a strip of 500 tiles.

Out of scope: the terrain join (`49-native-join-differences`), terrain on fetched data
(`48-terrain-on-real-data`), and the reference's own reading of whole tiles.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native terrain bake equals the reference's in the cases above.

## Impact

- `native/terrain.rs`, `native/elevation.rs`, `native/codec.rs` (a header read from a file's
  end); cases in `native/tests/terrain_parity.py`.
- `docs/terrain.md` and `docs/native.md`.
- No terrain file of the five test areas changes; this is checked in both tile modes.
