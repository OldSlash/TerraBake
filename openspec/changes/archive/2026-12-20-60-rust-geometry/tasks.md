# Tasks

## 1. Branch

- [x] 1.1 Create `change/60-rust-geometry` from `feature/python-to-rust` with
  `58-remove-python` merged; check that `git log -1` shows its tip and `git status`
  lists nothing but uncommitted OpenSpec changes.

## 2. Geometry on `geo` and `i_overlay`

- [x] 2.1 Fetch once from crates.io the crates `geo` 0.33.1 needs (the owner allowed it), with
  no version of `Cargo.lock` changed; read and probe the integer overlay of `i_overlay` at
  the version `geo` 0.33.1 uses (4.5.x, one version in the build) (fill rules, coordinates near
  2^29, collinear and touching edges) and `geo` 0.33.1's `Relate`, `Covers`, `Buffer` and
  `Simplify`; add both crates at those versions; write what was read and probed in
  `acceptance.md`.
- [x] 2.2 Replace GEOS in the tile test and the area and world predicates (`grid.rs`,
  `areas.rs`, `world.rs`); verify that the test suite's outline cases keep their recorded
  tile lists and the world plan cases their cells.
- [x] 2.3 Replace GEOS in clipping, repair, union and difference on the unit grid and
  simplification (`geometry.rs`, `raw.rs`, `join.rs`); verify that every case of the test
  suite bakes, that no written polygon is invalid or of zero area, and list the cases whose
  outputs change.
- [x] 2.4 Replace GEOS in the deck crossings (`network.rs`); verify that the segment cases'
  heights hold, the road drawn on a railway at 7.5 m.
- [x] 2.5 Replace GEOS in the report's figures and the optional fields (`figures.rs`,
  `report.rs`, `extras.rs`); verify that the reports differ only in the figures this change
  names.
- [x] 2.6 Remove the `geos` crate, the GEOS download of `tools/get-native-deps.ps1`, the
  import library of `tools/native-env.ps1`, the GEOS files and the reader package's GEOS
  guard of `tools/package-native.ps1`, and GEOS from `licences.toml` and
  `THIRD-PARTY-NOTICES.md`; verify that the staged package holds no `geos*.dll` and that
  `dumpbin /dependents` of the program and the DLL names no library but DuckDB's, Arrow's,
  Parquet's, Windows'
  and the Microsoft runtime's.

## 3. Expected outputs and documents

- [x] 3.1 Record the expected outputs again with `CITYBAKE_RECORD=1`; list in `acceptance.md`
  each case whose files changed and why.
- [x] 3.2 Update `docs/native.md` and the topic documents that name GEOS, and `AGENTS.md`'s
  rule on copyleft dependencies (no exception left), as the owner ordered.

## 4. The test areas

- [x] 4.1 Bake the five test areas once in point mode and in grid mode; compare with the
  bakes before this change per area, mode, layer and kind: the features, vertices, area or
  length, the tiles whose files differ and the features that appear or vanish; write the
  tables and the bakes' times beside the times before in `acceptance.md`; move the five
  areas' old files in `data/baked/` to `data/baked-before/60-rust-geometry/` and put the new
  point sets in their place.
- [x] 4.2 Check every grid strip with `citybake-dev seams`; verify that no border fails.
- [x] 4.3 Shoot every named view of the five test areas; open every PNG; judge each against
  the `visual-acceptance` spec and the visual acceptance list, one row per view in
  `acceptance.md`; name every view not taken.

## 5. Verification

- [x] 5.1 Run the checks of `AGENTS.md` once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, `node --test "viewer/**/*.test.mjs"` and the
  two Node tests of the native program; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested.
