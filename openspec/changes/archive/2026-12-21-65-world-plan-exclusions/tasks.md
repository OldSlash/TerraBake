# Tasks

## 1. Branch

- [x] 1.1 Create `change/65-world-plan-exclusions` from `feature/python-to-rust` with
  `63-rust-parquet-writer` merged; check that `git log -1` shows its tip and `git status` lists
  nothing but uncommitted OpenSpec changes.

## 2. Cause and fix

- [x] 2.1 Read, for the cells the design lists, the land's and the excluded countries' `Cells`
  flags and the area `bare` finds, with the current build; write in `acceptance.md` each cell
  with its flags, the area and the cause they show.
- [x] 2.2 Add the synthetic world case the design describes; verify that it fails on the
  current build, naming the cells it takes wrongly.
- [x] 2.3 Fix the cause in `native/world.rs` (or `native/planar.rs`); record the new case's
  outputs; verify that it passes and that every other world case keeps its recorded outputs.

## 3. The plans

- [x] 3.1 With the fixed build, make again into `data/65/world/` the default plan and the plans
  the release check remade (`japan`, `svalbard`, `dateline`, the Boston box plans) from
  `data/64/world-recorded.toml`; compare each with its kept plan cell by cell and tile by tile;
  verify that the box and country plans are equal and that no cell whose land lies in the
  excluded countries alone is in the default plan; explain in `acceptance.md` every cell of the
  default plan that still differs, and record the plan's time.

## 4. Documents

- [x] 4.1 Update `docs/world.md` if the method of leaving out excluded countries changed;
  describe the current state only.

## 5. Verification

- [x] 5.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings` and
  `cargo test --workspace --locked --release`; all exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least a world run, the world panel's
  land mask unless the cause is shared, and Linux (postponed by the project's rules).
