# Tasks

## 1. Branch and base

- [x] 1.1 Create `change/71-roads-first` from `main` with `70-code-cleanup` merged; check that
  `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted OpenSpec
  changes.
- [x] 1.2 Keep the base program, and with it bake into `data/71/before/`: the five test areas in
  both tile modes with `--ids`, and Osaka in point mode with the infrastructure layer, the road
  graph and every extra its fetch has the raw types for; verify that all eleven bakes exit 0.

## 2. Order and estimate

- [x] 2.1 Take the segments before the other raw types in `raw::run` of `native/raw.rs`, with a
  comment that gives the reason; leave `TYPES` as it is.
- [x] 2.2 Put the design's memory figures into `native/estimate.rs` and into the tests that state
  them (`native/estimate.rs`, `native/tests.rs`); verify that the tests of the spec's scenarios
  pass: 0.17 GB for a chunk of 8 × 8 tiles, 0.53 GB and 5 s for 100 tiles in four chunks.
- [x] 2.3 Search the recorded test reports and the panel's tests for the old figures and record
  them again; verify that they differ in the memory estimate only (`chunk_bytes`, `peak_bytes`
  and each chunk's `memory_bytes`).

## 3. Real data

- [x] 3.1 Repeat the bakes of 1.2 with the final build into `data/71/after/`; verify with
  `citybake-dev compare` and by SHA-256 that every file but the reports is the same, and that the
  reports differ only in times, memory and the memory estimate. Write each peak beside the
  estimate in `acceptance.md`.
- [x] 3.2 Bake Osaka and Tokyo in point mode with 4 workers, base and final build in turn, four
  times each; verify that the median peak is lower for both and that no median time rose beyond
  the spread of the base build, and write the medians down.
- [x] 3.3 Bake 100 × 100 km around Bangkok from its kept fetch once with each build, in the
  background; verify that the files are the same, and write both peaks beside the estimate.

## 4. Documents

- [x] 4.1 Update `docs/bake.md` (what a chunk reads and in which order, what the workers cost) and
  `docs/reports.md` (the estimate's figures, the computed examples, the measured large area, how
  far a dense area exceeds the estimate); verify by reading each changed passage against the code
  and `acceptance.md`.

## 5. Verification

- [x] 5.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings` and
  `cargo test --workspace --locked --release`; run `node --test "viewer/**/*.test.mjs"` and
  `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` as well,
  since the warning's line changes; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least another machine, a world run, and
  Linux (postponed by the project's rules).
