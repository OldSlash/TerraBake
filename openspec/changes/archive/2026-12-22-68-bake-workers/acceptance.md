# Acceptance, 68-bake-workers

Checked on this machine (Windows 11 Home, 24 logical processors, 31.4 GB) on
`change/68-bake-workers` from `main` (d6d3474). Raw outputs in `data/68/`, every run in
`data/68/run-log.md`.

## 1. Branch and base bakes

| Check | Result |
|---|---|
| `git log -1` | d6d3474, the tip of `main` |
| `git status` | only the untracked OpenSpec folders of changes 68 to 70 |
| ten bakes of the base build, `--workers 1 --ids`, point and grid mode | all exit 0, 3 337 files in `data/68/before/` |

## 2. Workers

| Given | Workers of the bake |
|---|---|
| `--workers 64` with `[run] workers = 2` | 64, as given |
| `--workers 3` with `[run] workers = 2` | 3 |
| `[run] workers = 2`, no flag | 2, at most one per processor |
| `[run] workers = 64`, no flag | the processors of the machine, 24 |
| `[run]` or its key left out, no flag | 4, at most one per processor |
| `[run] workers` 0, 65, 2.0, "2", or an unknown key in `[run]` | refused, naming the key |
| `--workers` 0 or 65 | `workers must be in 1..64` |

| Check | Result |
|---|---|
| Four chunks baked with 1 worker and no `[run]`, 2 from the settings, 3 from the flag | the reports give 1, 2 and 3; every other file is the same, so none names the setting |
| World run of six synthetic tiles, no flag | its bakes' reports give the workers of the plan's settings, 4 |
| World run and the setting | it changes no name of a regional band's folder and no tile's header settings |
| Panel run without the option | the bake steps' arguments hold no `--workers` |
| Panel run with the preset's option 2 | `--workers 2` |
| Panel option 0, 65 or 1.5 | refused; none is taken and saved in a preset as left out |
| Description of the settings | `bake.run.workers` whole, 1 to 64, 4 when left out, not in a header; the option `workers` none by default |
| Viewer's form | an untouched form asks for no change; the setting and the option go into the request only when given |

## 3. Estimate and warning

| Scenario | Computed |
|---|---|
| Chunk of 8 × 8 tiles, margin 3 000 m | 3.36 MB × 64 + 0.50 MB × 196 = 313 MB |
| Four chunks, 4 workers against 1 | time × 0.385; three chunks more at the peak |
| Osaka or Tokyo in point mode, 1 / 2 / 4 workers | 12.6 / 7.4 / 4.8 s; 264 / 409 / 698 MB |
| Tokyo, the line | 100.0 km², 100 tiles in 4 chunks, 4 workers, about 0.70 GB, about 5 s, 0.03 cm per km at 5.0 km |
| 100 × 100 km, the line | 10 000 tiles in 169 chunks, 3.1 cm per km at 50.0 km |
| 140 km wide | 6.0 cm per km at 70.0 km, with the note on half the unit |

| Order of the line on standard error | How it was seen |
|---|---|
| before a fetch's first request | a local server holds its first answer until the line has arrived; the line comes first, then the error of the 404 |
| before a bake's first raw row | with damaged raw files the line comes first, then the stop at the first file's SHA-256 |
| the panel's | the whole line equals the panel's check, for 4 workers and for `--workers 3` |
| `world run` | no line |

### Recorded reports

`testdata/expected/`: 47 cases, 2 415 file hashes, 86 reports.

| Field | Reports or chunks | Example, old → new |
|---|---|---|
| file hashes | 0 differ | |
| `chunks.*.estimate.memory_bytes` | 78 | 279 640 000 → 103 760 000 |
| `chunks.*.estimate.seconds` | 78 | 14.6 → 2.3 |
| `estimate.chunk_bytes` | 54 | 279 640 000 → 103 760 000 |
| `estimate.seconds` | 54 | 14.636 → 2.284 |
| `estimate.peak_bytes` | 54 | new, 223 760 000 |
| `estimate.workers` | 54 | new, 1 |
| any other field | 0 differ, 39 431 equal | |

The check against the old outputs stops at a case's first difference, so the new outputs were
written to compare every field, and kept because nothing but the estimate differed. The cases
are recorded with `--workers 1`, so the reports do not depend on the machine's processors.

### Documents

`docs/bake.md`, `docs/configuration.md`, `docs/packages.md`, `docs/native.md`,
`docs/reports.md` and `docs/world.md`, each changed passage read against the code; also the two
lines of `docs/testing.md` on the new tests.

## 4. Real data

### 4.1 Five areas, no flag

Every file but the ten reports has the SHA-256 of the base bake with one worker: 3 327 files,
207 731 701 bytes, 0 differ.

| Mode, area | Base, 1 worker: s, peak MB | Now, 4 workers: s, peak MB | Estimate: s, peak MB |
|---|---|---|---|
| point, Bangkok | 13.32, 203 | 2.81, 512 | 4.8, 698 |
| point, Boston | 11.52, 242 | 2.79, 586 | 4.8, 698 |
| point, Kamikōchi | 0.81, 57 | 0.27, 135 | 4.8, 698 |
| point, Osaka | 20.06, 258 | 4.23, 696 | 4.8, 698 |
| point, Tokyo | 20.47, 306 | 4.75, 719 | 4.8, 698 |
| grid, Bangkok | 13.11, 197 | 3.64, 539 | 5.6, 892 |
| grid, Boston | 12.12, 255 | 3.32, 568 | 5.6, 892 |
| grid, Kamikōchi | 0.66, 58 | 0.35, 133 | 5.6, 892 |
| grid, Osaka | 18.96, 278 | 5.08, 761 | 5.6, 892 |
| grid, Tokyo | 19.08, 314 | 5.30, 827 | 5.6, 892 |

Time and peak are the reports' `total_seconds` and `process_peak_resident`, one run each. The
owner's other programs were open: a sample of the processors' load gave 69 % during the base
bakes and 0 % right after the later ones, so the two times do not give the gain of four
workers. Osaka's base bake took 20.06 s here and 12.55 s when the design was measured.

### 4.2 Bangkok, 100 × 100 km

Point mode, 10 000 tiles in 169 chunks, `--workers 4 --trace-memory`, the kept fetch
2026-11-18.0, no other run of this change beside it, one run, exit 0; 10 000 city files, 306 MB
in all.

| Figure | Estimate | Measured |
|---|---|---|
| Time | 405.9 s, printed as about 7 min | 85.6 s |
| Peak of the process | 1 372 MB | 1 045 MB |

Every one of the 169 chunks took less than half of its estimate, which is fitted on central
Osaka. The figures decide nothing.

## 5. Verification

### 5.1 Checks

| Command | Exit | Time | Result | Output in `data/68/logs/` |
|---|---|---|---|---|
| `cargo fmt --check` | 0 | 0.6 s | clean | `c1-fmt2.txt`, again `c1-fmt3.txt` |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 3.7 s | no warning | `c2-clippy2.txt`, again `c2-clippy3.txt` |
| `cargo test --workspace --locked --release` | 0 | 76.3 s | 127 passed, 1 ignored (reads the public catalogue) | `c3-test.txt` |
| `node --test "viewer/**/*.test.mjs"` | 0 | 4.1 s | 479 passed | `c4-viewer.txt` |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | 0 | 2.1 s | 2 passed | `c5-native-node.txt` |

The first run of the format check and of clippy failed, on formatting and on one needless clone
in a test; both were corrected before the other three ran.

After the five, one assertion was added to the test `world_resume` in `devkit/tests/runs.rs` (the
world run's row in section 2). What covers what:

| Code | Covered by |
|---|---|
| `native/`, `viewer/`, `devkit/` but for that assertion | the five commands above |
| the bakes of 4.1 and 4.2 | the program built after the five commands, before the assertion; no code of the baker changed since |
| the assertion | `world_resume` run alone, exit 0 (`world-workers.txt`), then the format check and clippy again, both exit 0 |

The workspace tests were not run again after the assertion.

### 5.2 Not tested

- Another machine: its times and peaks, and the lowering to fewer than four processors; the tests
  compute the expected workers from the processors of the machine they run on.
- A world run on real data; only one of six synthetic tiles.
- Linux, postponed by the project's rules.
- A fetch from the public source with the new line; it was seen before a request to a local
  server and with a local release.
- The panel in a browser: its requests and the form's model are tested, the page was not opened.
- More than four workers on real data.
