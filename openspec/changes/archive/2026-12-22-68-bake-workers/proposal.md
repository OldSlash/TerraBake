# Proposal

## Why

- **One worker by default.** `citybake bake` bakes one chunk at a time unless `--workers` is
  given, and the default cannot be set in a file. Measured on this machine (24 logical
  processors, 10 × 10 km, 4 chunks, point mode, release build, one run each):

  | Area | 1 worker | 2 workers | 4 workers |
  |---|---|---|---|
  | Osaka | 12.55 s, 264 MB | 7.71 s, 397 MB | 4.55 s, 695 MB |
  | Tokyo | 13.41 s, 319 MB | 7.92 s, 503 MB | 5.18 s, 716 MB |
  | Bangkok | 9.72 s, 193 MB | – | 3.45 s, 506 MB |
  | Boston | 8.47 s, 244 MB | – | 3.79 s, 581 MB |

- **An estimate that is far off.** The size warning's figures come from an earlier bake: they
  give Tokyo 74 s and 374 MB per chunk, whatever the workers. The same four numbers stand in
  the code three times (`native/report.rs` twice, `native/panel/preview.rs` once).
- **A warning that is not printed.** The specification says that `fetch` and `bake` print the
  size warning to standard error. They print nothing; only the panel's check shows it.

## What Changes

- `[run] workers` in `bake.toml` sets how many chunks a bake takes at once, 4 when left out.
  `--workers` goes before it. The setting is written into no file the bake makes.
- The panel offers the setting and leaves its `workers` option empty by default.
- The estimate uses new measured figures, takes the workers into account, and stands in one
  place in the code.
- `fetch` and `bake` print the size warning the specification asks for.

Out of scope: the workers of `fetch`, `inspect`, `bake-terrain`, `join` and `publish`, which keep
their defaults; the chunk size; estimates of the download or of the terrain bake; making the
bake itself faster; any change to a baked byte.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: the workers' default from the settings; the size warning's time, memory and
  measured basis.
- `bake-settings-description`: the `workers` option without a value of its own.
- `bake-report`: the estimate beside the measurement, with the workers.

## Impact

- `native/lib.rs`, `native/pipeline.rs`, `native/report.rs`, `native/world.rs`,
  `native/acquire.rs`, `native/panel/`, `native/panel_schema.json`, `bake.toml`, the viewer's
  copies of the settings, the recorded reports in `testdata/expected/`.
- `docs/bake.md`, `docs/configuration.md`, `docs/packages.md`, `docs/native.md`,
  `docs/reports.md`, `docs/world.md`.
- A bake with the shipped settings needs about 0.4 GB more memory than before on a test area.
