# Acceptance

Measured on this machine (Windows 11), release build of `citybake-rs`, reference
`python -m citybake_cli`. Raw outputs in `data/50/`.

## 1.1 Branch

| check | result |
| --- | --- |
| branch | `change/50-native-terrain-differences` from `feature/python-to-rust` |
| `git log -1` | `02d624b` (merge of 49), the base's tip |
| `git status` | only the untracked changes 50 to 54 |

## 2.1 The cases today (base build, `terrain_parity.py ... --survey`)

| case | today | what differs |
| --- | --- | --- |
| `nocity` | differs | native bakes terrain without anchors; reference stops |
| `finer` | differs | native report has no `finer_than_data`, no warning lines |
| `spacing` | differs | both stop; native `far-tokyo: mixed terrain provider or grid settings`, reference names the folder and `spacing (cell_m) (2.0, this bake 4.0)` |
| `lacking` | differs | tile `227_39501`: native lists `elsewhere-alpha, elsewhere-beta`, reference `elsewhere-beta, elsewhere-alpha` (the chunk's order) |
| `wildcard` | equal | source `us1*z?[x]`: same files; the shipped table's only pattern is `us1*`, which the prefix rule and the shell's rule match alike; dropped from 3.3 |
| `latitude` | differs | both stop; native names tile `15/17293/-9`, reference `15/17293/-1` (the clipped latitude) |
| `widened` | differs | both stop on tile `15/9914/12120`; the messages differ: native `edge: ... level z15 ... citybake-rs fetch-terrain`, reference `... level mapterhorn z15 ... citybake fetch-terrain` |

## 3.1 to 3.3 The cases after the fixes (`data/50/cases-after.log`; `nocity`, `finer`, `latitude` and `widened` again in `data/50/cases-rs-name.log`)

The native messages name the native program where they tell the user what to run
(`citybake-rs bake`, `citybake-rs fetch-terrain`); the cases compare them with that name
written as the reference's (`program` in the suite), as they leave out the prefix
`citybake-rs:`. The native line, for example: `area tiny-tokyo: no city tiles and no joined
city file in ...\baked; the terrain bake takes the anchors of the city files: run
`citybake-rs bake tiny-tokyo` first`.

| case | task | files | message or entries |
| --- | --- | --- | --- |
| `nocity` | 3.1 | nothing written by either (same paths as before the run) | equal: `area tiny-tokyo: no city tiles and no joined city file in @\baked; ... run `citybake bake tiny-tokyo` first` |
| `spacing` | 3.1 | 2 m bake equal (6 terrain tiles); the strip byte for byte as before the 4 m run in both | equal: `the folder @\baked\grid holds terrain tiles with another spacing (cell_m) (2.0, this bake 4.0); ...` |
| `finer` gsi | 3.2 | equal (4 terrain tiles) | `finer_than_data` equal (gsi-dem5a, 160 801 points, pixel 3.88 m); warning lines equal |
| `finer` zoom by hand | 3.2 | equal | entries equal (us1zz, zoom held 15, now 15, rule none); lines equal |
| `finer` zoom by rule | 3.2 | equal | entries equal (fetched zoom 13, now 15, `new_fetch_finer` true); lines equal, with `would fetch zoom 15` |
| `lacking` | 3.3 | equal (15 terrain tiles); tile `227_39501` lists `elsewhere-beta, elsewhere-alpha` in both | - |
| `latitude` | 3.3 | nothing written by either | equal: `... level mapterhorn z15 needs tile 15/17293/-1 ...; run `citybake fetch-terrain <area> --force`` |
| `widened` | 3.3 | no terrain tile written by either | equal: `... level mapterhorn z15 needs tile 15/9914/12120 ...` |

## 3.4 Strip of 500 terrain tiles (`data/50/strip500.py`; `data/50/strip500-real3/summary.json`, `data/50/strip500-small/summary.json`)

The tiny Tokyo area (4 tiles, grid mode, 0.5 m spacing, 201 x 201 points a tile) baked by the
native CLI into a strip holding 500 terrain tiles of other areas, no city tiles. Real size:
the points and heights of a real terrain tile of the test areas (46's point bake of Boston,
tile `-2_-4`, 201 x 201 points, no anchors, 29 052 bytes) under 500 tile headers of the strip:
29 036 bytes each, 14 531 900 in all. Set against the small synthetic tiles (smooth slope,
3 665 bytes each, 1 831 900 in all). Before: `data/50/base-exe`; after: this change. Each run
on a fresh copy, every copied tile opened once before the clock starts (see below).

| strip | build | run 1 | run 2 | run 3 | bytes read of the other tiles |
| --- | --- | --- | --- | --- | --- |
| real (14 531 900 bytes) | before | 0.268 s | 0.259 s | 0.263 s | 14 531 900 (whole) |
| real (14 531 900 bytes) | after | 0.274 s | 0.266 s | 0.271 s | 1 616 400 (footers) |
| small (1 831 900 bytes) | before | 0.268 s | 0.266 s | 0.268 s | 1 831 900 (whole) |
| small (1 831 900 bytes) | after | 0.266 s | 0.271 s | 0.273 s | 1 425 900 (footers) |

| check | result |
| --- | --- |
| files of run 1 before and after, real and small | equal: 506 terrain tiles, 6 city tiles, `set.json`, notice; 0 tiles brought up to date in all runs |
| bytes read, after | the footer, its length and magic, per tile: 3 233 bytes of 29 036 (11 %) for the real tiles |
| time against the other tiles' bytes, after | 8 times the bytes (1.8 to 14.5 MB), the same time: 0.270 s mean on both strips; the bytes read grow 13 %, with the footers only |
| time against the other tiles' bytes, before | 0.267 s on the small strip, 0.263 s on the real one: from the system's file cache the whole 14.5 MB cost less than the spread of the runs |
| after against before | 0.270 against 0.263 s on the real strip, 0.270 against 0.267 s on the small one (+1 to +3 %, 3 to 7 ms) |
| tiles just written | without the opening before the clock, both builds took 1.83 to 1.87 s on the real strip (`strip500-real2`) and 0.63 to 0.67 s on the small one (`strip500`): the first opening of a just-written file costs the system's antivirus scan, by the file's bytes, whatever part of it a program reads; reading the footer alone does not avoid it |
| a first try (`strip500-real`) | its template, Tokyo `4_4`, held anchors, so both builds rewrote all 500 tiles; discarded, the template is now taken without anchors |

## 3.5 Docs

| check | result |
| --- | --- |
| `docs/terrain.md` | the sentence on the order of copied sources as a difference is gone (grep `One difference`: 0); it now says the native bake lists them in the chunk's order, names the tile as the reference does, reads the other tiles' footers, and the strip check names spacing and unit |
| `docs/native.md` | terrain paragraph: the stops with the reference's messages, the clipped latitude, the warning, the footer read; the report's `finer_than_data` and `other_tiles_bytes_read` |

## 4.1 Terrain of the test areas (`data/50/bakes41.ps1`, `data/50/steps41.txt`)

Native terrain bakes after the change, each over a copy of the earlier bake with the
area's terrain files taken out first, compared by `tools/compare_bakes.py` with the bake it
was copied from.

| mode | areas | against | bake | files | reports |
| --- | --- | --- | --- | --- | --- |
| point | Bangkok, Boston, Kamikochi, Osaka, Tokyo (500 terrain tiles) | `data/46/after/rs-point` (46) | exit 0, 53.6 s | every terrain tile, `set.json` and notice equal | the 5 `terrain.report.json` gain `finer_than_data` and `other_tiles_bytes_read`; no other field changed |
| grid | Bangkok, strip 100 (121 terrain tiles), fetch `data/48/rs` | `data/49/grid48-rs/baked` (49, on 48's fetches) | exit 0, 11.6 s | every terrain tile, `set.json` and notice equal | the strip's report gains the same two fields; no other field changed |

The warnings the point bakes gave (the reference's lines): Bangkok glo30 (30 m, tiles of
18.57 m), Kamikochi, Osaka and Tokyo gsi-dem10b (10 m, tiles of 7.7 to 7.9 m), each coarser
than 5 m.

## 4.2 Checks (`data/50/checks/steps.txt`)

The change touched Rust (`native/terrain.rs`, `native/codec.rs`, `native/elevation.rs`,
`native/lib.rs`) and a `.py` suite (`native/tests/terrain_parity.py`): the native checks of
`docs/native.md`, ruff and pyright. `src/`, `tests/` and `viewer/` are untouched, so pytest
and the viewer's node tests have nothing new to check.

| check | first run | after the fixes it asked for |
| --- | --- | --- |
| `terrain_parity.py ... fetch edge anchors city join` (the cases 46 to 49 added) | exit 0, all equal | - |
| `cargo build --locked --release` | exit 0 | exit 0 |
| `cargo test --locked --release` | exit 101: a test's `Level` lacked the new `name` | exit 0: 38 passed, 1 ignored |
| `cargo fmt --check` (after `cargo fmt`) | exit 0 | exit 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | exit 101: three needless `as i32` casts | exit 0 |
| `ruff format --check` (after `ruff format` of the suite) | exit 0 | - |
| `ruff check` | exit 0 | - |
| `pyright` | exit 0, 0 errors | - |

The fixes after the first run changed a test's initializer and removed casts that changed no
value; the bakes and cases above ran on the build before them.

After the orchestrator's two items the code changed again: the native messages name
`citybake-rs`, the strict level checks a point's other pixel tiles only where its pixels span
tiles, and the suite writes the program name as the reference's. Then, once
(`data/50/checks-final.ps1`, `data/50/checks/*-3.txt`):

| check | result |
| --- | --- |
| `cargo fmt`, then `cargo build --locked --release` | exit 0 |
| `cargo test --locked --release` | exit 0: 38 passed, 1 ignored |
| `cargo fmt --check` | exit 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | exit 0 |
| `ruff format --check`, `ruff check` | exit 0 |
| `pyright` | exit 0 |

The cases whose messages changed (`nocity`, `finer`, `latitude`, `widened`) ran again on
that build: all equal. The 4.1 bakes ran before it; its changes touch only messages and when
a strict level is checked, so no file of them changes.

## 4.3 Not tested

| what | why |
| --- | --- |
| an area with neither a fetch nor city files | no task asks for it; the native bake looks for the city files before the fetch when the area's file exists, as the reference does |
| the warning on a spacing finer than the data in grid mode and over several strips against the reference | no task asks for it; the cases are point bakes, the grid bake of 4.1 was compared with 49's native bake |
| the reference's own reading of whole tiles | out of the change's scope |
| the same bytes on Linux | postponed for the project |
| pictures | no file that is drawn changed (4.1: every terrain tile equal), so no view was shot |
