# Proposal

## Why

The code works, but some of it invites mistakes, and one fault costs the user time:

- **Settings without types.** The bake settings go through the code as JSON values read by
  string keys (163 places of the form `s["…"]`). A misspelt key compiles; `setting()` in
  `native/network.rs` even turns it into the height 0.
- **Flags that do nothing.** All 13 commands share one set of flags, so
  `citybake join tokyo --port 9` runs and says nothing about `--port`.
- **Classes named twice.** `classify` and `label` in `native/raw.rs` each hold the table that
  turns a feature's type, subtype and class into a layer and kind. A class added to one and not
  to the other gives a report that does not match the map.
- **One file of 2 621 lines.** `native/terrain.rs` holds the image decoding, the sampling, the
  bake, the credits, the notice and the join of the terrain.
- **A broken fetch starts from nothing.** An error in the last type throws away every type
  already written, over 1 GB for the test areas.

## What Changes

- The bake, terrain and fetch settings become typed structures, checked once when they are read.
- A flag the command does not read is a usage error.
- One function decides layer, kind and report labels.
- `native/terrain.rs` is split into modules, without a change to its code.
- A fetch that failed goes on from the types it had finished.

Out of scope: the JSON of file headers, manifests and reports, which stays as it is; the
decoding of columns in `reader/`; the viewer; subcommands with a new grammar; continuing within
a type or continuing a terrain fetch; any change to a baked byte or a report's figure.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `citybake-cli`: a flag that does not belong to the command is refused.
- `overture-fetch`: finished types kept after a failure and used by the next fetch.
- `world-bake`: a piece whose fetch was stopped goes on from the finished types.
- `native-map-workflows`: a fetch takes over the finished types of a leftover and removes the
  rest; every other leftover is removed as before.
- `bake-runs`: the partial folder of a stopped fetch step is gone on from, not removed.

## Impact

- `native/lib.rs`, a new `native/settings.rs`, every module that reads settings,
  `native/raw.rs`, `native/network.rs`, `native/terrain.rs` turned into a folder of modules,
  `native/acquire.rs`, `native/web.rs`, `native/ffi.rs`, `native/panel/jobs.rs`.
- `docs/ARCHITECTURE.md`, `docs/packages.md`, `docs/configuration.md`, `docs/fetch.md`,
  `docs/terrain.md`.
- A script that passes a flag its command never read stops with exit code 2.
