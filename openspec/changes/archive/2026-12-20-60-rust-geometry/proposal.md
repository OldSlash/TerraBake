# Proposal

## Why

The native baker's geometry runs on GEOS, a C++ library under LGPL-2.1, called through the
`geos` crate and taken as two DLLs out of the Shapely 2.2.0 wheel (GEOS 3.14.1). It was
chosen so that repairs, unions and crossings fell where the Python baker's Shapely put
them. With the Python baker gone that reason is gone, and GEOS costs:

- the project's only copyleft component, with its own licence duties in every package, its
  own requirement and its own exception in the project's rules;
- two DLLs and an import library generated at build time by `tools/native-env.ps1`,
  Windows-only;
- a C++ library inside a Rust baker.

`geo` 0.33.1 (MIT OR Apache-2.0) and its overlay library `i_overlay` 4.5.x (MIT) give every
operation the baker asks of GEOS (read from their sources in the local registry):
boolean operations with the non-zero and even-odd fill rules on integer coordinates,
DE-9IM relations with pattern matching, covers and intersects, buffers, Douglas–Peucker
simplification, areas, lengths, distances and segment intersections.

## What Changes

- The native baker computes its geometry with `geo` and `i_overlay` instead of GEOS:
  repairs, unions, differences and intersections on the unit grid, the tiles an outline
  meets, the world planner's cells, the report's figures, the crossings of decks.
- **BREAKING** (content, not the format): where a repair, a merge or a crossing falls
  differently, baked files change; the format and every reader stay. The changes are
  measured layer by layer on the five test areas and looked at in every named view.
- GEOS leaves the build, the packages, `licences.toml`, `THIRD-PARTY-NOTICES.md`, the
  `licensing` requirements and the project's rules; after this change the only libraries the
  baker loads from outside its crates are DuckDB, which stays for the fetch, and Arrow C++
  and Parquet, which write the Parquet files.

Out of scope: the reader, which never used GEOS; DuckDB; Arrow C++ and Parquet; the browser
viewer; Linux,
postponed by the project's rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `licensing`: the notices list no copyleft component; the GEOS requirement is removed.
- `native-map-jobs`: the native package holds no GEOS file.

## Impact

- `native/geometry.rs`, `grid.rs`, `areas.rs`, `world.rs`, `join.rs`, `network.rs`, `raw.rs`,
  `figures.rs`, `report.rs`, `extras.rs`; `Cargo.toml` and `Cargo.lock` (`geos` and
  `geos-sys` leave, `geo` 0.33.1 and the `i_overlay` it uses arrive, fetched once).
- `tools/get-native-deps.ps1`, `tools/native-env.ps1`, `tools/package-native.ps1`,
  `licences.toml`, `THIRD-PARTY-NOTICES.md`, `docs/native.md` and the topic documents that
  name GEOS; `AGENTS.md`.
- `testdata/expected/` where cases change; the five test areas baked again, the old files
  kept in `data/baked-before/60-rust-geometry/`.
