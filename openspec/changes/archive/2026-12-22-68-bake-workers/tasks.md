# Tasks

## 1. Branch

- [x] 1.1 Create `change/68-bake-workers` from `main` with `67-fetch-only-needed` merged; check
  that `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted
  OpenSpec changes.
- [x] 1.2 Bake the five test areas with the base build, with `--workers 1`, in both tile
  modes into `data/68/before/`; verify that all ten bakes exit 0.

## 2. Workers

- [x] 2.1 Read `[run] workers` (1 to 64, may be left out) and apply the design's order to `bake`
  and to the bakes of `world run`; leave the other commands' defaults as they are. Verify with
  tests for the flag, the file, the built-in value and a value out of range.
- [x] 2.2 Add the setting to `bake.toml`, `native/panel_schema.json` and the viewer's copies of the
  settings, and make the panel's `workers` option empty by default; verify that a run from the
  panel without the option passes no `--workers`, and one with it passes the value.

## 3. Estimate and warning

- [x] 3.1 Put the design's formula into one function used by the report and the panel's check, and
  remove the old constants; verify against the two scenarios with numbers in the spec.
- [x] 3.2 Print the warning from `fetch` and `bake`; verify with a test that the line is on
  standard error before the first request and before the first raw row, and that it equals the
  panel's.
- [x] 3.3 Record the test reports again; verify first that they differ from the old ones only in
  the estimate's fields.
- [x] 3.4 Update `docs/bake.md`, `docs/configuration.md`, `docs/packages.md`, `docs/native.md`,
  `docs/reports.md` and `docs/world.md`; verify by reading each changed passage against the code.

## 4. Real data

- [x] 4.1 Bake the same areas and modes without a flag into `data/68/after/`; verify that every
  file but the reports has the SHA-256 of `data/68/before/`, and write each area's time, peak
  and estimate in `acceptance.md`.
- [x] 4.2 Bake Bangkok 100 × 100 km once with 4 workers from its kept fetch, in the background; write its time and
  peak beside the estimate. The figures are recorded and decide nothing.

## 5. Verification

- [x] 5.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, `node --test "viewer/**/*.test.mjs"` and
  `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs`; all
  exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least another machine, a world run, and
  Linux (postponed by the project's rules).
