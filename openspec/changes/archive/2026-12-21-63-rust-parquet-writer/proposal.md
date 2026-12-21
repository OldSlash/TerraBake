# Proposal

## Why

The baker writes every Parquet file it makes (city, terrain, source tables, optional fields)
through Arrow C++: `native/arrow_writer.rs` hands Arrow batches to `native/arrow_bridge.cpp`,
which calls the Parquet writer of `arrow.dll` and `parquet.dll`. Those two libraries and the two
Microsoft runtime files they load are taken from a Python package, the PyArrow 26.0.1 wheel on
PyPI (`tools/get-native-deps.ps1`). They were chosen so that the native baker's files equalled
the Python baker's byte for byte; the Python baker is gone, and with it that reason. They cost:

- a file fetched from Python's package index, which the owner has ruled out: the project takes
  nothing from Python's packages;
- `msvcp140_atomic_wait-<hash>.dll`, a Microsoft runtime file that the wheel's build modified
  (its import table rewritten), which Microsoft's terms do not let the packages hand on;
- a C++ translation unit, the C++ toolchain and runtime for it, and 26 MB of libraries in every
  package of the baker;
- a package that does not start on a Windows without the Visual C++ Redistributable: the
  program and its libraries load `MSVCP140.dll`, `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll`,
  which the baker's package does not hold (`dumpbin /dependents`).

The `parquet` crate (Apache-2.0), already in the build for reading, writes Parquet from Arrow
batches with every setting the file formats state: ZSTD at a chosen level, no dictionary,
PLAIN encoding (read in its `WriterProperties`). At 57.3.3 it builds a new level-19 zstd
encoder for every page, which made the bakes 15 to 23 times slower than with Arrow C++
(measured on the five test areas: the point bake 342.6 s against 15.4 s); its latest release,
60.2.0, keeps one `zstd::bulk::Compressor` per column writer (read in its released source), so
the owner chose to take that release.

## What Changes

- The baker writes Parquet with the `parquet` crate behind the same `Writer` interface;
  `native/arrow_bridge.cpp` and the C++ part of `build.rs` leave.
- `parquet` and the `arrow-*` crates go from 57 to their latest release 60.2.0 in the baker,
  the reader and the developer kit, as the owner asked; the bakes must not be slower than with
  Arrow C++.
- **BREAKING** (content, not the format): every Parquet file the baker writes changes its
  bytes, since another writer lays out pages and footers differently; the decoded content of
  every file stays the same, which the committed dumps and the five test areas in both tile
  modes show. The files of the five areas are baked again; the old ones are kept in
  `data/baked-before/63-rust-parquet-writer/`.
- Arrow C++, Parquet and the PyArrow wheel leave `tools/get-native-deps.ps1`,
  `tools/native-env.ps1`, the packages, `licences.toml` and `THIRD-PARTY-NOTICES.md`.
- The Rust code links the C runtime statically, so no package holds or needs a Microsoft
  runtime file: every library a packaged program or DLL loads is in the package or part of
  Windows.

Out of scope: the file formats and their readers (the formats state no writer and keep
`format_version` 0); DuckDB, which stays for the fetch; the viewer; a version change of any
crate beyond `parquet` and the `arrow-*` crates it takes; Linux, postponed by the project's
rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `native-map-jobs`: the baker writes Parquet in Rust and loads no library beside the
  program but DuckDB's; the packages need no separately installed runtime; native libraries
  are fetched only from their publishers.

## Impact

- `native/arrow_writer.rs`, `native/arrow_bridge.cpp` (removed), `build.rs`, `Cargo.toml`
  (the `cc` build dependency, if nothing else needs it; no version changes), a new
  `.cargo/config.toml` for the static C runtime.
- `tools/get-native-deps.ps1`, `tools/native-env.ps1`, `tools/package-native.ps1`,
  `tools/package-desktop.ps1`, `licences.toml`, `THIRD-PARTY-NOTICES.md`.
- `testdata/` fixtures written again (their dumps unchanged), `testdata/expected/` recorded
  again.
- `docs/ARCHITECTURE.md`, `docs/native.md`, `docs/packages.md`, `docs/configuration.md`,
  `docs/city-file.md`.
- `data/baked/` of the five test areas baked again.
