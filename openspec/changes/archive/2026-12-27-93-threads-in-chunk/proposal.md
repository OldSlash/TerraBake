# Proposal

## Why

- **More workers multiply the memory of a city bake.** A worker takes a whole chunk with the
  road network of its 3 km margin, so four workers hold four networks that overlap: for
  10 × 10 km they read 484 km² of network, one common chunk 256 km².
- **The terrain bake runs on one thread.** `--workers` shortens only the gathering of the
  elevation tiles for the report, and the bake takes about twice as long as the city bake with
  four workers.

Measured on this machine (24 logical processors, 31.4 GB, 10 × 10 km, 4 chunks, point mode,
release build, one run each; the peak is the working set of the process):

| Bake | One worker | Shipped settings |
|---|---|---|
| City, Tokyo | 14.7 s, 265 MB | 4 workers: 5.5 s, 663 MB |
| City, Bangkok | 8.8 s, 176 MB | not measured |
| Terrain, Tokyo | 12.0 s, 73 MB | the same, one worker |
| Terrain, Bangkok | 10.3 s, 49 MB | the same, one worker |

The owner wants both bakes on several threads with a peak at most 20 % above that of one
worker today.

## What Changes

- The city bake takes one chunk at a time, and its workers share the work inside that chunk:
  the rows, the network, the unions and the encoding of the tiles.
- `[run] workers` and `--workers` name the threads inside a chunk, no longer the chunks baked
  at once. The shipped value and the value when left out go from 4 to 8.
- The terrain bake samples, encodes and writes the tiles of a chunk on several threads, 6 when
  `--workers` is not given, with one common store of decoded elevation tiles.
- The terrain report's figures are counted tile by tile, and the table of all grid points of a
  chunk goes (computed: 24 MB for 5 × 5 km at 5 m, 61 MB for 8 × 8 km).
- The estimate of time and memory follows the new rule and gets new measured figures.

**The ceiling.** With the default workers the peak of each bake of the five test areas is at
most 120 % of the peak of the one-worker bake before this change. For the areas measured:

| Bake | Ceiling | Estimate after the change |
|---|---|---|
| City, Tokyo | 318 MB | 275 to 300 MB, 4.5 to 5.5 s |
| Terrain, Tokyo | 88 MB | 77 MB, 2 to 2.5 s |
| Terrain, Bangkok | 59 MB | 53 MB, 2 to 2.5 s |

No baked byte changes, so the files grow by 0 bytes (0 %).

Out of scope: any change to a file format or a baked byte; the chunk size and the margin; the
compression level; the fetch, `join`, `publish` and the GLB export; the browser build, which
stays at one thread; a new dependency.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: what the workers share, their default, the memory they may add, the size warning
  and its estimates.
- `bake-terrain`: the terrain bake on several workers, its default and its memory.
- `bake-report`: the estimate beside the measurement with the new workers.
- `bake-settings-description`: the value of `workers` when left out.

## Impact

- `native/pipeline.rs`, `native/raw.rs`, `native/raw/`, `native/network.rs`, `native/geometry.rs`,
  `native/terrain/`, `native/lib.rs`, `native/estimate.rs`, `native/world.rs`, `native/panel/`,
  `native/panel_schema.json`, `bake.toml`, the recorded reports in `testdata/expected/`.
- `docs/bake.md`, `docs/terrain.md`, `docs/reports.md`, `docs/configuration.md`,
  `docs/packages.md`, `docs/native.md`, `docs/browser-bake.md`.
- Whoever sets `[run] workers` or `--workers` gets that many threads inside a chunk; the files
  stay the same.
