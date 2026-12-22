# Acceptance

Release builds on one machine with 24 logical processors. The base build is that of `main`
with `68-bake-workers` merged. The shipped `bake.toml` with `--ids`, four workers; grid mode
from the same file with `mode = "grid"`. Times are `total_seconds` and peaks
`process_peak_resident` of the reports.

## 1.2 Base bakes

The ten bakes (Bangkok, Boston, Kamikōchi, Osaka, Tokyo; point and grid mode) into
`data/69/before/` all exit 0.

Five timed bakes per area, point mode, the processors 6.8 % loaded before and after the set:

| Area | Median s (min to max) | Median peak MB (min to max) |
|---|---|---|
| Tokyo | 4.92 (4.89 to 5.76) | 718 (705 to 731) |
| Osaka | 4.75 (4.69 to 4.82) | 692 (687 to 696) |

## 2.1 and 2.2 Tests

Both tests were run on the base code first and their constants are its results.

| Test | What it holds | Base code | New code |
|---|---|---|---|
| `rows_are_taken_by_their_box` | the seven raw types, five row groups with 5 023 rows: boxes on, inside and outside each edge, a corner, a number that is none, three missing boxes and a missing number, a group the statistics leave out, one with no row taken, one of more than a batch; the rows taken (726), their order and the figures `rows`, `row_groups`, `row_groups_read`, `rows_in_groups_read` (5 021) | passes | passes |
| `odd_json_columns` | 109 texts of the flags, levels, widths, access restrictions and connectors: empty, `null`, no list, broken, entries of another kind, every form of a stretch | passes | passes |
| `coordinate_range` | the error message names the feature: `building.parquet feature b-far: …` in place of `row 0` | - | passes |

## 2.3 Timed bakes, box first and columns parsed once

Base and new build in turn, five bakes each per area. Other programs kept the processors 32 to
38 % loaded, so the times of both are higher than in 1.2.

| Area | Build | Median s (min to max) | Median peak MB (min to max) |
|---|---|---|---|
| Tokyo | base | 5.67 (5.26 to 6.09) | 717 (704 to 722) |
| Tokyo | new | 5.59 (4.77 to 6.20) | 745 (730 to 754) |
| Osaka | base | 5.81 (5.71 to 5.98) | 692 (690 to 702) |
| Osaka | new | 5.78 (5.71 to 5.88) | 686 (679 to 699) |

No median time rose: Tokyo -1.4 %, Osaka -0.5 %, both inside the spread. Tokyo's median peak
rose by 28 MB. Two more sets with temporary timers in the code say why and show where the time
goes:

- With one worker the peak is 306 MB against 313 MB with every column of every row decoded
  (means of three). With four workers in a quieter set the same reading gave 719 MB (mean of
  five), as the base build. So the rise is not what a chunk needs; most likely it is how far
  the four chunks held their networks at the same moment under the load of that set.
- Tokyo, one worker, sums of the four chunks, means of three bakes:

| Type | Decode all columns of all rows, s | Box filter, s | Decode the rows taken, s | Rows to features, s |
|---|---|---|---|---|
| building | 0.319 | 0.035 | 0.162 | 0.857 |
| segment | 0.590 | 0.047 | 0.359 | 1.152 |
| water | 0.060 | 0.001 | 0.062 | 0.339 |
| land | 0.094 | 0.005 | 0.074 | 0.052 |
| land_cover | 0.012 | 0.000 | 0.011 | 0.004 |
| land_use | 0.050 | 0.005 | 0.027 | 0.051 |
| infrastructure | 0.183 | 0.024 | 0.059 | 0.074 |
| all | 1.308 | 0.117 | 0.754 | 2.529 |

The reading takes 0.87 s in place of 1.31 s of about 7.1 s of transform. No type costs more
than 0.003 s over the old reading, so none keeps it. The heights and cuts of the networks take
3.04 s and are not touched by this change.

## 3.1 Shared reading of a batch: measured and taken out

Built once: the segments that any chunk of the batch needs were read and parsed in one pass,
one row group per thread, and each chunk took copies of those whose box meets its own. Its
files and reports for Tokyo and Osaka were those of 1.2. Against the build of 2.3, in turn,
five bakes each, the processors 9.5 % loaded:

| Area | Build | Median s (min to max) | Median peak MB (min to max) |
|---|---|---|---|
| Tokyo | without | 4.44 (4.40 to 4.46) | 719 (716 to 719) |
| Tokyo | shared | 4.32 (4.27 to 4.39) | 1 044 (1 042 to 1 064) |
| Osaka | without | 4.20 (4.16 to 4.31) | 695 (693 to 697) |
| Osaka | shared | 4.18 (4.14 to 4.89) | 954 (947 to 956) |

| Measure of the design | Tokyo | Osaka | Met |
|---|---|---|---|
| time at least 10 % lower | -2.9 % | -0.5 % | no |
| peak at most 20 % higher | +45 % | +37 % | no |

No second version was tried: the slowest chunk of Tokyo spends 0.44 to 0.48 s on reading and
parsing its segments with four workers, about 10 % of the bake, so even a reading that cost
nothing would hardly reach the measure. The code is out again: `git diff` holds no line of it
in `native/pipeline.rs`, `native/report.rs`, `native/raw.rs` and `native/network.rs`.

## 4.1 Same files

The ten bakes of 1.2 with the final build into `data/69/after/`, all exit 0. Against
`data/69/before/`:

| Compared | Number | Differences |
|---|---|---|
| city tiles, `sources` files, `ids` files | 1 105 of each | 0 |
| `set.json` | 6 | 0 |
| `NOTICE.txt` | 6 | 0 |
| reports, field by field (52 951 fields) without `memory`, `total_seconds`, `steps_seconds` | 10 | 0 |

The first three rows are SHA-256 comparisons, 3 327 files with 207 731 701 bytes.

## 4.2 Documents

`docs/bake.md` ("What a chunk reads") and `docs/bake-layers.md` ("Lengths and searches") read
against `run`, `box_filter` and `Rules::parse`.

## 5.1 Checks

| Command | Exit | Time | Result |
|---|---|---|---|
| `cargo fmt --check` | 0 | 0.6 s | |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | 0 | 3.9 s | |
| `cargo test --workspace --locked --release` | 0 | 78 s | 129 tests passed, 1 ignored (it needs the network) |

No code changed after them; the build of 4.1 is of the same code.

## 5.2 Not tested

- A bake of 100 × 100 km and a world run.
- Linux, postponed by the project's rules.
- Times on an idle machine: other programs ran, 7 to 38 % load. The base and the final reading
  were compared in one set only, that of 2.3 at 32 to 38 %.
- The settings with infrastructure types, `graph = true`, `[extras]` and `join` on real data.
- Cancelling a bake in the middle of a raw file: it is checked before each row group and each
  batch, and no test stops there.
- A file with missing boxes and row groups larger than 4 096 rows that are not a multiple of
  it: the number read for a missing box could differ from before. The fetch writes neither.
- The order in which buildings and segments are read has no check of its own: for buildings
  the test compares the read figures only, for segments the rows taken, which the network sorts
  by id. The order is checked for the five other types; the filter is the same code for all.
