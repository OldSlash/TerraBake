# Acceptance, 66-release-docs

Documents only. Checked on this machine (Windows 11 Home, Windows PowerShell 5.1) on
`change/66-release-docs` from `main` (8c0d80b). Raw outputs in `data/66/`.

## 1.1 Branch

| Check | Result |
|---|---|
| `git log -1` | 8c0d80b (Merge feature/python-to-rust), the tip of `main` |
| `git status --short` | `?? openspec/changes/66-release-docs/` only |

## 2. Files the archives ship

| Task | File | Names checked | In the staged folder |
|---|---|---|---|
| 2.1 | `native/USAGE.md` | 7 files: `citybake.exe`, `citybake_native.dll`, `duckdb.dll`, `citybake.h`, `CityBake.cs`, `bake.toml`, `areas` | 7 of 7 in `releases/citybake-Windows-x64/`; the other names are files the program writes (`set.json`, `plan.json`, `manifest.json`, `NOTICE.txt`, `.extras.parquet`), keys, flags and commands |
| 2.2 | `reader/README.md` | 2 files: `worldmaps_reader.dll`, `MapReader.cs` | 2 of 2 in `releases/worldmaps-reader-Windows-x64/`; `reader/target/`, `target/` and `dist/reader` are named for a build from the repository |
| 2.3 | `native/START.md` | the message without the WebView2 Runtime | the text of `client/src/lib.rs:103`, shown by the launcher's message box (`client/launcher.rs:59`) |

The `[extras]` keys in `native/USAGE.md` are the nine of `bake.toml`; the three depths of
`--verify` are those `citybake --help` lists (`full`, `fast`, `crc`), described as
`docs/interim-release.md` gives them. `reader/README.md` no longer names
`citybake-dev fixtures`; its two history sentences ("what it was", "older DLLs") now say what
the reader does: a mask bit it does not know is refused (`invalid layer mask`,
`reader/src/select.rs:146`), and `MapReader.cs` needs the DLL of the same package.

## 3. Contributor documents

### 3.1 The release steps in `docs/native.md`

| Documented command | Run by the release check of the interim release |
|---|---|
| the client, launcher, workspace and reader builds, in that order | the same four lines, same order |
| the three `powershell.exe -NoProfile -ExecutionPolicy Bypass -File tools\...` staging lines | the same three lines |
| the packing of the two folders | the same body (`UseBackslash` off, `ZipFile.CreateFromDirectory` with `Optimal` and the base folder), run there as a script file in a fresh `powershell.exe`; documented as a script block passed to a fresh `powershell.exe` |
| `SHA256SUMS.txt` | the same two lines (`<sha256>  <archive>`, lower case, `\n`) |

`docs/interim-release.md` points to the section ("The release archives").

### 3.2 The managed programs in `docs/testing.md`

The compile line (`csc` of .NET Framework 4, `/nologo /platform:x64 /optimize`, the
program and the wrapper of its staged package) is the one the release check compiled the
four programs with. What each program takes was read from its `Main`:
`ManagedSmoke.cs` (`args[0]` area, `args[1]` output folder), `ManagedWorkflow.cs` (`args[0]`
release folder; writes `areas/managed.toml`, `catalog.json`, `points.txt` in its working
folder), `GameReaderSmoke.cs` (`args[0]` cases folder, optional `args[1]` companion,
optional `args[2]` snapshot root holding `trial1`; reads `testdata/golden/` by relative
path), `DomainReload.cs` (`args[0]` city file). The cases folder: `reader_jobs`
(`devkit/tests/runs.rs:164`) builds `mixed`, `graph`, `empty` and `damaged` in a temporary
folder it deletes; nothing writes `anchors.city.parquet`. The pointer to `AGENTS.md` is gone.

### 3.3 `README.md`

"What this is" is the first section, the licences and the credit line form the second;
the six checks of the project are listed and `docs/testing.md` named; `world.toml` is among
the settings; "the same bytes from every area" is said of grid tiles. Relative links: 12, all
listed by `git ls-files`.

## 4. Topic documents

### 4.1 Code names

The check of names (a PowerShell scan, run from the repository root; outputs
`data/66/names-before.txt`, `data/66/names-after.txt`): every backticked span of
`docs/*.md` (not `docs/reports/`; fenced blocks left out; a span may wrap onto the next
line) is split into words, and a span is listed when one of its words of three letters or
more occurs in no tracked file outside `docs/` and `openspec/` (contents, paths and the crate
names of `Cargo.lock`; `viewer/vendor/` and binary files left out). "Before" is the
documents of `main` (8c0d80b), "after" those of this branch.

| Document | Before | After |
|---|---:|---:|
| `ARCHITECTURE.md` | 0 | 0 |
| `bake.md` | 8 | 0 |
| `bake-layers.md` | 37 | 0 |
| `bake-server.md` | 13 | 5 |
| `city-file.md` | 2 | 0 |
| `configuration.md` | 3 | 0 |
| `data-layout.md` | 2 | 1 |
| `fetch.md` | 2 | 1 |
| `game-map-data.md` | 0 | 0 |
| `geometry.md` | 17 | 1 |
| `interim-release.md` | 1 | 1 |
| `join.md` | 11 | 0 |
| `native.md` | 3 | 4 |
| `packages.md` | 11 | 11 |
| `reports.md` | 9 | 0 |
| `terrain.md` | 33 | 1 |
| `terrain-file.md` | 0 | 0 |
| `testing.md` | 1 | 1 |
| `tiles.md` | 23 | 0 |
| `viewer.md`, `viewer-drawing.md`, `viewer-panel.md` | 0 | 0 |
| `world.md` | 3 | 3 |
| **Total** | **179** | **29** |

The 29 left on purpose, none a code name:

- command synopses whose placeholder (`DIR`, `ADDRESS`) is the only word listed: 12
  (`bake-server.md` 2, `native.md` 1, `packages.md` 9; `native.md` and `packages.md` gained
  one each with the flags added in 3.1 and 4.3);
- placeholders of names: `<UTC date YYYYMMDD>-<UTC time HHMMSS>-<n>` (`bake-server.md`),
  `<column>_json` (`data-layout.md`);
- the release digests' file name `SHA256SUMS.txt` (`interim-release.md`, `native.md`),
  written by the step of `docs/native.md`, by no tracked code;
- names outside the project: `CRS84` (Natural Earth's coordinate reference), `Last-Modified`
  (an HTTP header; `bake-server.md`, `terrain.md`), `prefetch_all_parquet_files` (a DuckDB
  setting named in a measurement), `powf` (a C library function named as one the math
  avoids), `dumpbin` (an MSVC tool), `Assets/Plugins/x86_64` (a Unity folder), `ISO_A3` (the
  Natural Earth property `world.md` says is not read, beside the `ADM0_A3` it reads);
- examples: `japan`, a plan name in two commands of `world.md`;
- `warnings`, the last word of `-D warnings` in the clippy line of `testing.md`.

Each replaced name was read in the module that does the work before it was written in;
where that module does the work otherwise than the sentence said, the sentence now says
what it does: the bake's bookkeeping between chunks is held in memory (`Set` of
`native/report.rs`, no `figures/` files, no waiting rows); a chunk reads raw rows in
batches of 4 096; chunks write their tiles without seam fields and the seams come after the
last chunk (`reconcile`); the report times four steps (`steps_seconds`); the city join holds
the set in memory (`city` of `native/join.rs`; no passes through spill files); no boundary
of a span is checked against a geodesic position and no `placement_error_m` is written (the
sentences in `bake-layers.md`, `reports.md` and `native.md` removed); the crossings' index
is a grid of 50 m cells; the height bounds run over every node within the allowance and
only the count of ramps that do not fit runs over the active nodes (`clashes`); the terrain
bake samples tile by tile, keeps the last 32 decoded tiles per level across chunks,
compares no border rows (it counts them, `borders_compared`), and reads other areas' tiles
through `Held`, which keeps every tile it read; a terrain manifest without a recorded zoom
is fetched again; strip 179 takes longitude 180; an added point's height is interpolated in
floating point; the math module's functions are those `native/math.rs` defines; the world's
footer cache is JSON. `reports.md` lost the Tokyo memory figures measured on the earlier
baker (commit 62b978d), which do not describe this program.

### 4.2 Behaviour

| Finding | Read in | Now |
|---|---|---|
| The stop of a run (`bake-server.md`) | `Queue::stop`, `stop_all`, the step's `run(&a, &self.cancel)` (`native/panel/jobs.rs:139`, `107`, `373`) | cooperative cancellation in the server's process; no process started or ended; a console Ctrl+C ends the process and the next run removes the partial folder |
| `memory` of the bake's report (`bake.md`, `reports.md`) | `memory` (`native/report.rs:137`), `native/pipeline.rs:684`, `native/report.rs:536`, `1046` | `process_resident`, `process_peak_resident`, `process_peak_private`, `arrow_pool_peak` (always null), per chunk and for the set, `measured.memory.process_peak_resident`, and with `--trace-memory` `memory.process_peak_working_set_bytes`; from `K32GetProcessMemoryInfo`, null off Windows; `resident_after`, `peak_resident_so_far`, `waiting_rows` and `waiting_features` gone |
| `memory` of the join's report (`join.md`) | `native/join.rs:663`, `725` | the same four fields; the peak working set only in the join's output, not in its report; `most_pieces_waiting` and `tile_set_report` gone |

`testdata/expected/` holds none of these fields: the bake cases record the reports without
the run's own figures.

### 4.3 Settings and flags

`[extras]` in `docs/configuration.md`: the nine keys of `bake.toml`, refused when unknown
or not true or false (`validate_settings`, `native/lib.rs:285`); the stray fragment
("Starting values, revisited from pictures. The library checks them.") removed; the check
named where it is (`native/lib.rs`, not `native/panel/config.rs`). `docs/packages.md`: the
flags of `fetch` (`--release`, `--source`, `--catalog`, `--force`, `--settings`,
`--bake-settings`, `--margin`, `--workers`, `--areas-dir`, `--data-dir`) and of `publish`
(`--area`, `--plan`, `--baked-dir`, `--settings`, `--areas-dir`, `--data-dir`, `--verify`,
`--workers`, `--skip-credit-check`) as `citybake --help` lists them and `native/acquire.rs`,
`native/web.rs`, `native/publish.rs` read them. `keep_tiles` is said to matter only with
`join = true` in `docs/configuration.md`, `docs/interim-release.md` and `native/USAGE.md`.
`docs/city-file.md` opens with what the file is and points to its format report.

## 5.1 Verification

| Check | Result |
|---|---|
| relative links of the 20 changed files | 90, every one a file `git ls-files` lists |
| `git grep -n -i -E 'arrow c\+\+\|pyarrow\|arrow\.dll\|parquet\.dll\|eight DLLs\|citybake-rs' -- ':(glob)docs/*.md' README.md native/*.md reader/README.md` | nothing found (exit 1) |
| the changed files naming an ignored file or a `D-xx`/`F-xx` id | none |

## Not tested

- The prose of the long topic documents against the Rust code beyond the findings named
  here: only the paragraphs around a replaced name, the stop of a run, the `memory` fields,
  `[extras]`, the flags of `fetch` and `publish` and the opening of `docs/city-file.md` were
  read against the code; other sentences of those documents may still describe the removed
  implementation. Among them, noted while reading and left as they are: the rows sorted by
  Overture id after the read (`bake.md`), the per-chunk part of the terrain bake's figures
  (`terrain.md`), and the calibration of the size warning on Osaka (`reports.md`), measured
  on the earlier baker.
- The check of names works on words: a stale name made of words that occur elsewhere in the
  source (as `Chunk.estimate` of `reports.md` was, now `Set::chunk`) passes it. Names of
  that kind were looked up by hand only where a paragraph was edited.
- Every Rust name written in was confirmed in the code by reading it; no behaviour was run.
- The dated reports under `docs/reports/` and the archived OpenSpec changes, out of scope.
- The documented commands: checked against the release check's commands and the help texts,
  not run. In particular the packing step of `docs/native.md` as written (a script block
  passed to a fresh `powershell.exe`) was not run; its body is the one the release check ran.
  The archives are made again from that section after the merge, which runs it.
- The C# compile and run lines of `docs/testing.md`: not run in this change.
- A machine without the WebView2 Runtime: the message in `native/START.md` is read from the
  code, not seen on screen; that Windows 11 includes the runtime is not checked here.
- None of the checks of `AGENTS.md`: the change touches documents only.
