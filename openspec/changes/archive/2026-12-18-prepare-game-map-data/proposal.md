# Proposal

## Why

A game needs to read selected layers of a prepared map without installing the baker or parsing Parquet in C#. Today the Unity wrapper copies whole files, world jobs can reread the same remote metadata, and a known grid seam discrepancy can reach a game unless the result is checked before release.

## What Changes

### P0 — read and validate the existing tiles

- **1. Select layers.** Read just the requested city row groups from a file or memory, with integrity checks and explicit coverage of what was checked.
- **2. Separate the reader.** Ship a standalone Rust reader without the acquisition, geometry processing, native writer or desktop stack. Keep the existing full toolkit working.
- **3. Serve typed C# data.** Expose asynchronous Unity-compatible calls that return geometry, attributes and coordinate metadata through a small native interface.
- **4. Reuse Overture metadata.** Share verified Parquet footers across planning and piece fetches. Report transferred bytes separately from cold estimates.
- **5. Close seam gaps.** Reproduce the recorded deck mismatch, correct its cause where present and verify neighbouring tiles across separate runs and resumes.

### P1 — opt into richer data and publish stable releases

- **6. Street names.** Share repeated primary road names through a per-tile dictionary.
- **7. Places.** Offer a separate point layer with source categories and available names.
- **9. Building details.** Allow roof shape, facade material and floor count independently. Preserve missing values and report actual coverage.
- **10. Dataset releases.** Publish checked snapshots with stable identifiers and compatibility metadata so a game can pin the dataset it was built against.

Keep the existing Parquet layout. Optional data defaults to off and can be selected independently at bake and read time. The existing full-file API stays available.

**Out of scope.** Defer item 8, settlement search, until game integration. Also defer a custom binary format, new coordinate encoding, tile availability bitmaps, PMTiles, hosting, runtime streaming, renderer work and mobile distribution. No change to existing tool, file-format or ABI version numbers.

## Capabilities

### New Capabilities

- `game-tile-extras` defines optional tile attributes and point data, feature association and handling of missing source values.
- `map-publication` defines dataset identity, validation, immutable local publication and release selection.

### Modified Capabilities

- `native-map-jobs` distinguishes full-load checks from selective reads and adds a standalone reader with typed C# results.
- `overture-fetch` reuses verified source footers across jobs and accounts for actual downloads.
- `tile-bake` protects matching same-strip edges across independently baked pieces.
- `world-bake` includes requested extra data in completion checks and recovery.

## Impact

The change touches the Rust and Python pipelines, native packaging and C# bindings, settings and presets, the independent JavaScript reader, conformance tests and documentation. The game consumes local files or supplied bytes. Publishing operates on a separate destination and leaves existing working grids and released datasets usable.
