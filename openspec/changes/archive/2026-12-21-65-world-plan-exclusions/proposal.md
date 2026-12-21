# Proposal

## Why

The release check (`64-interim-release-check`) made the default world plan again with the
current baker, whose geometry runs on `geo` and `i_overlay` since `60-rust-geometry`, and
compared it with the plan made before with GEOS, from the same release (`2026-11-18.0`), the
same Natural Earth 5.1.2 outline and the same excluded countries (ATA, SYR, IRQ, as that plan
recorded them):

- 11 285 cells (93 543 tiles) appeared: 11 266 south of 60°S in Antarctica, 2 904 of them in
  the two rows at the South Pole, and 19 on the coast of Syria;
- 8 cells (82 tiles) vanished, in Antarctica at the prime meridian;
- cells 269 025 → 275 667, tiles 9 622 086 → 9 715 547.

The `world-bake` requirement "Plan of the land" says that no piece holds a tile of a cell whose
land lies in an excluded country alone; the cells that appeared break it. The plans by country
(JPN) and by boxes (Svalbard, the dateline, the Boston plans) were equal cell for cell, so the
fault lies in leaving out the excluded countries, which only the default rule and boxes use.

## What Changes

- The test that leaves out a land cell whose land lies wholly in the excluded countries is
  fixed, after its cause is found on the cells listed above.
- A synthetic world case reproduces the fault in the test suite: an excluded country that
  reaches the pole and shares a coast with the land.
- The default world plan and the box and country plans of the release check are made again
  and compared with the plans made with GEOS; every cell that still differs is explained.

Out of scope: resuming the release check (`64-interim-release-check` goes on after this
change); the other two findings of that check (the inspection's Osaka water figure and the
inputs of the reader's managed smoke test); the world panel's land mask
(`citybake-dev mask`), unless the cause is shared, in which case it is named for the owner;
world runs; Linux, postponed by the project's rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `world-bake`: "Plan of the land" gains scenarios for an excluded country at the pole and for
  a coast the land outline shares with an excluded country.

## Impact

- `native/world.rs` (and `native/planar.rs` if the cause lies there); a world case in
  `devkit/` with its recorded outputs in `testdata/expected/`; `docs/world.md` if the
  method it describes changes.
