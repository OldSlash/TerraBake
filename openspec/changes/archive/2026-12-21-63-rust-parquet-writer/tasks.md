# Tasks

## 1. Branch

- [x] 1.1 Create `change/63-rust-parquet-writer` from `feature/python-to-rust` with
  `62-release-notices-and-docs` merged; check that `git log -1` shows its tip and `git status`
  lists nothing but uncommitted OpenSpec changes.

## 2. The writer

- [x] 2.1 Read in the local registry `parquet` 57.3.3's `ArrowWriter` and `WriterProperties`,
  and in the PyArrow headers under `.tools/arrow/pyarrow/include` the defaults the bridge used
  for source tables (ZSTD level, dictionary, page and row group sizes); write in
  `acceptance.md` each setting of the bridge beside the crate's setting that replaces it.
- [x] 2.2 Reimplement `native/arrow_writer.rs` on `ArrowWriter` with the same interface and
  the settings of the design; remove `native/arrow_bridge.cpp` and the C++ build of `build.rs`
  (`build.rs` itself and the `cc` build dependency if nothing is left in them); verify with a
  test in `native/tests.rs` that a map file's metadata shows ZSTD at the level, no dictionary
  page, PLAIN values, one row group per push and no page index, that `cargo build --workspace
  --locked --release` exits 0, and that `git diff Cargo.lock` changes no version line.
- [x] 2.3 Add `.cargo/config.toml` with `-C target-feature=+crt-static` for
  `x86_64-pc-windows-msvc`; verify that `dumpbin /dependents` of `citybake.exe` and
  `citybake_native.dll` names no library but Windows' and `duckdb.dll`.
- [x] 2.4 Update, as the owner asked, `parquet` and the `arrow-*` crates it takes from 57 to
  their latest release 60.2.0 in `Cargo.toml`, `reader/Cargo.toml` and `devkit/Cargo.toml`,
  letting Cargo fetch them once and update `Cargo.lock`, `reader/Cargo.lock` and
  `client/Cargo.lock`; fix in `native/`, `reader/` and `devkit/` what the new versions break;
  verify that the workspace, the reader and the client build with `--locked`, that `parquet`
  60.2.0's `ZSTDCodec` keeps one `zstd::bulk::Compressor` (read in its source), that the
  metadata test of 2.2 passes again, and list in `acceptance.md` every crate whose version
  changed with its old and new version, and the licence of each new crate.

## 3. Test data

- [x] 3.1 Write the committed fixtures again with `citybake-dev fixtures`, and the committed
  dumps of `testdata/` again with `citybake dump` from the new files; verify that every line
  that differs in the dumps is a byte range or checksum of a row group in the header
  (`header row_groups.<n>.start`, `.length`, `.crc32`) and nothing else, and write in
  `acceptance.md` the committed Parquet files that changed with their sizes before and after,
  and the count of differing dump lines per key.
- [x] 3.2 After 2.4, record the bake cases' outputs again with `CITYBAKE_RECORD=1`; verify that the
  recorded files differ only in file hashes and sizes (their JSON compared with those keys left
  out), and list the keys that differ in `acceptance.md`.

## 4. Install and packages

- [x] 4.1 Remove the PyArrow wheel and everything taken from it from
  `tools/get-native-deps.ps1`, `tools/native-env.ps1` and `tools/package-native.ps1`; in
  `tools/package-desktop.ps1` stop copying Microsoft's runtime files if `dumpbin` shows that no
  packaged file names them; remove Arrow C++, its third-party code and the Microsoft runtime
  from `licences.toml` and `THIRD-PARTY-NOTICES.md`; verify that
  `git grep -n -i -E 'pyarrow|pythonhosted|pypi|arrow_bridge' -- tools build.rs Cargo.toml native licences.toml THIRD-PARTY-NOTICES.md`
  finds nothing.
- [x] 4.2 After 2.4, run `tools/get-native-deps.ps1` with `.tools/arrow/` moved aside, build again, and
  stage the baker's package into `data/63/citybake`, the reader's into `data/63/reader` and the
  desktop package into `releases/63/WorldMaps-Windows-x64.zip`; verify that the script fetches
  nothing from a package index, that each staging exits 0, that no package holds `arrow.dll`,
  `parquet.dll` or a `msvcp140*`/`vcruntime140*` file, and that `dumpbin /dependents` of every
  `.exe` and `.dll` in the three packages names only files of the same package or Windows;
  write each package's size before and after in `acceptance.md`.

## 5. The test areas

- [x] 5.1 Bake the five test areas with the steps of `data/60/final.ps1` into
  `data/63/final-*` with the new build; compare every city and terrain file with
  `data/60/final-*` by its canonical dump from `citybake dump` and from
  `node viewer/tools/dump.mjs`, the source tables and companions by their decoded rows, and
  `set.json`, notices and reports by their keys; verify that every dump and every row is equal
  and that only hashes, sizes and run figures differ; write per area and mode the bytes of the
  city, terrain and source files and of the whole set before and after, in bytes and percent,
  and each step's time beside that of `60-rust-geometry`. The owner does not take a baker
  slower than the one Arrow C++ gave: if a step takes more than twice its time in
  `60-rust-geometry`, stop and report to the owner before 5.3.
- [x] 5.2 Run `citybake-dev seams` on the grid folders of 5.1; verify that no border fails.
- [x] 5.3 Move the five areas' files in `data/baked/` to
  `data/baked-before/63-rust-parquet-writer/`, put the new point sets of 5.1 in their place
  and join Bangkok, Boston, Osaka and Tokyo with `--ids` as `60-rust-geometry` did; verify that
  each joined city and terrain file's dump equals the moved file's, and that
  `node viewer/tools/dump.mjs --bases data/baked/<area>/set.json` passes for each area.

## 6. Documents

- [x] 6.1 Update `docs/ARCHITECTURE.md`, `docs/native.md`, `docs/packages.md`,
  `docs/configuration.md` and `docs/city-file.md`: the writer in Rust, no page checksums, the
  static C runtime, the packages' files and what the install fetches; verify that
  `git grep -n -i -E 'arrow c\+\+|arrow_bridge|pyarrow|arrow\.dll|parquet\.dll|msvcp140|vcruntime' -- ':(glob)docs/*.md' README.md native/START.md native/USAGE.md reader/README.md`
  finds nothing; the dated reports under `docs/reports/` keep what they recorded.

## 7. Verification

- [x] 7.1 Run the checks of `AGENTS.md` once, when the code is final: `cargo fmt --check`,
  `cargo clippy --workspace --locked --release --all-targets -- -D warnings`,
  `cargo test --workspace --locked --release`, the reader's tests by its own manifest (its
  fixtures changed), `node --test "viewer/**/*.test.mjs"` and the two Node tests of the native
  program; all exit 0.
- [x] 7.2 List in `acceptance.md` what was not tested: at least a machine without the Visual
  C++ Redistributable (the imports are checked instead), the files written on Linux (postponed
  by the project's rules), and the named views, which `64-interim-release-check` shoots.
