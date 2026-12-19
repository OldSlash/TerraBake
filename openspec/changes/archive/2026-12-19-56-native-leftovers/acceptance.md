# Acceptance of 56-native-leftovers

Measured on this machine (Windows 11). Raw outputs and the run log are under `data/56/`.

## 1.1 Branch

| Check | Result |
|---|---|
| Branch | `change/56-native-leftovers` from `feature/python-to-rust` |
| `git log -1` | `57a4d32`, the base's tip |
| `git status` | only `openspec/changes/56-native-leftovers/` (untracked) |

## 2.1 A strip without a tile

The case `strip_without_tile` of `native/tests/offline.py`: a triangle in strip 8 whose tip
crosses meridian 9 by 1e-7° at 46.996686507096115° N, where meridian 9 meets northing
5 207 km in strip 9's system. The tip's part in strip 9 has an area in degrees (1.0e-15
square degrees) and rounds to the point (-380303, 52070000) in units, on a tile edge: no tile
of strip 9 holds it.

| Run | Exe | Reference tiles | Native tiles | Native bake | Files | Exit | Seconds |
|---|---|---|---|---|---|---|---|
| before (`data/56/case-base.txt`) | base, `data/56/base-exe` | strip 8: 4 | error "no tiles" | exit 1, "sliver: no tiles" | not compared | 1 | 20 |
| after (`data/56/case-after.txt`) | new build | strip 8: 4 | strip 8: the same 4 | exit 0 | equal: 4 city, 4 ids, 4 sources, NOTICE, set.json | 0 | 21 |

The fix: `native/grid.rs` leaves out a strip whose part of the outline holds no tile, as the
reference's `grid_tiles` does. When no strip is left the bake stops (2.5 gives it the
reference's message). On the final build (2.4 and 2.5 in) the case is equal again
(`data/56/case-new-after.txt`, `data/56/logs/check-offline.txt`).

## 2.2 No staging left

`native/tests/verification.test.mjs` now asserts at both places that the publication root
holds no `.stage-` entry, no `.<id>.partial` and no `.<id>.lock`. The three runs below were
made before 2.6, with the native env script loaded, `CITYBAKE_EXE` set, from
`data/56/verify-cwd` (a fixture built there by hand); 2.6 gives the run from a clean
checkout.

| Run | Exe | Planted | Result | Exit | Seconds |
|---|---|---|---|---|---|
| `verify-leftover` | base | `.x.partial` | failed at line 35 first: `report.verification` undefined | 1 | 1 |
| `verify-leftover2` | new build | `.x.partial` | fails at the staging check: `['.x.partial']`, expected `[]` | 1 | 1 |
| `verify-pass` | new build | none | 1 test, 1 pass | 0 | 3 |

Two things outside the staging check had to change for the test to run at all:

| Found | Done |
|---|---|
| The test reads `testdata/workflows/areas/demo.toml` and the release `testdata/workflows/point/2099-01-01.0`; neither is in git nor on disk | First built by hand under `data/56/verify-cwd/`; then 2.6: the test builds it itself |
| Lines 35-36 read `report.verification` and `report.seconds.validate_output`, keys the bake report lost when it was made to hold the reference's keys | The depth check is dropped (the report names no depth); the output check's time is read from `report.steps_seconds.validate_output` |

## 2.3 The sentence on Unity

| File | Before | After |
|---|---|---|
| `openspec/changes/archive/2026-12-19-53-reader-for-a-game/acceptance.md`, 4.2 | "Unity is not installed here." | "Unity is installed here, but a built Unity player was not run." |

## 2.4 A tile counted as the reference counts it

`native/grid.rs` now counts a tile when `relate_pattern(part, square, "T********")` holds,
the reference's test in `tiles_of_units`, in place of "the intersection's area is above 0".
The first way tried built the case: `line_in_tile`, a rectangle from 8.99° E to 1e-7° past
meridian 9, 47.003° to 47.004° N. Its part in strip 9 rounds to the line
(-380251, 52078130)-(-380258, 52077019) inside tile (-39, 5207).

| Run | Build | Reference tiles | Native tiles | Files | Exit | Seconds |
|---|---|---|---|---|---|---|
| before (`case-new-before.txt`) | 2.1's (area above 0) | 8: (37,5207) (38,5207); 9: (-39,5207) | 8: the same two; strip 9 left out | not compared | 1 | 2 |
| after (`case-new-after.txt`) | final | the same | the same as the reference | equal: 3 city, 3 ids, 3 sources, NOTICE, set.json | 0 | 23 (three cases) |

## 2.5 An outline without a tile stops alike

The native baker returns a `NoTile` stop from its tile listing, in either mode, and the
command writes it as the reference does: `area <name>: its outline meets no tile`, with no
area name put before it. The case `point_without_tile`: a point-mode area of key `tiny`
whose polygon, 1e-9° across, 1 000 m east and 300 m north of Tokyo's anchor, rounds to the
point (10000, 3000) on a tile edge; the fetch is of a valid area of that key. Messages are
the last line on standard error with the program's prefix left out (`terrain_parity.message`).

| Run | Reference | Native | Files written | Exit |
|---|---|---|---|---|
| before (`case-point-before.txt`) | exit 1, `area tiny: its outline meets no tile` | exit 1, `tiny: no strips` | none | 1 |
| after (`case-new-after.txt`) | exit 1, `area tiny: its outline meets no tile` | exit 1, the same | none | 0 |

## 2.6 The verification test from a clean checkout

`native/tests/workflows_fixture.py` (tracked) writes `areas/demo.toml` and the synthetic
release `point/2099-01-01.0` into the folder it is given. The test builds it in a `before`
hook with `.venv`'s Python into a temporary folder of its own (`%TEMP%\citybake-verify-*`,
removed in an `after` hook) and points `--areas-dir`, `--source` and its copied release
there. Nothing is written under `testdata/`. `docs/native.md` says how the test is run.

| Run | Program | Where | Result | Exit | Seconds |
|---|---|---|---|---|---|
| `verify-clean.txt` | `dist/citybake/citybake-rs.exe` after `tools/package-native.ps1` (equal to `target/release`), no env script | repository root | 1 test, 1 pass; no temporary folder left; `testdata/` unchanged | 0 | 5 |

## 3.1 The five test areas

Bangkok, Boston, Kamikōchi, Osaka and Tokyo baked with the final build as the bakes before
the change were made (`data/56/final.ps1`, 297 s): point and grid from `data/raw`, grid
from 48's fetches, with terrain and joins. `tools/compare_bakes.py` against 55's bakes
(every file byte for byte; reports as JSON without the run's own figures). The first run,
with 2.1's build (282 s, kept in `data/56/run1/`), gave the same table.

| Folder | Files | Reports | Result | Exit |
|---|---|---|---|---|
| `final-point` | 2 032 | 12 | equal | 0 |
| `final-grid` | 1 945 | 6 | equal | 0 |
| `final-grid48` | 3 563 | 23 | equal | 0 |

No map file and no report differs. Boston's grid terrain from `data/raw` stops, as it did
before, on an elevation tile its fetch did not ask for (15/9921/12119); the other 13 steps
exit 0.

## 3.2 Checks

Touched: Rust (`native/grid.rs`, `native/lib.rs`), Python (`native/tests/offline.py`,
`native/tests/workflows_fixture.py`), the node test `native/tests/verification.test.mjs`,
docs. Run once on the final code (the second run; the first, before 2.4 to 2.6, also exited
0 everywhere). `cargo fmt` ran first and changed nothing.

| Check | Exit | Seconds |
|---|---|---|
| `ruff format --check` (833 files) | 0 | 0.1 |
| `ruff check` | 0 | 0.0 |
| `pyright` (0 errors) | 0 | 16 |
| `cargo fmt --check` | 0 | 0.5 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | 3.4 |
| `cargo test --locked --release` (40 passed, 2 ignored) | 0 | 3.6 |
| `native/tests/offline.py` whole on the final build (verify and every case) | 0 | 39 |
| `node --test native/tests/verification.test.mjs` from the root, packaged program (2.6) | 0 | 5 |

No pytest run: no file under `src/` or `tests/` changed; `offline.py` covers the change.

The tile test's cost, measured in `outline_across_strips` (98 458 tiles of an outline
1 000 km long across three strips, listed through the ignored Rust test): 10.9 s with the
area test (first run), 2.0 s with `relate_pattern` (second run, beside the five areas'
bakes).

## Review check

`native/tests/observations.test.mjs` read the same missing `testdata/workflows/` fixture and
the reader example from `target/` instead of `reader/target/`. It now builds the fixture in a
`before` hook as the verification test does, and `workflows_fixture.py` adds the named
roads, building fields and two places of `extras_parity.py`, so that every optional field
has values. Both node tests, once, from the repository root with the packaged program:

| Test | Exit | Result |
|---|---|---|
| `observations.test.mjs` and `verification.test.mjs` | 0 | 2 passed; no temporary folder left |
| ruff format check and ruff check on `workflows_fixture.py` | 0 | clean |

## 3.3 Not tested

- A leftover `.<id>.lock` planted in the publication root: only a leftover `.x.partial` was
  planted; the lock is matched by the same pattern.
- The second staging check of the verification test (after the mixed-release publish) with
  a planted leftover; it passed with none.
- The planted-leftover run on the packaged program and with the fixture the test builds: it
  ran before 2.6, from `data/56/verify-cwd`; the staging assertions have not changed since.
- A part that rounds to a single point inside a tile (counted by both through the same
  test; no case), and a grid-mode outline that meets no tile at all (same stop as point mode;
  no case).
- The no-tile message of `fetch` (its own path; the reference stops there with the same
  words, the native fetch was not run on such an area), `bake-terrain` and `join` (same stop
  as `bake`, not run).
- Pictures: no view was shot; nothing drawn changed (every map file of the five test areas
  is byte-equal to the bakes before the change).
- The Linux build and checks (postponed by the owner's rules).
