# Acceptance: 37 bake server

Machine: this one (Windows 11, Intel Core Ultra 9 275HX, 31.4 GB). Overture release
2026-11-18.0. Every time is the wall time of the command, measured with `date` around it.

## 1.2 Copy of `data/baked/`

`data/baked/` copied to `data/baked-before/37-bake-server/` (814 MB);
`tools/compare_bakes.py data/baked data/baked-before/37-bake-server` printed `equal`.

## 1.3 Reference

Baked with the code at the tip of `lean-bake` (`7d0d922`) and the shipped settings:

| Command | Exit | Seconds |
|---|---:|---:|
| `citybake bake --all --ids --workers 8` | 0 | 44.3 |
| `citybake bake --areas-dir data/areas-extra kobe --ids --workers 8` | 0 | 5.3 |
| `citybake bake-terrain --all` | 0 | 205.7 |
| `citybake bake-terrain --areas-dir data/areas-extra kobe` | 0 | 39.1 |
| `citybake join --all --ids` | 0 | 62.3 |
| `citybake join --areas-dir data/areas-extra kobe --ids` | 0 | 9.1 |
| `citybake bake --all --settings <copy of bake.toml with mode = "grid"> --areas-dir <grid test areas>` | 0 | 12.0 |

The first grid bake stopped (exit 1, 0.6 s): `data/baked/grid/135` held the strips baked
with the road graph on in change 36, and a strip holds one set of tile header settings.
Those strips were compared equal to their copy in `data/baked-before/37-bake-server/grid/`,
removed from `data/baked/grid/`, and the grid reference baked into the emptied folder: the
hand step this change replaces with `--baked-dir`.

## 8.1 The output folder from the command line

| Command | Exit | Seconds |
|---|---:|---:|
| `citybake bake tokyo --ids --workers 8 --baked-dir data/baked-api` | 0 | 16.5 |
| `citybake bake-terrain tokyo --baked-dir data/baked-api` | 0 | 44.1 |
| `citybake join tokyo --ids --baked-dir data/baked-api` | 0 | 17.7 |
| `citybake bake --all --settings <grid copy> --areas-dir <grid test areas> --baked-dir data/baked-api` | 0 | 14.1 |

`tools/compare_bakes.py` against the reference of 1.3: Tokyo's set (`data/baked/tokyo` and
`data/baked-api/tokyo`) equal; Tokyo's joined files, notices and reports (copied side by
side) equal; the grid strips (`data/baked/grid` and `data/baked-api/grid`) equal.

## 8.2 and 8.3 Runs through the API

`citybake serve --port 8765 --areas-dir areas --areas-dir data/areas-extra --areas-dir
data/grid-test/areas`; every request sent over HTTP with the server's `Origin` and JSON.

| Run | Areas (folder) | Steps | Preset, options | Output | Step seconds |
|---|---|---|---|---|---|
| `20261127-094340-1` | tokyo, kamikochi (`areas`), kobe (`data/areas-extra`) | bake, bake-terrain, join | none; bake `ids`, `workers` 8; join `ids` | `data/baked-api-run` | bake 16.6, 2.2, 6.4; bake-terrain 39.8, 41.6, 44.4; join 16.5, 6.8, 10.3 |
| `20261127-094340-2` | tokyo, osaka, kobe (`data/grid-test/areas`) | bake | `grid` | `data/baked-api-grid` | 7.3, 4.6, 2.3 |
| `20261127-094341-1` | tokyo (`areas`) | bake | `graph`; bake `workers` 8 | `data/baked-api-graph` | 15.9 |

Every step exited 0; the three runs waited and ran one after another, in the order asked
for. `tools/compare_bakes.py` against the reference of 1.3: the sets of Tokyo, Kamikōchi and
Kobe equal, their joined city and terrain files with notices and reports equal; the grid
strips of the `grid` run equal `data/baked/grid`. Tokyo baked by hand with the copy of
`bake.toml` that sets `graph = true` (`--baked-dir data/baked-hand-graph`, 17.1 s) equals the
`graph` run. The SHA-256 of every file in `data/baked/grid/` was the same before and after
the runs. The third line of the first run's `commands.txt`
(`citybake bake kobe --areas-dir data/areas-extra --settings data/runs/20261127-094340-1/bake.toml
--baked-dir data/baked-api-run --ids --workers 8`), typed at the repository root, exited 0
and left Kobe's set equal to the reference.

## 8.4 New areas from the network

Both areas written through `PUT /api/areas/1/<key>` into `data/areas-extra/`, 2 × 2 km, then
checked (`POST /api/check`: 4 tiles, 1 chunk, no fetch yet) and run with all five steps
into `data/baked/`.

| Run | Area | fetch | fetch-terrain | bake | bake-terrain | join |
|---|---|---:|---:|---:|---:|---:|
| `20261127-094435-1` | London, the centre (anchor -0.1276, 51.5072) | 0, 150.4 s | 0, 7.1 s | 0, 7.0 s | **1**, 0.6 s | skipped |
| `20261127-095024-1` | Providence, the centre (anchor -71.4128, 41.824) | 0, 105.3 s | 0, 5.0 s | 0, 2.9 s | 0, 2.9 s | 0, 1.5 s |
| `20261127-095228-1` | Providence again, fetch and fetch-terrain only | 0, 0.8 s | 0, 0.7 s | | | |

London's terrain bake stopped as the terrain bake's rules say it must: Mapterhorn names the
elevation source `ukengland` there, which `src/citybake_cli/terrain_sources.toml` has no
credit for (`citybake: error: elevation source 'ukengland' is not in terrain_sources.toml;
add its credit before baking`). The run ended as failed at that step, its join was skipped,
and the record holds the message; its city set stays in `data/baked/london-centre/`. The
source's credit was then added (section 10) and London's terrain baked. Providence (sources
the table knows) ran
to the end; `pytest tests/test_conformance.py -k "providence or london"` passed (14 tests on
both areas' files). The second Providence run read the catalogue and fetched nothing:
"release 2026-11-18.0 is already fetched; nothing to do" and "terrain of 2026-11-27 already
fetched".

## 8.5 A stop with workers

Run `20261127-100042-1`: Bangkok 100 × 100 km (`data/areas-extra`), steps bake and join,
`workers` 8, stopped through `POST /api/runs/<run>/stop` once the log showed its first chunk.
The step's process tree, listed from the system's process table (`Get-CimInstance
Win32_Process`, parents followed): 10 processes before the stop (the virtual environment's
launcher, the command and 8 pool workers). The stop answered `stopped` after 0.29 s; 0.7 s
and 11.1 s after it none of the 10 was left. The record says stopped, the bake stopped and
the join skipped. `data/baked/bangkok-100km/` had the same SHA-256 for all 30 003 files as
before the run; `data/baked/.bangkok-100km.partial/` was left.

An earlier stop of the same kind (`20261127-095451-1`, stopped after chunk 12) counted only
the processes whose command line names `citybake_cli` (2 before, 0 after); the pool's
workers name `spawn_main` instead, hence the tree above.

Then, through the API: Kobe baked to the end (`20261127-100124-1`, 5.7 s, into
`data/baked-api-run`, equal to the reference), and Bangkok 100 km baked again to the end
(`20261127-100130-1`, 76.9 s): no partial folder left in `data/baked/`, and against its
copy in `data/baked-before/37-bake-server/` every city and side file equal; the 10 000
differences are the id files of that copy, which was baked with `--ids` and this run was
not.

## 8.6 Screenshots through the bake server

`node viewer/tools/shoot.mjs --all --base http://127.0.0.1:8765 --run 37/serve --compare
data/screens/36/before`, with the page and the joined files of 1.3 served by
`citybake serve`: 49 views, 0 failed; every view 0 differing pixels against the run that
change 36 took before its code (the newest pictures of these views, of files with the same
bytes), no console error, no blank picture, the same pixels after a reload. The change draws
nothing new, so no view was judged anew; the set, terrain, markings and height-source runs
were not shot.

## Found while building

- `terrain_settings_from` raised `OverflowError` (a traceback, not a message) for a
  `grid.cell_m` so small that `block_m / cell_m` is infinite; the test of the description's
  bounds found it. It now refuses such a spacing with the check's own message.

## 8.7 Commands

The commands document `AGENTS.md` points to gained the output folder and the bake server
(serve, runs, check, presets); the commands given there for `--baked-dir` and `serve` are the
ones run in 8.1 and 8.2.

## 10. England's elevation credit and commercial use

Read on 2026-11-27: the Environment Agency's page of the LIDAR Composite DTM 1 m (licence
"Open Government Licence", its attribution statement, heights referenced to Newlyn through
OSTN15, no public access constraints), the Open Government Licence v3.0 on The National
Archives' site (commercial use allowed, the provider's statement as the credit, a link to
the licence where possible, non-endorsement, no warranty), Mapterhorn's metadata and
attribution list for `ukengland` (151 sources in all, none under a licence that forbids
commercial use or asks for share-alike by its name; Mapterhorn's code BSD-3, no licence of
its own for its tiles).

| Command | Exit | Seconds |
|---|---:|---:|
| `citybake bake-terrain london-centre --areas-dir data/areas-extra` | 0 | 2.0 (the bake's own figure) |
| `citybake join london-centre --areas-dir data/areas-extra` | 0 | under 1 |
| `citybake bake-terrain boston --baked-dir data/baked-api-boston` | 0 | 47 |

London's 160 801 points all came from `ukengland`; its notice gives the Environment
Agency's credit, the licence, the duties and "read on 2026-11-27" beside the page, and its
last line reads "read on 2026-11-24, or on the date a source gives".
`pytest tests/test_conformance.py -k london`: 10 passed. Boston's terrain baked again: its
`terrain.NOTICE.txt` and every one of its 100 terrain tiles equal those of 1.3 (`cmp`).

The five checks again after section 10: `ruff format --check` 0, `ruff check` 0, `pyright`
0 (0 errors), `pytest` 0 (3010 passed, 1 skipped as in 9.1, 928 s),
`node --test "viewer/**/*.test.mjs"` 0; `openspec validate 37-bake-server --strict`: valid.

## 9.1 The five checks

| Check | Exit | Seconds | Result |
|---|---:|---:|---|
| `ruff format --check` | 0 | 1 | 474 files already formatted |
| `ruff check` | 0 | 0 | all checks passed |
| `pyright` | 0 | 14 | 0 errors, 0 warnings |
| `pytest` | 0 | 1228 | 3001 passed, 1 skipped (`tests/test_graph.py`: no set with a graph in `data/baked/`, baked again without it in 1.3) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 5 | 324 passed |

## 9.2 OpenSpec

`openspec validate 37-bake-server --strict --no-interactive`: valid.

## 9.3 Not tested

- Linux, and with it the stop through the session's process group (`SIGKILL` to the group);
  only the Windows path (`taskkill /T /F`) ran.
- Any machine other than this one.
- A browser talking to the API: every request was sent by Python's HTTP client or by tests.
  That a page of another site cannot send a changing request without the browser's
  preflight, which the server never answers, is taken from how browsers work, not tried.
- Requests over `[::1]`; only the refusal rules cover that name.
- A server killed by the system while a step runs, beyond the test that marks such runs
  interrupted: whether the step's process then goes on was not tried.
- A stop while a point set's tiles are moved into place.
- Two pages using the API at once.
- The terrain steps through the runner in the tests (they ran on real data only:
  Kamikōchi, Tokyo, Kobe, Providence; London's terrain was baked from the command line
  after its credit was added).
- The licences of Mapterhorn's other sources one by one, and Mapterhorn's own terms for
  commercial use of its tiles (it states none).
- The set, terrain, markings and height-source screenshot runs under `citybake serve`.
- The viewer's bake panel, which is change 38.
