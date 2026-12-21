# Proposal

## Why

The native (Rust) baker gives the reference's bytes on the five test areas, but a review of
its code against the Python reference and runs on this machine found places where it
differs outside those areas, one of which loses map objects without an error. These are
fixed while the Python baker is still there to compare with; a native-only project comes
after, on a native baker that can be trusted.

Problems the change solves (measured on this machine at branch tip `a369625`, Overture
release `2026-11-18.0`, unless marked):

- **Objects lost at a chunk's edge.** The native bake turns a chunk's rectangle into a box
  in degrees from its four corners; the reference follows the border at steps of 100 m. On
  a chunk that crosses its strip's central meridian the corner box ends short on the side of
  the pole: by 14.45 m at 35.7° N, 20.06 m at 45° and 34.63 m at 60° for a chunk 32 km wide
  (computed with the project's projection), against a read margin of 10 m. One such chunk
  at 47.2° N baked by both: the native bake lost 19 of 20 542 buildings, 1 of 558 trees and
  1 of 107 road points, and 6 of its 16 tiles differ from the reference. The world's
  settings (4 km tiles, 8 tiles a chunk side) give chunks of that width.
- **A tile index is back.** The native bake writes `tile-index.json` into every tile folder
  and the viewer trusts it before the folder's listing, so a tile placed by the reference
  baker or by hand is not shown. Since `44-no-tile-index` sets and strips are found by
  their files.
- **A terrain bake stops at the edge of fine elevation data.** The native bake refuses a
  tile the fetch did not ask for at every zoom; the fetch asks Mapterhorn's coarser zooms
  only under an absent tile, and the reference checks only the finest (read in both).
- **A line of points without height along that edge.** Where the reference does not stop,
  the grid points of a stored tile within half a pixel of an absent one get no data and the
  height 0, when the two lie under different coarser tiles: the fetch stores the coarser
  tile under the absent tile only (read in both; no terrain fetch on this machine has such
  an edge).
- **Ground anchors of terrain tiles go stale.** The native bakes do not take an anchor's
  points from the strip's terrain tile that holds them, do not bring other areas' terrain
  tiles up to date, do not answer a city bake in the terrain tiles, and the joined terrain
  file does not sample the anchors no tile holds (read in both).
- **A stalled request waits for ever.** With the shipped `fetch.toml` (both S3 timeouts 0)
  the native client sets no limit at all (read).
- **A stopped run leaves its folders.** Native staging and work folders have random names
  and are removed only by the process that made them; after a kill or a power loss the raw
  data of a piece stays on the disk (read).
- **Every start of a world run reads every tile.** A piece's marker no longer lets a run
  skip it. Reading a 4 km tile of Japan in full takes 6.73 ms (the reference's reader,
  second pass over 400 tiles chosen at random of 45 436): 306 s for Japan at every start,
  and 18 h for the world plan's 9 622 086 tiles (estimate: the same rate).
- **The native reader disagrees with the format's readers.** Of the 33 damaged city files
  of `testdata/damaged`, all of which the reference reader refuses, the native reader
  decodes 23; of the 18 golden city files it fails on 2, one with a layer code it does not
  know and one whose segment rows lack the columns they do not need (`citybake-rs dump` on
  each file). The result it gives a game holds neither the cut anchors nor the rows without
  a ground anchor, without which decks dip to the ground at tile borders, nor the credit
  line and the licence of the file (read).
- **Stacked roads keep no clearance.** Two edges along the same line are taken as not
  crossing by the native bake; the reference raises the upper deck (read in both).
- **Settings reach the header as typed.** The native header copies the settings tables, so
  an unknown key or another order of infrastructure types changes the bytes; a coordinate
  unit small enough to pass the cut's range is not refused (read in both).
- **The reference does not start.** `bake.toml` names four `[extras]` keys only the native
  baker knows, the reference refuses the file, and 364 of 1 752 tests fail or error
  (`pytest` without fetched data). `cargo clippy -- -D warnings` fails on one line with
  rustc 1.99.1, and `reader/target/` is not ignored.

## What Changes

- The native bake reads a chunk's raw rows by the box of the rectangle's border, at steps
  of 100 m, and checks its fetch by the same box.
- **BREAKING** The native bake writes no `tile-index.json`, and the viewer finds a set's or
  a strip's tiles from the folder's listing alone.
- The native terrain bake stops for a tile the fetch did not ask for only at a level the
  fetch asks over its whole region; the terrain bake requirement says which levels those
  are.
- Both terrain fetches store, beside the coarser tile under an absent Mapterhorn tile, the
  coarser tiles under the stored tiles that touch it, so that the points along the edge get
  their height from the coarser zoom.
- The native terrain bake, city bake and terrain join treat ground anchors as the
  reference does.
- Native requests have a connect limit and a limit on the wait for data when the settings
  give none.
- Native staging and work folders get names fixed by what they stage, are held by a lock,
  and a leftover is removed by the next run that stages the same thing.
- **BREAKING** A world run skips a piece that has its marker without reading its tiles, in
  both bakers; a new option reads marked pieces again.
- The native reader reads and refuses the files the format's readers read and refuse, and
  on request its result ends with the cut anchors, the rows without a ground anchor and the
  header.
- The native bake takes two edges along the same line as crossing, as the reference does.
- The native header holds the settings in the reference's form, and the native bake refuses
  coordinates beyond the cut's range.
- The reference baker reads the four native-only `[extras]` keys and stops when one is on,
  and the native panel lists the five other keys too, which its schema lacks.
- GEOS stays a separate library file of the native baker, recorded as such; the reader's
  package holds none.
- The clippy line and the ignore rule are fixed.

Out of scope:

- Removing the Python baker, moving the files the native build embeds out of `src/`, and
  keeping the reference's results as fixtures for a native-only test.
- Writing Parquet with the Rust `parquet` crate instead of Arrow C++. It changes the bytes
  of every file, so its cost is measured on the five test areas first.
- Replacing GEOS, a build for Linux, and replacing the PowerShell build scripts.
- Other differences from the reference found by reading both, among them: footways counted
  light by class, `[heights]` keys of 0 refused, multi-part segments baked, crossing
  markings, the join's edge cases, and the terrain join held whole in memory.
- Baking the world.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-byte-parity`: the rows a chunk reads, the settings in the header, and the
  coordinate range, as the reference.
- `tile-bake`: the staged city tile index is removed.
- `viewer`: a tile set is loaded from the folder's listing.
- `bake-terrain`: the levels at which a tile the fetch did not ask for stops the bake.
- `terrain-fetch`: the coarser tiles stored where a Mapterhorn tile is absent.
- `native-map-workflows`: the world resume by markers, limits on requests, leftovers of a
  stopped run, and ground anchors in native terrain work.
- `world-bake`: a marked piece is skipped; an option reads it again.
- `native-map-jobs`: the files the native reader reads and refuses, and the header facts in
  its result.
- `segment-heights`: edges along the same line cross.
- `game-tile-extras`: the reference baker and the fields only the native baker bakes.
- `licensing`: GEOS as a separate library file of the native baker.

## Impact

- Native code: `native/raw.rs`, `pipeline.rs`, `terrain.rs`, `web.rs`, `acquire.rs`,
  `world.rs`, `world/regions.rs`, `publish.rs`, `network.rs`, `grid.rs`, `lines.rs`;
  reader: `reader/src/codec.rs`, `select.rs`, `abi.rs`, `reader/worldmaps_reader.h`,
  `native/unity/MapReader.cs`.
- Reference code: `src/citybake/settings.py` (the `[extras]` keys), `src/citybake_cli/world.py`
  (markers), `src/citybake_cli/terrain_fetch.py` (coarser tiles); the native counterpart of
  the last is `native/elevation.rs`.
- Viewer: `viewer/folders.js`, `viewer/tiles.js` and their tests.
- Settings: the comments of `fetch.toml`; no new key.
- Files of a bake: one file fewer per tile folder (`tile-index.json`); no change to a city,
  terrain or side file of the five test areas, which is checked in both tile modes.
- A terrain fetch stores a few coarser tiles more along an edge of fine Mapterhorn data, and
  terrain tiles baked from such a fetch differ along that edge from those baked before.
- The reader's C interface gains one request flag; its version and its result without the
  flag stay as they are.
- Documents: `docs/native.md`, `docs/world.md`, `docs/terrain.md`, `docs/fetch.md`,
  `docs/data-layout.md`, `docs/viewer.md`, `docs/game-map-data.md`, `docs/testing.md`,
  `reader/README.md`, `THIRD-PARTY-NOTICES.md`, `licences.toml`; the GEOS line of
  `AGENTS.md`.
- No dependency is added and no version changes.
