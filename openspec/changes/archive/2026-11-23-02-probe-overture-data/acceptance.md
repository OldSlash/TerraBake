# Acceptance: 02 probe Overture data

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
Python 3.14.4, pyarrow 26.0.1, DuckDB 2.0.1), on the branch
`change/02-probe-overture-data`, made from `change/01-workspace-skeleton` (the owner's
instruction: each branch from the one before; task 1.1's check that `git log -1` shows
the `main` tip therefore shows the change 01 commit instead).

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 93 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 53 passed, none skipped: the real-data tests ran on the five fetched areas |

## Release and fetch (task 6.2)

- Release `2026-11-18.0`, the catalogue's `latest` on 2026-11-23; every manifest names it.
- `citybake fetch --all`, one run for the five areas: 144.6 s, 1 685.5 MiB read (the
  compressed size of the row groups fetched plus the file footers). The run was started
  with fake `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` set in the shell and read the
  bucket anonymously.
- Tokyo was fetched once more with `citybake fetch tokyo --force` to check the command as
  written in `AGENTS.md`; its manifest now records that run (one area).
- A second `citybake fetch --all` fetched nothing and exited 0.
- Stored plans: segments 57 of 16 384 row groups fetched for the five boxes.

Rows per type, from the manifests (the manifest test checks each against its file's row
count and SHA-256):

| Type | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| building | 192 640 | 224 624 | 278 721 | 62 | 74 649 |
| building_part | 1 141 | 2 151 | 824 | 0 | 3 004 |
| segment | 43 025 | 72 171 | 67 242 | 386 | 54 997 |
| connector | 63 151 | 105 913 | 81 341 | 406 | 81 648 |
| water | 1 478 | 792 | 658 | 133 | 244 |
| place | 108 030 | 177 709 | 88 190 | 175 | 51 872 |
| land | 14 048 | 8 418 | 8 232 | 706 | 13 447 |
| land_cover | 36 | 48 | 97 | 114 | 178 |
| land_use | 6 842 | 6 216 | 5 199 | 0 | 6 313 |

`citybake inspect --all` wrote five `inspection.json` files in 16 s; each names release
`2026-11-18.0`, and the height-source counts add up to the building count in each.

## Departure from the plan

The remote read is done with pyarrow, not DuckDB; DuckDB writes the area files with the
SQL files. Measured: DuckDB needed 413 s for the six row groups of Kamikōchi's segments,
pyarrow 21 s. The first fetch with DuckDB was stopped after 30 minutes on segments.
Recorded in proposal.md and design.md.

## Decisions asked of the owner (from the data report, section 9)

1. The area boxes: default keep all five.
2. The forest source: default `land_cover`, finest level 8–15.
3. Single trees as a layer: default not in this phase.
4. Plan changes the facts force: the fetch reads with pyarrow; span boundaries by
   geodesic length.

## Not tested (task 6.3)

- Linux.
- A release other than `2026-11-18.0`; the stability of ids between releases.
- A fetch interrupted by a real network failure; the failure path was tested only with a
  missing type folder in a synthetic release.
- The ocean's seams: these boxes hold one or two ocean polygons.
- Whether DuckDB's remote reads are as slow on a connection close to the bucket.
- `citybake fetch` without network access to the catalogue (the tests use a stored copy).
