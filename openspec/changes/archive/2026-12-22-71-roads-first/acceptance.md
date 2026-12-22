# Acceptance

Measured on the owner's machine (Intel Core Ultra 9 275HX, 24 processors, 31.4 GB), release build,
Overture release `2026-11-18.0`, `--ids`, 4 workers. "Before" is the program built from `main`,
"now" the final code.

## 1. Same files

| Bakes | Files compared by SHA-256 | Different |
|---|---:|---:|
| Bangkok, Boston, Kamikōchi, Osaka and Tokyo in point and grid mode; Osaka in point mode with the infrastructure layer, the road graph and all nine extras | 3 729 | 0 |
| Bangkok 100 × 100 km, point mode | 30 002 | 0 |

Every report was compared field by field without `steps_seconds`, `total_seconds` and `memory`:
12 reports, 87 815 fields. Three fields differ, all of the memory estimate:
`estimate.chunk_bytes`, `estimate.peak_bytes` and `chunks.*.estimate.memory_bytes`.
`citybake-dev compare` names the same 12 reports and nothing else; it leaves out the estimate's
peak, but not its memory per chunk.

## 2. Peak and time

Base and final build in turn, four bakes each per area, point mode, the processors 3 % loaded:

| Area | Build | Median peak MB (min to max) | Median s (min to max) |
|---|---|---|---|
| Osaka | before | 692 (688 to 700) | 4.31 (4.28 to 4.44) |
| Osaka | now | 511 (509 to 512), −26 % | 4.29 (4.24 to 4.32) |
| Tokyo | before | 717 (709 to 733) | 4.50 (4.42 to 4.51) |
| Tokyo | now | 632 (624 to 637), −12 % | 4.46 (4.43 to 4.47) |

Both peaks are lower and no median time rose.

One bake each, other bakes running beside them, so without times:

| Area, mode | Before, MB | Now, MB | Estimate now, MB |
|---|---:|---:|---:|
| Bangkok, point | 508 | 371 | 527 |
| Boston, point | 595 | 555 | 527 |
| Kamikōchi, point | 122 | 150 | 527 |
| Osaka, point | 688 | 526 | 527 |
| Tokyo, point | 740 | 626 | 527 |
| Bangkok, grid | 554 | 394 | 612 |
| Boston, grid | 541 | 592 | 612 |
| Kamikōchi, grid | 118 | 125 | 612 |
| Osaka, grid | 775 | 554 | 612 |
| Tokyo, grid | 824 | 700 | 612 |
| Osaka, point, with infrastructure, graph and extras | 898 | 730 | 527 |
| Bangkok 100 × 100 km, point | 1 033 | 950 | 811 |

- Two areas gain nothing: Boston in grid mode (541 to 592 MB here; 592 to 574 MB in the trial of
  the design) and Kamikōchi (122 to 150 MB; 127 to 131 MB in the trial). Single bakes of one area
  differ by about 50 MB, as the four networks peak together or not.
- The estimate is too low for Tokyo (by 16 % in point mode, 13 % in grid mode), for 100 × 100 km
  around Bangkok (15 %) and most for a bake with the infrastructure layer, the graph and the
  extras (28 %), which it does not know. The old figure of 698 MB was too low for that bake as
  well (898 MB).
- 100 × 100 km took 97.5 s before and 91.8 s now, both at the same time on one machine.

## 3. Recorded test outputs

`testdata/expected/` was recorded again: 45 files, 186 lines, all of them `memory_bytes`,
`chunk_bytes` or `peak_bytes`; no digest of a baked file changed. No panel or viewer test states
the old figures.

## 4. Verification

The workspace tests ran in three parts at the same time, which together name every test target;
their numbers add up to the whole suite.

| Command | Exit | Time | Result |
|---|---:|---:|---|
| `cargo fmt --check` | 0 | 0.6 s | |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 4.6 s | no warning |
| `cargo test --workspace --locked --release`, in parts | 0 | 44.3 s, 21.8 s of building before it | 139 passed, 1 ignored (it needs the network) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 6.0 s | 479 passed |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | 0 | 3.2 s | 2 passed |

## 5. Not tested

- Another machine, and Linux (postponed by the project's rules).
- A world run on real data. The tests run one on made-up data.
- The infrastructure layer, the graph and the extras in grid mode or outside Osaka.
- The peak with more than 4 workers, or with a margin or chunk size other than the shipped ones;
  the design's trial measured other chunk sizes on Osaka alone.
- The panel in the browser and the desktop window: they show the line the command prints.
- The viewer's pictures: no map file changed.
- The release archives were not made again.
