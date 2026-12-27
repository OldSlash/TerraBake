# Tasks

## 1. Branch and the state before

- [x] 1.1 Create `change/93-threads-in-chunk` from `main`; check that `git log -1` shows the tip of
  `main` and `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 With the base build and the machine free, bake city and terrain of the five test areas with
  `--workers 1` into `data/93/before/`, three times in point mode and once in grid mode, and the city
  of Tokyo three times with 4 workers. Write the median time and `process_peak_resident` of each and
  120 % of each one-worker peak into `acceptance.md`; verify that every bake exits 0.

## 2. Terrain

- [x] 2.1 Make the store of decoded elevation tiles shared and return what a point found instead of
  keeping it in `Fetch`; verify with a test in which several threads sample points of more than 32
  elevation tiles and get the heights of one thread, and with the existing terrain tests.
- [x] 2.2 Replace the chunk's table of points by counts per tile; verify that the terrain reports of
  Tokyo and Boston equal those of 1.2 but for step times and memory figures.
- [x] 2.3 Answer the anchors of a chunk first and share its tiles among the workers, results joined
  in tile order, 6 workers by default and 1 in the browser build; verify with tests for the default,
  for one and six workers, for copied sources in a strip and for a missing elevation tile.
- [x] 2.4 Bake the terrain of the five test areas in both tile modes; verify that every tile, notice
  and `set.json` has the SHA-256 of 1.2, that the median peak of three bakes is at most the ceiling
  and that the time is at most a third of that of one worker.
- [x] 2.5 Update `docs/terrain.md` and the terrain parts of `docs/packages.md` and `docs/native.md`;
  verify by reading each changed passage against the code.

## 3. City

- [x] 3.1 Bake one chunk at a time with the pool inside it, `[run] workers` 8 in `bake.toml` and when
  left out; verify with the tests for the flag, the settings and the built-in value, and that a
  failure names its chunk and leaves the set as it was.
- [x] 3.2 Read the rows of a batch in parts joined in row order; verify that Tokyo's tiles and report
  equal those of 1.2, and with a test that two bad rows give the same message with 1 and 8 workers.
- [x] 3.3 Share the bounds, the profiles and the cutting of the lines; verify as in 3.2.
- [x] 3.4 Share the unions by tile and layer; verify as in 3.2.
- [x] 3.5 Bake the city of the five test areas in both tile modes; verify that every file but the
  reports has the SHA-256 of 1.2, that the median peak of three bakes is at most the ceiling and that
  Tokyo takes at most 110 % of the time of four workers in 1.2.
- [x] 3.6 Update the help texts in `native/lib.rs` and `native/panel_schema.json`, the comments of
  `bake.toml`, `docs/bake.md`, `docs/configuration.md`, `docs/packages.md`, `docs/native.md` and
  `docs/browser-bake.md`; verify that the panel shows the new default and by reading each changed
  passage against the code.

## 4. Estimate

- [x] 4.1 Put the new rule into `native/estimate.rs`, its constants fitted on the bakes of 3.5;
  verify with tests for 1 and 8 workers and for 4 and 169 chunks of the same size, and that the panel
  and the command print the same line.
- [x] 4.2 Record the test reports again; verify first that they differ from the old ones only in the
  run's own figures and the estimate.
- [x] 4.3 Write the constants and the bake they come from into `docs/reports.md`; verify against the
  code.

## 5. Large area

- [x] 5.1 Bake Bangkok 100 × 100 km once with the shipped settings from its kept fetch, in the
  background; write its time and peak beside the 950 MB of four chunks at once. The figures are
  recorded and decide nothing.

## 6. Verification

- [x] 6.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, `node --test "viewer/**/*.test.mjs"` and
  `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs`; all exit 0.
- [x] 6.2 Build the browser module and bake one test area with it; verify that its files equal those
  of the native bake.
- [x] 6.3 List in `acceptance.md` what was not tested: at least another machine, a world run, more
  than 8 workers, and Linux (postponed by the project's rules).
