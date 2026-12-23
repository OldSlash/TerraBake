# Tasks

## 1. Branch and reference

- [x] 1.1 Create `change/74-browser-bake` from `main`; check that `git log -1` shows the tip of
  `main` and `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 Before any code changes, build the native program and bake the five test areas from their
  kept fetches with terrain, in point mode and in grid mode, into `data/74/before/`; save the list
  of the Windows build's run-time crates there. Verify that every command exits 0.

## 2. The native code made ready

- [x] 2.1 Put the request of `native/web.rs` behind one function per platform, the retries, checks
  and staging staying shared. Verify that the tests of retries, time limits and cancellation pass
  unchanged.
- [x] 2.2 Add the helper that opens a raw file and use it in `raw`, `extras` and `acquire`; add
  `pool(n)` and use it for every pool. Verify with `cargo test --locked --release -p
  citybake-native`.
- [x] 2.3 Add `fetch --size-only` as the design says, with its place in the command's flags and
  help. Verify with tests against the tests' server: the bytes per type equal those the fetch then
  requests, no footer is requested twice, no raw folder is written, and `bake --size-only` exits 2.
- [x] 2.4 Describe `--size-only` in `docs/fetch.md`; verify the passage against the code.

## 3. The fetch's order in Rust

- [x] 3.1 Write `native/ordered.rs`, compiled for the browser and for the tests: filter, WKB, JSON
  copies, place key, sorted runs within `sort_memory_mb` and their merge. Verify in `cargo test`
  against DuckDB on synthetic files of all ten types: same ids in the same order, same values in
  every column a bake reads, JSON copies equal as values, row groups of at most 16 384 rows.
- [x] 3.2 Cover the edges in the same test: a type without a row, equal place keys, a box over the
  antimeridian, and a memory limit small enough to force at least three runs. Verify that each case
  gives DuckDB's rows.
- [x] 3.3 Add the test that takes the columns the bake asks for from the code and fails when
  `ordered` leaves one out. Verify by taking a column out once and seeing it fail.

## 4. The browser build

- [x] 4.1 Split the dependencies of `Cargo.toml` by target and add `arrow-select` for the browser
  and the tests. Verify that `Cargo.lock` changes no version and that the Windows build's run-time
  crates equal the list of 1.2.
- [x] 4.2 Write `tools/get-browser-deps.ps1` with pinned versions and SHA-256. Verify that it fills
  an empty `.tools/` folder of its own, does nothing on a second run, and stops on a wrong digest
  and on another Rust version.
- [x] 4.3 Add the browser's side: the request through the page, the reader of decision 4, one chunk
  at a time by default, progress, and the answer of the commands left out. Write
  `tools/build-browser.ps1`. Verify that it builds and stages the module; write its size, plain and
  gzipped, into `acceptance.md`.
- [x] 4.4 Extend the licence check to the browser build's crates and record zstd and the C library
  of the module in `licences.toml` and `THIRD-PARTY-NOTICES.md`. Verify with
  `cargo test --locked --release -p citybake-devkit --test licences`, run while `.tools/` holds
  none of the browser's tools.
- [x] 4.5 Write `docs/browser-bake.md`: building, the functions of the page, the files a command
  needs and leaves, starting and stopping, what a download costs, the providers it asks, and the
  credits a page that shows a map owes. Bring `docs/ARCHITECTURE.md`, `docs/packages.md` and
  `docs/native.md` up to date, and the command and tool documents `AGENTS.md` names. Verify each
  passage against the code.

## 5. The browser build's tests

- [x] 5.1 Write `native/tests/browser.test.mjs` with its host: the five commands over the synthetic
  release, every file compared with the native program's, once with the shipped settings and once
  with every field of `[extras]` on. Verify that it passes, and that without a module it passes with
  a note.
- [x] 5.2 Add to it: a lost answer that is repeated, a page without network, a command left out, the
  progress of an area of four chunks, and the module's functions against those listed in
  `docs/browser-bake.md`. Verify each by its own test.
- [x] 5.3 Describe the test in `docs/testing.md`; verify that its command runs as written.

## 6. Real data

- [x] 6.1 Bake, give terrain to and join the five test areas with the module under Node from their
  kept fetches; compare every file with `data/74/before/` (point mode). Write files compared, times
  and module memory into `acceptance.md`. Verify that no file differs.
- [x] 6.2 Bake 100 km² and 400 km² of Bangkok from the fetch of 100 x 100 km and write the module's
  memory of both into `acceptance.md`. Verify the bound of the spec.
- [x] 6.3 In a browser, with a test page outside git, take one area of the current release from
  `--size-only` to the joined file, its raw files on the browser's disk; fetch and bake the same
  area natively on the same day. Verify that the size printed equals the bytes downloaded and that
  no baked file differs.
- [x] 6.4 Fetch in the browser an area whose largest type exceeds `sort_memory_mb`; verify that its
  rows equal the native fetch's, and write the module's largest memory into `acceptance.md`.
- [x] 6.5 Bake the five areas again with the native program in both tile modes into
  `data/74/after/`; verify with `citybake-dev compare` that nothing differs from `data/74/before/`.

## 7. Verification

- [x] 7.1 Run once, when the code is final, the checks `AGENTS.md` names for `native/`, `devkit/`
  and the native program's Node tests, and `node --test native/tests/browser.test.mjs` with the
  module built; all exit 0.
- [x] 7.2 List in `acceptance.md` what was not tested: at least the browsers and telephones not
  tried, areas above 400 km² in a browser, the terrain of a large area in a browser, a storage that
  fills up, and Linux (postponed by the project's rules).
