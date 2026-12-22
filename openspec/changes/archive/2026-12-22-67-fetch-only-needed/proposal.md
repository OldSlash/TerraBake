# Proposal

## Why

The fetch reads much more than an area needs (release 2026-12-16.0):

- **Footers.** It reads the footer of every source file of the ten types before it chooses row
  groups: 961 files, 872.8 MB on the first fetch of a release. Afterwards it reads, hashes and
  parses the same footers from the footer cache on every fetch. The files that really hold a
  row group of Tokyo have 19.9 MB of footers, those of Boston 16.8 MB.
- **Types.** It downloads three types a bake with the shipped settings does not read. Of
  Tokyo's 536 MB of row groups, `connector` and `building_part` take 41 MB and only
  `citybake inspect` counts them; `place` takes 70 MB and is read only for the optional
  fields `places` and `operating_status`, which are off by default.
- **Limits in the code.** The number of parallel requests, the size of a batch, the memory of
  the sort and the bucket's region can only be changed in the source.

More requests at a time are not the way to a faster fetch: ranges of a building file read with
4, 12 and 24 requests in flight gave 2.3, 2.1 to 2.9 and 2.0 to 2.3 MB/s (this machine and its
line). Fewer bytes are.

## What Changes

- The fetch reads the box of every source file from the release catalogue and reads the
  footers of the files whose box meets the region only. When the catalogue cannot be used for
  a type, it reads every footer of the type, as before.
- By default the fetch writes the seven types the bake reads. `place` is added when `places`
  or `operating_status` is on. `[types]` of `fetch.toml` adds `connector`, `building_part` or
  `place` by name.
- `inspect` works on a fetch without the three types and names what it did not count.
- A bake with `places` or `operating_status` on, over a fetch without `place`, stops before
  reading and says to fetch again.
- `[download]` of `fetch.toml` holds the requests at a time, the batch size, the memory of the
  sort and the bucket's region, with today's values as defaults.

Out of scope: the world plan, which keeps counting every footer and all ten types as its cold
upper bound; more requests at a time by default; downloading while DuckDB sorts; leaving out
columns (geometry is most of the bytes of nearly every type); the terrain fetch; resuming a
broken fetch; any change to a raw file's rows or to a baked byte.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `overture-fetch`: files chosen by the catalogue's boxes; the types written by default and on
  request; download limits in `fetch.toml`.
- `data-inspection`: an inspection of a fetch without the optional types.
- `game-tile-extras`: the places' source type fetched and required when a field needs it.

## Impact

- `native/acquire.rs`, `native/web.rs`, `native/raw.rs`, `native/analysis.rs`, `fetch.toml`,
  `native/panel_schema.json` with the viewer's copies of the settings
  (`viewer/settings.json`, `testdata/viewer/settings.json`), tests in `native/` and `devkit/`.
- `docs/fetch.md`, `docs/data-layout.md`, `docs/configuration.md`, `docs/packages.md`,
  `docs/world.md`.
- Existing raw folders stay valid. No file format, dependency or version changes.
