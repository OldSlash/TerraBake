# Proposal

## Why

Three things were left behind by the changes before this one:

- **A strip without a tile.** For an area whose outline crosses a strip but covers none of
  its tiles, the native baker stops with "no tiles", where the reference leaves that strip
  out and bakes the others (read in both while `52-native-layer-differences` was made).
- **A check that checks nothing.** `native/tests/verification.test.mjs` asserts that no
  folder whose name starts with `.stage-` is left after a bake. Since
  `46-native-bake-fixes` the native baker stages under `.<id>.partial` with a lock
  `.<id>.lock`, so the assertion can no longer fail.
- **A wrong sentence.** The acceptance of `53-reader-for-a-game` says Unity is not
  installed on this machine; it is. What was not done is a run in a built Unity player.

## What Changes

- The native baker leaves out a strip that holds none of the area's tiles, as the reference
  does; a paired case shows it.
- The native baker counts a tile as the reference does: the interior of the outline's part
  meets the interior of the tile's square (DE-9IM `T********`), so a part that rounds to a
  line inside a tile counts it; a paired case shows it.
- An outline that meets no tile stops the native baker with the reference's message; a
  paired case shows it.
- `native/tests/verification.test.mjs` checks that no staging folder or lock of either form
  is left, and builds its own fixture from a tracked script, so that it runs from a clean
  checkout.
- The sentence in the archived acceptance of 53 is corrected.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the native baker leaves out a strip without a tile, counts a tile and
  stops on an outline without a tile as the reference does.

## Impact

- `native/grid.rs` (the tiles of an outline per strip), `native/lib.rs` (the message); cases
  in `native/tests/offline.py`.
- `native/tests/verification.test.mjs` and the script that builds its fixture.
- `openspec/changes/archive/2026-12-19-53-reader-for-a-game/acceptance.md`.
- No file of the five test areas changes.
