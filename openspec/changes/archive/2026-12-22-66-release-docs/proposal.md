# Proposal

## Why

A read-only review of the tracked documentation on `main` (8c0d80b), made before the interim
release is handed on, found that files the release archives ship or name tell a reader what is
no longer true, and that the topic documents still carry the names of the removed
implementation:

- `native/USAGE.md`, shipped in the baker's archive, says to copy eight DLLs and to keep Arrow
  and Parquet together; the package holds two DLLs, `citybake_native.dll` and `duckdb.dll`.
- No tracked document gives the steps that make `citybake-Windows-x64.zip`,
  `worldmaps-reader-Windows-x64.zip` and `SHA256SUMS.txt`, which `docs/interim-release.md`
  names; `tools/package-native.ps1` only stages folders.
- `reader/README.md`, shipped in the reader's archive, says `citybake-dev fixtures` writes the
  inputs of the managed reader test; it writes the fixtures of `testdata/`, and no document says
  how the C# programs of `native/tests/` are compiled and run.
- About 125 code names in ten topic documents exist nowhere in the tracked source (for example
  `BakeSettings.header_dict()`, `ieeemath.norm`, `CityWriter`, `ByteSink`, `kill_tree`; eight
  sampled names found in `docs/` and in none of `native/`, `devkit/`, `reader/`).
- `docs/bake-server.md` describes a stopped run as a killed process tree, while the steps run
  in the program's own process; `docs/bake.md` and `docs/reports.md` name memory fields the
  baker does not write; `docs/configuration.md` leaves out `[extras]`; `docs/packages.md`
  lists the flags of `fetch` and `publish` in part; `docs/city-file.md` opens with how the
  format was once chosen.
- `README.md` puts "What this is" fourth, leaves the reader's tests and the native program's
  Node tests out of its checks and `world.toml` out of its settings; `native/USAGE.md` carries
  the same title as the desktop client's `native/START.md`.

## What Changes

- `native/USAGE.md` names the two DLLs of the package, takes a title of its own and says where
  the verification depths and the optional fields are described.
- `docs/native.md` gains the steps that make the three release archives and their checksums
  (stage, pack with forward-slash entry names, write `SHA256SUMS.txt`), and
  `docs/interim-release.md` points to them.
- `reader/README.md` says what the managed reader test reads and how the C# programs are
  compiled and run, or no longer names a tool that does not write those inputs.
- Every code name in the topic documents is the current Rust name or is removed; the stop of a
  run, the report's memory fields, `[extras]`, the flags of `fetch` and `publish` and the opening
  of `docs/city-file.md` describe the current state.
- `README.md` opens with what the project is, lists every check and every settings file.
- Wording that describes history in current-state documents is restated as the current state.
- The three release archives are made again from `main`, since three files they ship change.

Out of scope: a tool that writes the inputs of the managed reader test; the dated reports under `docs/reports/` (dates missing in six of them) and names of
ignored files in the archived OpenSpec changes; a minimum Rust version; any change to code, a
format or a spec.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None: documents only; no requirement changes, so the change declares `skip_specs`.

## Impact

- `README.md`, `native/USAGE.md`, `reader/README.md`, `docs/interim-release.md`,
  `docs/native.md`, and the topic documents `docs/terrain.md`, `docs/bake-layers.md`,
  `docs/tiles.md`, `docs/geometry.md`, `docs/join.md`, `docs/bake.md`, `docs/reports.md`,
  `docs/bake-server.md`, `docs/configuration.md`, `docs/city-file.md`, `docs/fetch.md`,
  `docs/packages.md`.
- `releases/` (ignored by git): the three archives and `SHA256SUMS.txt` made again.
