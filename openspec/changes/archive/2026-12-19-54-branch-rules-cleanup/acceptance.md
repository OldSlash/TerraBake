# Acceptance of 54-branch-rules-cleanup

Machine: this Windows 11 x64 host. Native baker `target/release/citybake-rs.exe` and reader
example `reader/target/release/examples/extras_dump.exe` as built on the base `5bb5ff9`
(no code of either baker or of the reader changed). Raw outputs and logs under `data/54/`.

## 1.1 Branch

| Check | Result |
|---|---|
| `git checkout -b change/54-branch-rules-cleanup feature/python-to-rust` | exit 0 |
| `git log -1` | `5bb5ff9`, the tip of `feature/python-to-rust` |
| `git status` | only `openspec/changes/54-branch-rules-cleanup/` untracked |

## 2.1 Reports in English

| Report | Numbers in the old text | Missing in the new text |
|---|---:|---:|
| `landscape-viewer.md` | 64 | 0 |
| `map-performance.md` (was `map-performance.ru.md`) | 61 | 0 |
| `standalone-decisions.md` | 55 | 0 |
| `tokyo-roads-relief.md` | 111 | 0 |
| `tokyo-startup-optimized.md` | 124 | 0 |
| `tokyo-viewer-lighting.md` | 58 | 0 |
| `viewer-visibility.md` | 138 | 0 |
| `world-studio-decisions.md` | 45 | 0 |

Check: `data/54/check_numbers.py` (decimal commas read as points, digit groups split by a
space joined, in both texts; old text from `git show HEAD:<path>`), exit 0.

| Check | Result |
|---|---|
| `git grep -P "[\x{0400}-\x{04FF}]{3}" -- . ":!openspec/changes/archive"` | no match (exit 1), after 2.3 as well |
| Links to the renamed report | `docs/viewer.md` now links `reports/map-performance.md`; no other tracked file named it |
| `README.md` | the link to `world-studio-decisions.md` no longer says the report is in another language |

## 2.2 References to what is not in git

| Check | Result |
|---|---|
| `.tools/task-queue/` commands | replaced in `native-byte-parity.md`, `native-workflows.md`, `rust-bake.md` by `native/tests/plan.py --run <plan.json>`; `plan.py` writes its plan to `data/native-bench/<tag>/plan.json` and runs it step by step, each step's check after it, stopping at the first failure |
| `plan.py check54` | exit 0; `data/native-bench/check54/plan.json`, 40 steps |
| `plan.py --run` on a three-step test plan (pass, exit 3, pass) | exit 1: "ok: done", "bad: run exited 3", the third step not run |
| Branch name in `tokyo-roads-relief.md` | removed |
| `.tools/measurement-01` in `map-performance.md` | replaced by the working folder `data/map-profile-01` |
| `git grep -l "\.tools[/\\]"` | `.gitignore`, `build.rs`, `tools/get-native-deps.ps1`, `tools/native-env.ps1`, `tools/package-native.ps1`, `docs/native.md` (where the build's libraries are), `README.md` and `docs/configuration.md` (where the setup installs pyright, the type checker of the checks) |

Decision: `README.md` and `docs/configuration.md` name `.tools/pyright/` only as the folder the
setup installs pyright into; they point to no content of it as a source, and moving pyright
would change the project's checks. They are counted with the documents that say where the
build puts what it installs.

## 2.3 Samples

| File | New sample |
|---|---|
| `native/tests/extras_parity.py` | street `晴海通り / Harumi-dōri` (Japanese and Latin with a diacritic), place `Kamikōchi` |
| `native/tests/GameReaderSmoke.cs` | the street sample as `\u` escapes, `\u6674\u6d77\u901a\u308a / Harumi-d\u014dri` |
| `native/tests.rs` | file name `東京.parquet` |

| Verify | Result |
|---|---|
| `cargo test --locked --release` | exit 0; 39 passed, 2 ignored (run by `offline.py`), `abi_lifecycle_and_partial_copy` ok |
| `native/tests/extras_parity.py target\release\citybake-rs.exe data\54\extras` | exit 0; base, all and the five fields equal in both bakers; totals street_names 4 / 5, places 2 / 2, roof_shape 1 / 3, num_floors 1 / 3 |
| `GameReaderSmoke.exe target/reader-cases data/54/extras/all/rs/demo/tiles/0_0 data/47/game-inputs/snapshots` (csc 4.0.30319, PATH = System32) | exit 0; "Typed Places, names and nullable building fields OK", "Pinned snapshot OK" |

## 3.1 Cost of the fields

Bakes: native point mode, five test areas, `data/54/rs/<case>` (none with terrain, nine fields
alone, all); reference `data/54/py/<field>` for the five shared fields.

| Shared field | Reference = native (byte_parity) |
|---|---|
| street_names | 500 companions, 500 city, 500 sources, 5 set.json, 5 NOTICE.txt equal |
| places | same |
| roof_shape | same |
| facade_material | same |
| num_floors | same |

| Area | City bytes | Whole set bytes | All nine: bytes added | % of city | % of whole set |
|---|---:|---:|---:|---:|---:|
| Bangkok | 7,161,063 | 9,753,565 | 9,087,568 | 126.90 | 93.17 |
| Boston | 6,083,428 | 8,835,717 | 8,742,752 | 143.71 | 98.95 |
| Kamikōchi | 1,606,478 | 6,135,597 | 480,996 | 29.94 | 7.84 |
| Osaka | 9,267,238 | 12,376,474 | 7,894,012 | 85.18 | 63.78 |
| Tokyo | 8,740,546 | 12,449,532 | 12,634,853 | 144.55 | 101.49 |

The 50 rows per area and field (bytes added, % of city, % of whole set, known / total) are in
`docs/reports/game-map-data.md`, "Cost of each field on the five test areas"; source
`data/54/measure.json`. City files equal those of the bake without fields in all 50 cases. The
final build relinked the baker; the all-fields bake made again with it equals 3.1's file for file.

## 3.2 Contract table

Each row checked against a single-field companion of Tokyo (`data/54/rs/<field>/tokyo`) read
with `extras_dump.exe` of the reader crate, which decodes each bit alone and asserts it equals
the full read; the dump of every file held that field alone (`data/54/logs/3.2-contract.txt`).

| Field | Bit | Payload read |
|---|---:|---|
| street_names | 0 | sorted names and 415 references, one per segment row |
| places | 1 | 376 points: ID, X, Y, category, name, source triples |
| roof_shape | 2 | 260 strings or null, one per building row |
| facade_material | 3 | 954 strings or null, one per building row |
| num_floors | 4 | 260 integers or null |
| building_names | 5 | 260 strings or null |
| speed_limits | 6 | 415 rows, null or `{segment_id, rules:[{between, is_max_speed_variable, max_speed{unit, value}, min_speed, when}]}` |
| prohibited_transitions | 7 | 415 rows, null or `{segment_id, rules:[{between, final_heading, sequence:[{connector_id, segment_id}], when}]}` |
| operating_status | 8 | 376 rows, null or `[place ID, status, source triples]` |

## 4.1 Checks

Changed code: `native/tests.rs` (Rust), `native/tests/plan.py` and `native/tests/extras_parity.py`
(Python), `native/tests/GameReaderSmoke.cs`. Nothing under `src/`, `tests/` or `viewer/`, so no
pytest and no Node tests.

| Check | Result |
|---|---|
| `cargo fmt` | exit 0, no change |
| `cargo build --locked --release` | exit 0 |
| `cargo test --locked --release` | exit 0 |
| `cargo fmt --check` | exit 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | exit 0 |
| `ruff format --check` | exit 0 |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |

## 4.2 Not tested

- A full paired benchmark plan through `native/tests/plan.py --run` (both bakers on the five
  areas and the joins): no task of this change asks for one; the runner was run on a test plan.
- The reader crate's own tests and clippy: the reader did not change.
- The Linux check: postponed by the project's rules.
