# Acceptance

Measured on this machine (Windows 11 Home, Windows PowerShell 5.1; no PowerShell 7 is
installed), branch `change/47-native-suites-on-the-package`. Logs and raw outputs are in
`data/47/` (not in git).

## 1.1 The branch

`change/47-native-suites-on-the-package` was created from `feature/python-to-rust` at
`588c5f1` (the merge of `46-native-bake-fixes`). `git log -1` on the new branch shows
`588c5f1`; `git status --short` lists only the untracked folders of the changes 47 to 54
under `openspec/changes/`.

## 2.1 The two packages

The release build was made again before staging: the merge of `46-native-bake-fixes`
rewrote every native and reader source (modified 2026-12-19 13:02, the binaries
2026-12-18), so the binaries on disk could not be shown to be of `588c5f1`.

| Step | Exit | Result | Time |
|---|---:|---|---:|
| `. .\tools\native-env.ps1; cargo build --locked --release` | 0 | compiled `worldmaps-reader` (a path dependency of the native crate) and `citybake-native`; `citybake-rs.exe` 19 433 472 bytes and `citybake_native.dll` 19 531 264 bytes, the sizes of the binaries before, other SHA-256 (not looked into) | 20.9 s |
| `cargo build --release --locked --manifest-path reader/Cargo.toml` | 0 | compiled `worldmaps-reader` into `reader/target/`; `worldmaps_reader.dll` 11 429 888 bytes | 3.0 s |
| `.\tools\package-native.ps1` | 0 | `dist/citybake`, no output | 1.2 s |
| `.\tools\package-native.ps1 -Reader` | 0 | `dist/reader`, no output | 0.4 s |

A fault found while staging, fixed in this change: `reader/README.md` built the reader with
`--target-dir target` and `tools/package-native.ps1 -Reader` took the DLL from
`target/release/worldmaps_reader.dll`. A reader build into `target/` made the next native
build there fail in `46-native-bake-fixes` ("multiple different versions of crate
`arrow_schema`"), and the native build does not write that file (it leaves the dependency's
DLL in `target/release/deps/`), so the documented way either broke the native build or
staged a DLL that was not there. Now:

- `tools/package-native.ps1 -Reader` takes `reader/target/release/worldmaps_reader.dll`,
  the reader's own build folder;
- `reader/README.md` builds with `cargo build --release --locked --manifest-path
  reader/Cargo.toml` (no `--target-dir target`) and says why the reader has its own folder;
- `docs/native.md` describes neither the reader's build nor its package (it links
  `reader/README.md`), so it is unchanged; nothing else in the repository (suites, C#
  programs, docs, other changes) reads `target/release/worldmaps_reader.dll`.

The first staging of the reader ran before the fix, with the DLL copied into
`target/release/`. The copy and `dist/reader` were removed and the reader staged again with
the fixed script, without a new build (no Rust source changed): exit 0, 0.5 s, the same
seven entries, the DLL with the SHA-256 of `reader/target/release/` (`CF6865FB…`), the new
`README.md`. The staged executable and DLL have the SHA-256 of `target/release/`
(`490749…`, `58116E…`).

After the two code fixes of 3.2 and 3.3 the native crate was built again (15.3 s, then
13.3 s) and the baker's package staged again from the second build (exit 0, 1.5 s); its
executable and DLL have the SHA-256 of `target/release/` again. Every run from 3.2's
third `snapshots.py` on used that package. The reader was not built again.

What each package holds, checked file by file against `docs/native.md` ("Build and
package") for the baker and `reader/README.md` for the reader (the check:
`data/47/logs/2.1-check-packages.txt`):

- `dist/citybake`: `citybake-rs.exe`, `citybake_native.dll`, the C header `citybake.h`,
  the managed wrapper `CityBake.cs`, `USAGE.md`, the default settings (`bake.toml`,
  `terrain.toml`, `fetch.toml`, `basemap.toml`, `world.toml`), `LICENSE`,
  `THIRD-PARTY-NOTICES.md`, `DATA-LICENSE.md`, `licenses/` (185 folders and
  `crates.json`, 351 files), the area definitions (`areas/`, the 5 tracked files) and the
  static viewer (`viewer/`, the 77 tracked files without tests and `viewer/tools/`). Eight
  DLLs, as the document says: `citybake_native.dll`, `duckdb.dll`, `arrow.dll`,
  `parquet.dll`, `geos-bf067cd6….dll`, `geos_c-6dd9fd91….dll`, `msvcp140-0fa7eb79….dll`
  and `msvcp140_atomic_wait-aa4e4b3f….dll`. No map data: no Parquet, TSV, `set.json`,
  report or map notice outside `licenses/` and the tracked viewer and area files.
- `dist/reader`: `worldmaps_reader.dll`, `worldmaps_reader.h`, `MapReader.cs`,
  `README.md`, `LICENSE`, `DATA-LICENSE.md` and `licenses/` (141 files). Its one DLL is the
  reader: no GEOS, DuckDB, Arrow C++ or Microsoft runtime DLL (the script's own GEOS stop
  did not fire).

The packaged executable with only the Windows system folder on the path, started from
`data/47/` so that no DLL of the repository root is in the current folder
(`data/47/logs/2.1-version.txt`):

- `$env:PATH = "$env:SystemRoot\System32"; ..\..\dist\citybake\citybake-rs.exe --version`:
  exit 0, `citybake-rs 0.1.0`, 0.26 s.
- `dumpbin /dependents dist\citybake\citybake-rs.exe` names `duckdb.dll`, `parquet.dll`,
  `arrow.dll` and `geos_c-6dd9fd91….dll` (found beside the executable) and `MSVCP140.dll`,
  `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll`, which the package does not hold: they were
  found in `C:\WINDOWS\System32` (version 14.52.37025.0, the Visual C++ runtime installed on
  this machine). `worldmaps_reader.dll` needs `VCRUNTIME140.dll` from there too.

## 3.1 The C interfaces of the two packages

From the repository root, logs in `data/47/logs/3.1-*.txt`:

| Suite | Library | Exit | Last line | Time |
|---|---|---:|---|---:|
| `native/tests/abi.py`, only `System32` on the path | `dist/citybake/citybake_native.dll` | 0 | `100 byte-checked loads, four concurrent jobs, 32 retained errors` | 0.3 s |
| `native/tests/game_abi.py` (sets the path to `System32` and works in the DLL's folder itself) | `dist/reader/worldmaps_reader.dll` | 0 | `Standalone reader ABI verified through 72 terminal releases` | 0.2 s |

`game_abi.py` reads the cases of `target/reader-cases/`, written by
`native/tests/reader_reference.py` in `46-native-bake-fixes` and not written again:
`mixed.city.parquet` and `graph.city.parquet` there are byte for byte
`testdata/golden/tile_point.city.parquet` and `tile_graph.city.parquet`.

Both ran first on the build before the two code fixes of 3.2 and 3.3. `abi.py` ran once
more on the final package (`dist/citybake` as staged by `48-terrain-on-real-data` from the
final code, executable and DLL equal to `target/release/`), only `System32` on the path:
exit 0, `100 byte-checked loads, four concurrent jobs, 32 retained errors`, 0.4 s
(`data/47/logs/3.1-abi-final.txt`). `game_abi.py` was not run again: the reader is unchanged.

## 3.2 Publication, panel and workflows on the packaged executable

From the repository root on `dist/citybake/citybake-rs.exe` (each suite sets the path to
`System32` itself), logs in `data/47/logs/3.2-*.txt`:

| Suite | Runs | Last result | Time |
|---|---:|---|---:|
| `snapshots.py` | 3 | exit 0, `Verified plan snapshots, staging cleanup, immutable IDs and internal seams` | 3.9 s |
| `panel.py dist/citybake <copy> data/47/workflows/bucket` | 2 | exit 0, `Panel API, previews, queue, logs, reports, cancellation, failure and restart passed` | 5.6 s |
| `workflows.py` (without `--measure`) | 1 | exit 0, `World selection, split, resume, reuse, overwrite and repair passed` | 7.1 s |

What failed and what was changed:

| Check | Found | Change |
|---|---|---|
| `snapshots.py`, a refused publication leaves no staging | looked for `.stage-*`; 46 stages under `.<id>.partial` and `.<id>.lock` | suite: no entry starting with `.` is left in the snapshot root |
| `snapshots.py`, `check("first")`: the manifest equals the reference's | the native manifest named the four extras only the native baker bakes (`building_names`, `speed_limits`, `prohibited_transitions`, `operating_status`, all off), so `settings_sha256` differed (`data/47/diag_snapshots.py`) | code: `native/publish.rs` leaves an off native-only field out of the effective settings, as its notice and the reference's settings do; with it the first and the base snapshot equal the reference's byte for byte |
| `snapshots.py`, an emptied `NOTICE.txt` is refused | refused, but as `inconsistent NOTICE.txt: missing credit reference`: the native check of the credit wording comes before that of the release, as it did before 46; the suite expected the reference's `missing release notice` | suite: expects the native reason |
| `panel.py` `check_regions`, fourth regional run | the tile renamed away in a marked piece (`139/2_491`) was not baked again: 46's world resume skips a marked piece without reading its tiles | suite: the run now expects that piece skipped and its tile still missing, then puts the tile back |
| `ManagedSmoke.cs`, a cancelled publication leaves nothing | looked for `.stage-*` | suite: no `cancelled` folder and no entry starting with `.` (3.4) |

`workflows.py` ran without `--measure`: its process comparison needs PowerShell 7, which
this machine does not have.

The three suites once more on the final package (`dist/citybake` as staged by
`48-terrain-on-real-data` from the final code, with both fixes), each once
(`data/47/logs/3.2-*-final.txt`):

| Suite | Exit | Last line | Time |
|---|---:|---|---:|
| `snapshots.py` | 0 | `Verified plan snapshots, staging cleanup, immutable IDs and internal seams` | 4.0 s |
| `panel.py dist/citybake data/47/panel-final data/47/workflows/bucket` | 0 | `Panel API, previews, queue, logs, reports, cancellation, failure and restart passed` | 5.7 s |
| `workflows.py` into `data/47/workflows-final` (without `--measure`) | 0 | `World selection, split, resume, reuse, overwrite and repair passed` | 7.1 s |

## 3.3 Readers and reports on a paired bake of Kamikōchi

Settings `data/47/graph.toml` (the graph case of `native/tests/plan.py`: road graph,
infrastructure, joined file with tiles kept, ids). The reference with
`python -m citybake_cli bake kamikochi`, the native with the packaged executable and only
`System32` on the path, run at the same time:

| Run | Exit | Result | Time |
|---|---:|---|---:|
| Reference bake into `data/47/graph/py` | 0 | 100 tiles joined, 534 863 bytes | 4.9 s |
| Native bake into `data/47/graph/rs` | 0 | 100 tiles and the joined file | 1.0 s |
| `reports.py graph/py graph/rs` | 1 | `('segments', 'read')`: 776 against 773 | 0.1 s |
| Native bake after the fix into `data/47/graph/rs-2` | 0 | | 1.2 s |
| `reports.py graph/py graph/rs-2` | 0 | `Set sizes, layer counts, building vertices, graph, spans and grades agree` | 0.1 s |
| `readers.py graph/rs`, `readers.py graph/rs-2` | 0, 0 | `Python and Node agree on 101 canonical dumps` (100 tiles and the joined file) | 8.9 s, 8.0 s |

The fault was in the code: the native baker read segments over the chunk's tiles widened by
the margin, the reference (`raw_read.region_box` of `tile_bake.read_boxes`) over the tiles
widened by the margin and then by 10 m. Chunk 0 read 642 rows against 645; the three more
are dropped as outside the tiles. `native/raw.rs` now widens by both, and `docs/native.md`
says so. The 305 files of the native set other than its two reports are byte for byte the
same before and after the fix; only the counts of rows read change.

Not tested here: terrain files (the paired bake has none).

## 3.4 The C# programs on the packages

Compiled by `csc` 4.0.30319 (`/platform:x64`) into copies of the packages,
`data/47/reader-pkg/` and `data/47/baker-pkg/`, `data/47/workflow-pkg/`, run with only
`System32` on the path (`data/47/logs/3.4-*.txt`):

| Program | Input | Exit | Last line | Time |
|---|---|---:|---|---:|
| `GameReaderSmoke.cs` + `native/unity/MapReader.cs` | `target/reader-cases`, the companion `data/47/extras/all/rs/demo/tiles/0_0`, the snapshot root `data/47/game-inputs/snapshots` | 0 | `Pinned snapshot OK` | 0.5 s |
| `ManagedSmoke.cs` + `native/unity/CityBake.cs` | `kamikochi` from `data/raw` (read only) into `data/47/managed-smoke` | 0 | `C# bake, publish, load, cancellation and error checks passed` | 0.7 s |
| `ManagedWorkflow.cs` + `native/unity/CityBake.cs`, run inside the package copy | the release `workflows.py` wrote, `data/47/workflows/bucket` | 0 | `Managed fetch, bake, join, dump, stats, load and world jobs passed` | 1.5 s |

`ManagedWorkflow` was started twice: the first start named the program by a path relative
to the repository while running inside the copy, and the program never ran.

`GameReaderSmoke` printed every part: `Header facts, anchors and the result without the
request OK`, `Concurrent reads, callback lifetime and cancellation races OK`, `Typed Places,
names and nullable building fields OK`, `Typed reads, geometry, graph, empty tile,
cancellation and integrity OK`, `Header facts through the pinned snapshot equal the files':
16 tiles, 4 cut anchors`, `Pinned snapshot OK`.

The new part, `CheckPinnedHeaderFacts`, reads every tile of the pinned snapshot `trial1`
with `Segments | Header` through the snapshot and from its file, and compares the cut
anchors, the anchorless rows, the header text and the coordinates; read without `Header`
the three are null and the coordinates the same; it fails when the snapshot holds no
anchor. The inputs:

- The companion and the release: `native/tests/extras_parity.py` on the packaged
  executable into `data/47/extras` (exit 0, 2.3 s; the five fields of both bakers equal,
  `places` 2).
- The snapshot: the demo area 4 km wide (`data/47/game-inputs/areas/demo.toml`), so that the
  viaduct of the fixture 1 500 m north of the anchor crosses the tile edge at x = 0 off the
  ground: `fetch` from that release (0.4 s), `bake` with the five extras (16 tiles, 0.1 s),
  `publish … trial1` (0.1 s), all exit 0 on the packaged executable.

## 4.1 Kills not yet tried

`native/tests/leftovers.py dist/citybake/citybake-rs.exe data/47/leftovers-final` on the
final package (`dist/citybake` as staged by `48-terrain-on-real-data` from the final code),
only `System32` on the path: exit 0, 29.8 s, every case of the five before and of the five
new ones (`data/47/logs/4.1-leftovers-final.txt`; the first run of the suite, without the
publication case, is `4.1-leftovers.txt`, exit 0, 25.2 s):

| Case | Killed when | Second run stopped with | Left by the kill | Run again |
|---|---|---|---|---|
| fetch (before) | lock held | `fetch of demo: another process is writing …` | 5 entries | 21 files equal |
| **publication, final renames**: `fetch --force` over the earlier fetch, its `web::publish` | the earlier destination moved aside to `.2099-01-01.0.old` | `fetch of demo: another process is writing …` | 525 (the lock and `.2099-01-01.0.old`) | 21 equal |
| world run (before) | lock held | `another world operation is running` | 7 | 24 equal |
| fetch-terrain (before) | lock held | `terrain fetch of tiny-tokyo: another process is writing …` | 2 | 3 equal |
| **fetch-basemap**, slow local server | lock held | `another process is writing …\basemap\natural-earth-5.1.2` | 2 | 11 equal |
| bake (before) | lock held | `bake of kamikochi: another process is writing …` | 4 | 303 equal |
| publish (before) | lock held | `publication of set1: another process is writing …` | 29 | 202 equal |
| **bake-terrain** of Kamikōchi | lock held | `terrain bake of kamikochi: another process is writing …` | 5 | 103 equal |
| **join** of Kamikōchi's tiles, in a copy of the bake | lock held | `join of kamikochi: another process is writing …` | 2 | 306 equal |
| **bake over an earlier bake, final renames** | earlier files moved into `.kamikochi.partial/.backup` | `bake of kamikochi: another process is writing …` | 309 | 303 equal |

"Equal" is the suite's comparison with the undisturbed run: the same paths and bytes,
reports left out and manifests without their times; nothing else is left, `.lock`,
`.partial` and `.backup` included.

The publication killed during its final renames is `web::publish`, the publication of
every staged fetch, terrain fetch, base map, world run and panel job: it moves the earlier
destination to `.<name>.old`, the staged folder into place, then removes `.<name>.old`, and
lets the lock go last. The suite forces a fetch over an earlier one from the slow bucket,
watches for `.2099-01-01.0.old` without a pause and suspends the process the moment it
appears (`NtSuspendProcess`, `SIGSTOP` elsewhere), starts the second run, then kills the
first. The two renames follow each other at once, so the suspension landed after both,
while the publication removed the earlier destination, still holding its lock: at the kill
both `.2099-01-01.0.old` and the new `2099-01-01.0` were present. 500 empty files added to
the earlier fetch, in the undisturbed and the killed folder alike, make that removal long
enough to stop in; no product code was changed for it. Run again, the fetch removed
`.2099-01-01.0.old`, published anew and left the 21 files of the undisturbed run and
nothing else. The bake's own move of its staged files into place (`Stage::publish` in
`native/pipeline.rs`) is killed the same way, once an earlier file is in its backup.

The local servers print `ConnectionResetError` tracebacks when a killed run drops its
connections; they are the server threads', not failures of the suite.

## 5.1 The final checks

`git diff --stat feature/python-to-rust`: Rust in `native/publish.rs` and `native/raw.rs`,
the suites `native/tests/{leftovers,panel,snapshots}.py` and `{GameReaderSmoke,ManagedSmoke}.cs`,
`tools/package-native.ps1`, `docs/native.md`, `reader/README.md`. Run once, on the final
code (`data/47/logs/5.1-*.txt`):

| Check | Exit | Result | Time |
|---|---:|---|---:|
| `cargo build --locked --release` | 0 | the build of 3.3, after the last Rust edit | 13.3 s |
| `cargo test --locked --release` | 0 | 38 passed, 1 ignored | 16.9 s |
| `cargo fmt --check` | 0 | | 0.5 s |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | | 3.9 s |
| `ruff format --check` on the three changed suites | 0 | `3 files already formatted` | 0.3 s |
| `ruff check` on the three changed suites | 0 | `All checks passed!` | 0.1 s |
| `pyright` on the three changed suites | 1 | 17 errors | 1.1 s |

`pyright`'s `include` in `pyproject.toml` leaves `native/tests/` out, so the suites were
named on its command line. Its 17 errors are of kinds the three files held before this
change: fixtures imported through `sys.path` at run time (7), `Popen` pipes and `run()`
results that may be `None` (5), `log_message(self, *args)` overriding the base signature (2:
the existing `Bucket` and the new `BaseMap`, written alike) and the `missing` of
`check_regions` possibly unbound (3: one before, two added). The checks of the repository as
configured do not cover these files.

After the publication case was added to `leftovers.py`: `ruff format --check
native/tests/leftovers.py` exit 0 (`1 file already formatted`) and `ruff check
native/tests/leftovers.py` exit 0 (`All checks passed!`); no Rust changed.

Not run, and why: the reader crate's tests (`reader/` changed only in its README);
`pytest` (no change in `src/` or `tests/`; it holds no test of the native baker or reader);
`node --test` (`viewer/` unchanged).

## 5.2 Not tested

- A machine without the Visual C++ runtime in `System32`: the baker's package does not
  hold `MSVCP140.dll`, `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll`, the reader's needs
  `VCRUNTIME140.dll` (2.1).
- `workflows.py --measure`: it needs PowerShell 7.
- The terrain readers: the paired bake of 3.3 has no terrain file.
- `ManagedWorkflow` and `ManagedSmoke` under Unity: they ran under .NET Framework 4 outside
  it; a built Unity player is out of scope.
- Linux, postponed.
- `native/tests/verification.test.mjs` still looks for `.stage-` names; it is outside the
  suites this change runs and was neither run nor changed.
