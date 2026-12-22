# Acceptance

Measured on this machine (Windows 11), release build. Raw outputs: `data/70/`.

## 1. Branch and base

`change/70-code-cleanup` starts at 8e30b8d, the tip of `main` with `69-road-reading` merged;
`git status` listed only this change's folder.

The base build (`citybake.exe`, SHA-256 dbde6cc6...) baked into `data/70/before/`; every command
exited 0:

| Folder | Commands |
|---|---|
| `point/` | bake of the five areas with ids; terrain of Boston and Kamikōchi; join of Kamikōchi |
| `grid/` | bake of the five areas with ids |
| `grid48/` | bake with ids and terrain of Boston and of Kamikōchi, each from the fetch that covers its grid tiles |

## 2. Typed settings

`native/settings/tests.rs` recorded on the present code (its checks behind thin functions), all
four tests passing on it; the JSON is `testdata/settings/recorded.json`:

| File | JSON recorded for | Refused changes with their message |
|---|---|---|
| `bake.toml` | shipped, only the four required keys, every key | 60 |
| `terrain.toml` | shipped, both providers with every key | 40 |
| `fetch.toml` | shipped, left out, every key | 27 |

`native/settings.rs` holds one structure per file; the test above passes on it with the test
file and the recorded JSON unchanged. `cargo test -p citybake-native --lib`: 59 passed, 1
ignored (it reads the public release), 1.9 s.

The search for a read by a string key: `["<key>"]` for every section and key name of the three
files over `native/`, 130 lines outside `tests.rs`, `settings/tests.rs` and `settings.rs`
(`data/70/string-keys.txt`). What each is:

| Where | What it reads or writes |
|---|---|
| `pipeline.rs` (`header_settings`, `report_settings`), `notice.rs`, `terrain.rs` (`grid_header`) | writes the settings of a header, a report, a notice |
| `join.rs`, `codec.rs`, `analysis.rs`, `lib.rs`, `publish.rs`, `terrain.rs`, `panel/world_grid.rs` | the header of a baked file or a grid's `set.json` |
| `acquire.rs`, `raw.rs`, `elevation.rs`, `terrain.rs`, `analysis.rs`, `panel/preview.rs` | the manifest of a fetch |
| `areas.rs`, `grid.rs`, `acquire.rs`, `pipeline.rs`, `publish.rs`, `world.rs`, `panel/jobs.rs` | an area file or a world plan |
| `report.rs`, `figures.rs`, `panel/preview.rs` | the figures of a report, an answer of the panel |
| `web.rs` (`basemap`), `panel/world_grid.rs` (`size`) | `basemap.toml` and `world.toml`, which the design leaves as they are |
| `panel/world_grid.rs` (`layout`, `viewport`), `panel/preview.rs` | writes the grid's layout into the settings file of a run; the options of a run |

What is refused now and was not, or with another message:

- An unknown key in `[format]`, `[buildings]`, `[segments]` and `[tool]`, and an unknown section
  of `bake.toml` (`unknown section tile`). The bake passed over them.
- A `[tool] source` that is not text, and a `[tiles] mode` other than the two when the file is
  read, not when a grid is made.
- `bake-terrain` and `join` check the whole of `terrain.toml`; they checked `[grid]` alone.
- The panel says "missing pauses" for an empty `fetch.retries.pauses_s` with retries, the message
  of the fetch, in place of one of its own.

## 3. Flags

`READS` in `native/lib.rs`, next to `Args`, names what each command reads; `Args::read` is the one
function that parses the arguments of the program, the C interface, the panel's runs, the desktop
program's `serve` and the developer kit. `--debug` goes with every command and is not in the table.

| Row | Flags read, of 33 |
|---|---:|
| `fetch` | 11 |
| `fetch-terrain` | 7 |
| `fetch-basemap` | 4 |
| `bake` | 11 |
| `bake-terrain` | 7 |
| `join` | 8 |
| `inspect` | 4 |
| `world plan` | 13 |
| `world run` | 14 |
| `world` without a step (the panel's bake of a region) | 18 |
| `publish` | 9 |
| `dump`, `stats`, `load` | 0 |
| `serve` | 4 |

| Test | Checks | Result |
|---|---|---|
| `a_flag_a_command_does_not_read_is_refused` | 15 rows by 35 arguments (names after the command and `--debug` too): 525 calls, taken or refused as the table says, the message naming flag and command, exit code 2 | pass |
| `no_step_is_refused_for_a_flag` | the five steps, the base map and the bake of a region with every option of the settings description | pass |
| `stops`, `process`, `runs`, `network`, `tools` of the developer kit | the callers that pass flags | pass after the correction below |

Decisions:

- `world` has three rows: `world plan` reads the settings and chooses the tiles, `world run` takes
  the settings, the release and its source from the plan and reads none of their flags, and the
  panel's bake of a region does both in one call.
- A flag is refused also when it repeats its default (`fetch-basemap --source <the default>`).
- `join` and `fetch-terrain` refuse `--workers`: it sized a pool of threads neither uses. The
  runner of the bake cases passed it to both and to `world plan`, and was corrected.
- `inspect --verify` was refused with exit code 1 and "--verify requires bake, publish or world
  run"; it is now the usage error, exit code 2. The messages "--area and --plan require publish",
  "--skip-credit-check requires publish" and "publish cannot overwrite or filter layers" went the
  same way.
- The help lists the flags of every command from the table.

Documents: a script compared the flags `docs/packages.md` gives each command with the table: 14
commands, all equal (`data/70/logs/flags-doc.txt`). Before, `bake` lacked `--release` and
`--verify`, `inspect`, `fetch-terrain` and `bake-terrain` most of theirs, and `world run` was said
to read `--world` and `--settings`, which it takes from its plan (`docs/configuration.md` too).

## 4. Classes

`classify` of `native/raw.rs` gives the layer, the kind and the labels; `label` is gone. Before
that a test recorded what the two old functions gave (`testdata/classes/recorded.txt`, 425 lines,
43 KB of digests); the one function passes it unchanged:

| What | Number |
|---|---:|
| Types (seven and an unknown one) with their subtypes, classes, an empty and an unknown one, by 8 geometries (none among them) | 34,392 cases |
| Settings and land cover levels per case (forest from land, land cover, both; its level or another; no infrastructure type or each) | 12 |
| Outcomes compared | 412,704 |
| Different from the old ones | 0 |

Every outcome where the old layer and the old label disagreed (`data/70/logs/class-differences.txt`)
is kept, with a comment in the code. They concern the figures of a report, not the map:

| Row | The layer it goes to | What the label says | A fault? |
|---|---|---|---|
| Cliff given as several points | walls, which draw nothing of it | not counted among the walls read | small: read and dropped, but missing in `read_by_class_and_type` |
| Rock as a line or as several points | land use, which drops it as "line" or "point" | "as terrain points and walls", which do not take it either | yes, in the wording: no other layer has it |
| Parking point or line with the infrastructure type `transit` on | infrastructure | counted as read by land use as well | yes: counted by two layers |
| Parking as several points or a collection with `transit` on | land use, which drops it | counted as read by infrastructure (`transit/other`) | yes: read by a layer that never gets it |

Several points are named "point" in the labels of water and walls and "other" in those of
infrastructure, which draws a single point only. The forest's source cannot differ any more: an
unknown value is refused with the settings.

## 5. Continued fetch

Tests on a local server that counts what each type is asked for (`devkit/tests/network.rs`,
`process.rs`, `runs.rs`); all pass (17 tests of the three files, 94.9 s with the build,
`data/70/logs/test-51-1.txt`):

| Case | What the next fetch asks the bucket for | The raw files |
|---|---|---|
| Broken at the fourth type (land), same arguments | the four types left; `run.taken_over`: building, segment, water | SHA-256 and names of an unbroken fetch |
| The area's outline changed in between | all seven, nothing taken over | those of the new region |
| The file of a finished type changed | that type and the four left | of an unbroken fetch |
| `--force` | all seven, nothing taken over | of an unbroken fetch |
| Two areas, one with three types finished | all seven, the first three with the box of the other area alone | both areas as an unbroken fetch of both |
| Two areas, cancelled in the fourth type | the four left, for both | both areas as an unbroken fetch of both |
| The process killed after three types | the types left | of an unbroken fetch; nothing of the killed run beside the release folder |
| Broken before a type is finished | - | no folder left |
| `--force` broken over a complete fetch | - | the complete fetch as it was, no partial folder |

The error names the type, the folder, its finished types and their size; the same text came
through the program's library, the C interface (`cb_copy`) and the panel (the step's `tail` and
the run's log).

The order of an area's rows cannot depend on the other area's row groups: every type's statement
ends in `ORDER BY place_key(bbox), id`, and no id occurs twice in a type (counted in the raw files
of the five test areas, ten types each, 50 files, the largest 1,277,921 rows;
`data/70/logs/ids-once.txt`).

Decisions:

- The finished types are kept only when no complete fetch of the release lies there: a forced
  fetch that breaks leaves the complete one as the one to use.
- A fetch removes the partial folders of other releases in the area's folder; they could never be
  taken over once the release is another.
- Compared besides release, source, box and region: the SHA-256 of each type's SQL file, which
  settles its rows and holds the list of types, and the tool's version. The catalogue is not
  compared: it only leaves out files that no region reaches.
- A cancelled fetch keeps its finished types too, but the C interface answers a cancelled job with
  "cancelled" alone, as before, so the folder's name is not in that answer.
- `world run` fetches through the same function: a piece whose fetch broke goes on from its
  finished types; its raw folder is removed after the piece as before (read in the code; the
  killed world run of `process.rs` passes).

`docs/fetch.md`, `docs/data-layout.md`, `docs/native.md`, `docs/world.md`, `docs/bake-server.md`,
`docs/packages.md` and `docs/testing.md` were changed, and each passage read against
`native/acquire.rs` and `native/web.rs`.

Three requirements of the main specs said that a stopped fetch's folder is removed. Each has a
delta with the whole requirement and only that passage changed: `world-bake`, "Run resumed from
the tiles done"; `native-map-workflows`, "Leftovers of a stopped native run removed"; `bake-runs`,
"What a stop leaves". A search of all main specs for partial, unfinished and killed runs and for
flags and exit codes found no other statement that the continued fetch or the refused flags make
untrue.

## 6. Terrain modules

`native/terrain.rs` keeps the shared `use` lines, the table of credits, the type of a sample and
the names each module gives the others, the form of `native/world.rs` with `native/world/`; the
code lies in `native/terrain/`:

| Module | Lines | Holds |
|---|---:|---|
| `decode` | 45 | the pixels of an elevation tile |
| `sample` | 265 | the levels of a fetch and the sampling of points |
| `sources` | 417 | the open fetch, the sources of its points and their credits |
| `raster` | 169 | the grid of a terrain file, encoded and read back |
| `bake` | 794 | the terrain bake, its settings, stops and report |
| `notice` | 215 | the notice and the sources of the grid's terrain part |
| `join` | 717 | the points around anchors, the joined file |
| `native/terrain.rs` | 35 | see above |

A script cut the file at its items (`data/70/split-terrain.mjs`), and
`git diff --color-moved` against the file right before the split says
(`data/70/logs/split-check.txt`):

| Compared | Result |
|---|---|
| Lines moved | 2,489 of 2,565 |
| Lines changed | `use`, `mod`, `pub(super)` in front of an item, a field or a method; one `//!` line at the head of each module; `#[cfg(test)]` before one `pub use` that only a test needs; two signatures that `cargo fmt` broke into lines after `pub(super)` |
| Items without visibility and white space | 126 on both sides, none different |

Documents: `docs/terrain.md` (nine mentions), `docs/packages.md` (the module list) and two links
of `docs/reports/native-rust-audit.md` name the module that holds the thing; `docs/ARCHITECTURE.md`
names no file of the terrain and needed no change. `git grep "terrain\.rs"` finds nothing outside
the archive of changes.

## 7. Same files

The 16 commands of section 1 with the final build into `data/70/after/`, all exit 0, compared with
`data/70/before/` by `data/70/compare-sides.mjs` (`data/70/logs/compare-71.txt`):

| Compared | Number | Different |
|---|---:|---:|
| Files on each side | 4,526 | 0 missing |
| Files equal by SHA-256 (246,038,086 bytes) | 4,508 | 0 |
| of them city tiles, their id files and their source files | 1,347 each | 0 |
| of them terrain tiles | 442 | 0 |
| of them `set.json` and notices of tile sets | 8 `set.json`, 8 city and 4 terrain notices | 0 |
| of them the joined Kamikōchi: city file, ids, terrain file, two notices | 5 | 0 |
| Reports, field by field | 18 reports, 61,124 fields | 0 |

Left out of the reports: `memory`, `total_seconds` and `steps_seconds`, of the report, its chunks
and `measured`.

**Times.** The city bakes of the after side took 1.31 to 1.55 times as long as those of the before
side, which ran 50 minutes earlier. The base and the final build were then run in turn, one bake
at a time, five of each, point mode with ids, 4 workers, the processors 20 % loaded before and
23 % after (`data/70/ab.ps1`, `data/70/logs/ab-times.txt`):

| Area | Build | Median | Range | Peak of the median run |
|---|---|---:|---:|---:|
| Osaka | base | 5.29 s | 5.09 to 5.66 s | 689 MB |
| Osaka | final | 5.26 s | 5.14 to 5.51 s | 695 MB |
| Tokyo | base | 5.56 s | 5.35 to 6.24 s | 732 MB |
| Tokyo | final | 5.40 s | 5.29 to 5.68 s | 732 MB |

In turn the final build is not slower, so the slower after bakes came from the machine's load at
that time. Grid mode, the terrain bakes and the join were not run in turn.

## 8. Verification

| Command | Exit | Time | Result |
|---|---:|---:|---|
| `cargo fmt --check` | 0 | 0.8 s | |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 5.3 s | no warning |
| `cargo test --workspace --locked --release` | 0 | 76.2 s | 139 passed, 1 ignored (reads the public release); the second run, see below |
| `node --test "viewer/**/*.test.mjs"` | 0 | 6.3 s | 479 passed |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | 0 | 3.2 s | 2 passed; the first holds the refused `inspect --verify` and `join --port` (exit code 2) |
| `cargo check --locked --release --manifest-path client/Cargo.toml --target-dir target` | 0 | 26.9 s | the desktop client compiles with the changed `client/src/lib.rs` |

The first run of the workspace tests stopped at `killed_runs_leave_nothing` with "world run:
plans/w/plan.json", before the later test files ran. The test makes two plans one after the other
and compared their files byte for byte, and a plan holds the time it was made in whole seconds
(`made_at`), so it fails when a second ends between the two. The base commit has the same
comparison and the same field. The file of the failed run is gone with its temporary folder, so
the cause is read from the code, not seen in the file. The test now leaves `made_at` out, as it
did a manifest's times, and compares every other field; formatting, clippy and the whole workspace
were run once more.

Callers outside the workspace, for a changed function or a flag refused now:

| Caller | How it was looked at |
|---|---|
| `client/` | compiled (above); it passes `serve --port`, which `serve` reads |
| `reader/` | read: it calls nothing of `native/`, and no file of it changed, so its tests were not run |
| `native/unity/CityBake.cs` | read: it hands over the arguments of its caller and adds none |
| `native/tests/ManagedSmoke.cs`, `ManagedWorkflow.cs` | read: every flag they pass to `fetch`, `bake`, `join`, `world plan`, `publish` and `serve` is in the table; not compiled, not run |
| `tools/*.ps1` | read: none runs a command of `citybake` |
| `README.md`, `native/USAGE.md`, `native/START.md`, `docs/interim-release.md` | read: every flag in their commands is in the table |

Not tested:

- A fetch broken by a real network failure and continued against the real bucket. The tests break
  it on a local server: an answer that is an error, a missing file, a stalled read cancelled, a
  killed process.
- A fetch of a real area continued: the areas of the tests are 1 to 9 km² of made-up rows. That
  the order of real rows has no tie was counted, see section 5.
- The desktop window: the client was compiled, not started.
- Linux, postponed by the project's rules. The new code uses no path or call of one system alone.
- The C# wrapper and its two test programs: not compiled and not run.
- The package (`tools/package-native.ps1`) was not built.
- A power cut while a record is written: a record is renamed into place but not forced to the
  disk; a file that does not have its recorded SHA-256 is fetched again.
- A bake over a fetch that was continued; its raw files are compared by their SHA-256 with those
  of an unbroken fetch instead.
- The viewer's pictures: nothing drawn changed, and no view was taken.
