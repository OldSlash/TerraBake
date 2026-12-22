# Tasks

## 1. Branch

- [x] 1.1 Create `change/67-fetch-only-needed` from `main`; check that `git log -1` shows the
  tip of `main` and `git status` lists nothing but uncommitted OpenSpec changes.

## 2. Files chosen by the catalogue

- [x] 2.1 In `native/acquire.rs`, read a type's collection and match its boxes to the listed
  files as the design says; leave out the files outside the regions, always read the first
  file, and check the footers read against their boxes. The world planner's scan stays as it
  is. Verify with tests on a synthetic release behind the tests' local server: a file left out,
  a box ending at 180°, a collection with a box too few, a 404, and a box that does not hold
  its file; each gives the raw rows of a fetch that reads every footer.
- [x] 2.2 Write the files listed, read and left out, and the reason when every footer was read,
  into the type's plan and the manifest; verify in the tests of 2.1 that the numbers add up.

## 3. Types and limits

- [x] 3.1 Fetch the types by need (`[types] extra`, `places`, `operating_status`); verify with
  tests for the default seven types, for each extra type, for an unknown name and for an
  existing fetch that lacks a wanted type.
- [x] 3.2 Let `inspect` leave out the queries of a type that was not fetched and name it; stop a
  bake whose optional fields need a missing `place`. Verify with one test each, and that the
  recorded inspections of full fetches do not change.
- [x] 3.3 Move the limits into `[download]` of `fetch.toml` with their bounds; add the new keys to
  `native/panel_schema.json` and the viewer's copies of the settings. Verify that a missing
  section gives the values of the design's table and that each bound is refused by name.
- [x] 3.4 Update `docs/fetch.md`, `docs/data-layout.md`, `docs/configuration.md`,
  `docs/packages.md` and the note on the plan's upper bound in `docs/world.md`; verify by
  reading each changed passage against the code.

## 4. Real data

- [x] 4.1 Fetch Bled from release 2026-12-16.0 into `data/67/` with an empty footer cache; write
  in `acceptance.md` the footer bytes, group bytes, requests and seconds. Verify that each of
  its types has the rows, in order, of the kept fetch in `data/raw/bled/2026-12-16.0/`.
- [x] 4.2 Bake Bled from both fetches in both tile modes; verify that every tile and side file has
  the same SHA-256.

## 5. Verification

- [x] 5.1 Run once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, `node --test "viewer/**/*.test.mjs"` and
  `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs`; all
  exit 0.
- [x] 5.2 List in `acceptance.md` what was not tested: at least a fetch of a large area, a region
  at the antimeridian on real data, a world run, and Linux (postponed by the project's rules).
