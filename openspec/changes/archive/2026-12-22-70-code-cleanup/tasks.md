# Tasks

## 1. Branch and base

- [x] 1.1 Create `change/70-code-cleanup` from `main` with `69-road-reading` merged; check that
  `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted OpenSpec
  changes.
- [x] 1.2 With the base build, bake the five test areas in both tile modes, with the terrain of
  Kamikōchi and Boston, into `data/70/before/`; verify that every command exits 0.

## 2. Typed settings

- [x] 2.1 Record in a test the header and report settings the present code gives for the shipped
  files and for a file with every optional key, and the messages for an unknown key, a wrong type
  and a value out of bounds; verify that it passes on the present code.
- [x] 2.2 Add `native/settings.rs` and use its structures in every module that reads bake, terrain
  or fetch settings; verify that the test of 2.1 passes unchanged and that no module but the one
  that writes headers and reports reads a setting by a string key.

## 3. Flags

- [x] 3.1 Add the table of flags per command and refuse the others for the command line, the C
  interface and the panel's runs; verify with a test that goes through every command and flag,
  and one that builds every step of a panel run.
- [x] 3.2 Update `docs/packages.md` and `docs/configuration.md`; verify each command's flags in
  them against the table.

## 4. Classes

- [x] 4.1 Replace `classify` and `label` by one function; verify with a test over every type,
  subtype, class and geometry the two tables name that layer, kind and labels are the old ones,
  and write any difference between the two old tables in `acceptance.md`.

## 5. Continued fetch

- [x] 5.1 Keep the finished types after a failure and take them over as the design says; verify
  with tests on the local server for the four scenarios of "Broken fetch continued", a fetch of
  two areas of which one is half finished, and a cancelled fetch.
- [x] 5.2 Update `docs/fetch.md`; verify by reading each changed passage against the code.

## 6. Terrain modules

- [x] 6.1 Split `native/terrain.rs` into the design's modules; verify with
  `git diff --color-moved` that only `use` lines and visibility changed.
- [x] 6.2 Update the paths in `docs/ARCHITECTURE.md`, `docs/terrain.md` and any other tracked
  document; verify that no tracked document links the old file.

## 7. Same files

- [x] 7.1 Repeat the bakes of 1.2 into `data/70/after/`; verify that every file has the SHA-256 of
  `data/70/before/` and that the reports are equal without their run times and memory figures.

## 8. Verification

- [x] 8.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, `node --test "viewer/**/*.test.mjs"` and
  `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs`; all
  exit 0.
- [x] 8.2 List in `acceptance.md` what was not tested: at least a fetch broken by a real network
  failure, the desktop window, and Linux (postponed by the project's rules).
