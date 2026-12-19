# Acceptance

Machine: the owner's Windows 11 machine. Cases in `native/tests/offline.py`; "today" is the
base build (`feature/python-to-rust` at `533165f`, exe kept in `data/52/base-exe/`). Outputs in
`data/52/today-<case>.txt` and `data/52/after-<case>.txt`.

## 2.1 Which differences reproduce today

| Case | Difference | Today |
|---|---|---|
| `crossing_markings` | `dashes:x`, `yes:left`, `crossing=informal` beside `crossing_ref=zebra` | differs: `markings/tiles/0_0.city.parquet` |
| `first_dataset` | first source entry without a dataset | differs: `firstset/NOTICE.txt` |
| `piece_distances` | wall and river of three parts, the second dropped | differs: `pieces/tiles/-1_-1.city.parquet` |
| `bowtie_building` | bow-tie building, `min_area_m2 = 0` | differs: `bowtie/tiles/0_0.city.parquet` |
| `split_part` | building part split by simplification | differs: `split/tiles/0_0.city.parquet` |
| `outline_across_strips` | outline 40-49° N across strips 8, 9, 10 (1 km tiles) | differs: see below |
| `large_text` | raw `class` as large UTF-8 text | differs: native exit 0, 35 files written |

Every difference reproduces; none is dropped. Two cases needed other inputs to reach the
difference: a second part on the line, 0.2 m and then 1 mm long, was kept or added no
decimetre (equal files); a neck 0.1 m wide was not split by simplification (equal files).
The inputs in the cases are those that reach it.

Tiles of the outline, today:

| Strip | Reference | Native | Reference only | Native only |
|---|---|---|---|---|
| 8 | 8 964 | 8 882 | 82 | 0 |
| 9 | 80 530 | 80 366 | 164 | 0 |
| 10 | 8 964 | 8 882 | 82 | 0 |

The tiles the reference alone lists lie in the columns along the cut meridians (strip 8 from
i = 37, strips 9 and 10 from i = -43 at the south end); the native's straight cut edge leaves
them out. The full lists are in `data/52/today-outline_across_strips.txt`.

## 3.1-3.4 After the fixes (release build of the change)

| Task | Case | Result |
|---|---|---|
| 3.1 | `crossing_markings` | files equal: NOTICE 1, set.json 1, city 16, ids 16, sources 16 |
| 3.1 | `first_dataset` | files equal: NOTICE 1, set.json 1, city 16, ids 16, sources 16 |
| 3.2 | `piece_distances` | files equal: NOTICE 1, set.json 1, city 16, ids 16, sources 16 |
| 3.2 | `bowtie_building` | files equal: NOTICE 1, set.json 1, city 16, ids 16, sources 16 |
| 3.2 | `split_part` | files equal: NOTICE 1, set.json 1, city 16, ids 16, sources 16 |
| 3.3 | `outline_across_strips` | same tiles: strip 8 8 964, strip 9 80 530, strip 10 8 964; none differs |
| 3.4 | `large_text` | exit 1, "building.parquet: column class has the type LargeUtf8, which the bake does not read"; no file written |

Tiles of every area file of `areas/` (native `grids`, a listing; `data/52/area-tiles-before.json`
with the base `grid.rs`, `data/52/area-tiles-after.json` with the change):

| Area | Point mode | Grid mode | Before = after |
|---|---|---|---|
| bangkok | 100 | 121 | yes |
| boston | 100 | 121 | yes |
| kamikochi | 100 | 121 | yes |
| osaka | 100 | 121 | yes |
| tokyo | 100 | 121 | yes |

That the five test areas' fetches are read as before (3.4) is shown by the bakes of 4.1.

## 4.1 The five test areas, both tile modes

Native bakes into `data/52/rs-point` and `data/52/rs-grid` (`data/46/settings/bake-grid.toml`),
terrain baked in both and Kamikōchi joined in point mode, as `data/46/after` holds them;
`tools/compare_bakes.py` against `data/46/after/rs-point` and `rs-grid`
(`data/52/logs/compare-46-*.txt`).

| Step | Exit | Seconds |
|---|---|---|
| bake, point | 0 | 18.9 |
| bake, grid | 0 | 21.4 |
| bake-terrain, point | 0 | 51.7 |
| bake-terrain, grid | 1 at Boston: its terrain fetch does not reach a z15 tile, as in 49 and 51; the files written equal 46's | 17.1 |
| join Kamikōchi, point | 0 | 4.1 |

| Mode | Differences | Of them reports | Other files |
|---|---|---|---|
| point | 10 | 10 (`report.json`, `terrain.report.json` of each area) | none |
| grid | 6 | 6 (each area's report, strip 100's terrain report) | none |

No city tile, id file, sources file, notice, set index or terrain file differs.

## 4.2 Checks

Rust and a Python suite (`native/tests/offline.py`) changed; nothing in `src/`, `tests/` or
`viewer/`. Run once on the final code (`data/52/logs/`):

| Check | Exit |
|---|---|
| `cargo fmt --check` | 0 |
| `cargo build --locked --release` | 0 |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 |
| `cargo test --locked --release` | 0 (38 passed, 2 ignored) |
| `ruff format --check` | 0 |
| `ruff check` | 0 |
| `pyright` | 0 (0 errors) |
| `cargo test --locked --release --manifest-path reader/Cargo.toml` (the reader's `Row` changed) | 0 (7, 2 and 2 passed) |

## 4.3 Not tested

- pytest and the viewer's node tests: no file of `src/`, `tests/` or `viewer/` changed.
- The desktop client build (`client/`): it is not among the native checks.
- Linux: postponed, as for every change.
