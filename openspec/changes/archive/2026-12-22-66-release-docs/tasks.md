# Tasks

## 1. Branch

- [x] 1.1 Create `change/66-release-docs` from `main`; check that `git log -1` shows its tip and
  `git status` lists nothing but uncommitted OpenSpec changes.

## 2. Files the archives ship

- [x] 2.1 `native/USAGE.md`: a title naming `citybake`; the two DLLs of the package
  (`citybake_native.dll`, `duckdb.dll`) in place of the eight and the Arrow sentences; a few
  lines on `--verify full|fast|crc` and the `[extras]` keys; verify that every file it names is
  in `releases/citybake-Windows-x64/` as `tools/package-native.ps1` stages it.
- [x] 2.2 `reader/README.md`: drop the sentence on `citybake-dev fixtures`; say the examples
  read any city file they are given; restate its history wording ("what it was", "older DLLs")
  as the current state; verify that every file it names is in the reader's staged folder.
- [x] 2.3 `native/START.md`: one line on where the WebView2 Runtime comes from and what the
  client shows without it, as `client/src/lib.rs` reports it.

## 3. Contributor documents

- [x] 3.1 `docs/native.md` "Build and package": the release steps as the design gives them
  (build order, three staging commands into `releases/`, packing with forward-slash entry
  names, `SHA256SUMS.txt`); `docs/interim-release.md` points there; verify that every command
  is one the release check ran or `--help` lists.
- [x] 3.2 `docs/testing.md`: the managed C# programs of `native/tests/`: how they are compiled
  and run, what each takes, and that `GameReaderSmoke.cs`'s input folder has no tool that writes
  it; drop the pointer to `AGENTS.md`; verify the compile line against
  `native/tests/*.cs` and the wrappers.
- [x] 3.3 `README.md`: "What this is" first, the licences and the credit line form kept near the
  top, every check listed or `docs/testing.md` named for the full list, `world.toml` among the
  settings, "same bytes from every area" said of grid tiles; verify every link with
  `git ls-files`.

## 4. Topic documents

- [x] 4.1 Replace or drop every backticked code name of `docs/*.md` (not `docs/reports/`) that
  occurs in no tracked source file, as the design says; verify with the check of names the
  design describes, writing in `acceptance.md` the count per document before and after and every
  name left on purpose.
- [x] 4.2 `docs/bake-server.md`: the stop of a run as cooperative cancellation in the server's
  process; `docs/bake.md` and `docs/reports.md`: the `memory` fields the baker writes; verify
  each field name against `native/report.rs`, `native/join.rs` and `testdata/expected/`.
- [x] 4.3 `docs/configuration.md`: `[extras]` with its nine keys, the stray fragment gone;
  `docs/packages.md`: every flag of `fetch` and `publish` that `citybake --help` gives;
  `docs/city-file.md`: opens with what the file is; `docs/native.md` and
  `docs/interim-release.md`: history wording ("existing", "the original", "older readers")
  restated as the current state, and `keep_tiles` said to matter only with `join = true`; verify
  keys against `bake.toml` and flags against `citybake --help`.

## 5. Verification

- [x] 5.1 Documents alone need none of the checks of `AGENTS.md`; verify instead that every
  relative link of the changed files resolves to a file listed by `git ls-files`, and that
  `git grep -n -i -E 'arrow c\+\+|pyarrow|arrow\.dll|parquet\.dll|eight DLLs|citybake-rs' -- ':(glob)docs/*.md' README.md native/*.md reader/README.md`
  finds nothing.
- [x] 5.2 List in `acceptance.md` what was not tested: at least the prose of the long topic
  documents against the Rust code beyond the named findings, the dated reports, and the
  documented commands, which were checked against the help texts and not run.

## Workflow follow-up

- After the merge, the three archives and `SHA256SUMS.txt` are made again from `main` by
  following the new section of `docs/native.md`.
