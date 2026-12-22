# Tasks

## 1. Branch and base

- [x] 1.1 Create `change/69-road-reading` from `main` with `68-bake-workers` merged; check that
  `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted OpenSpec
  changes.
- [x] 1.2 With the base build, bake the five test areas in both tile modes into
  `data/69/before/`, and Tokyo and Osaka five times each with four workers; verify that all exit
  0 and write the median times and peaks in `acceptance.md`.

## 2. Reading

- [x] 2.1 Filter the rows by their box before the other columns are decoded, for every raw type,
  in `native/raw.rs`; verify with a test that the rows taken, their order and the report's read
  figures equal the old ones on a synthetic file with rows on, inside and outside the box's
  edges.
- [x] 2.2 Add tests for flags, levels, widths, access and connectors that are empty, null, not a
  list, or hold entries of the wrong kind, with the present code's results; then parse each
  column once in `native/network.rs` and verify that the tests still pass.
- [x] 2.3 Repeat the timed bakes of 1.2; verify that the medians did not rise, and write them
  down.

## 3. Shared reading

- [x] 3.1 Read the segments of a batch once and hand them to its chunks; repeat the timed bakes
  and keep the code only if it meets the design's measure. Verify by the figures in
  `acceptance.md`, and, if it is taken out, that `git diff` shows nothing of it.

## 4. Same files

- [x] 4.1 Bake the five test areas again in both tile modes into `data/69/after/`; verify that
  every tile, side file, `set.json` and notice has the SHA-256 of `data/69/before/` and that the
  reports are equal without their run times and memory figures.
- [x] 4.2 Update `docs/bake.md` and `docs/bake-layers.md` where they say how rows are read; verify
  by reading each changed passage against the code.

## 5. Verification

- [x] 5.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings` and
  `cargo test --workspace --locked --release`; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least a bake of 100 × 100 km, a world
  run, and Linux (postponed by the project's rules).
