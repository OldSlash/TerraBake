# Acceptance of 49-native-join-differences

Measured on this machine (Windows 11, release build of `native/` at the change's tip,
reference from `src/`). Raw outputs and logs: `data/49/`.

## 2.1 The six cases, before the change

Base build: the package of `feature/python-to-rust` at `bdfcd3c` (copy in
`data/49/base-exe/`). City cases in `native/tests/offline.py`, terrain case in
`native/tests/terrain_parity.py`; the edited-tile cases join the reference's tiles of one
synthetic area (tiles of 1 km around Tokyo's anchor, road graph on), edited the same way in
both copies.

| Case | Function | Today | Kept |
|---|---|---|---|
| Area without terrain tiles in a grid with a terrain part | `grid_without_terrain` | native stops on the missing terrain tile `0_5207`; reference joins the city | yes (3.1) |
| Pieces at the same distance (road W-E-W, last piece given the east piece's start) | `equal_distance` | reference 1 row, native 3 rows; files differ | yes (3.2) |
| Two nodes on one vertex (second node on the first piece's first vertex) | `two_nodes` | both readers refuse the tile: "a feature's node vertices are not in increasing order"; no joined file | dropped: does not differ |
| Part without area (east piece of a park drawn on the border, no area) | `part_without_area` | files equal (17 city files, 2 notices) | dropped: does not differ |
| Block of 1 500 m over tiles of 1 000 m, join asked | `block_edge` | reference stops on the settings naming `block_m`; native goes on to the fetch | yes (3.3) |
| 10 001 x 10 001 joined terrain points | `large` | native stops: "joined terrain too large"; reference joins | yes (3.4) |

Two nodes on one vertex cannot reach the join: nodes on a tile border are identified by
their place, so two tiles give one node for a joint vertex, and a tile holding two nodes
on one vertex is refused by both tile readers with the same message. The native node
handling is therefore left as it was.

## 3. The joins, after the change

| Task | Case | Result |
|---|---|---|
| 3.1 | `grid_without_terrain` | both join the city alone; files equal: 3 city, 2 sources, 2 notices, 1 `set.json` |
| 3.2 | `equal_distance` | 1 joined segment row each; files equal: 17 city, 17 ids, 16 sources, 2 notices, 1 `set.json` |
| 3.3 | `block_edge` | both exit 1 before reading the fetch, same line: `bake settings: with output.join, format.block_m (1500 m) must be a whole number of tile edges, tiles.size_m (1000 m)`; nothing written |
| 3.4 | `large` | joined files equal (terrain file, notice, `set.json`), 10 001 x 10 001 points |
| dropped | `two_nodes`, `part_without_area` | same outcome as before (both refuse; files equal) |

3.4, peak working set with `tools/measure-native.ps1` (each baker in a fresh process; the
reference measured on the interpreter itself, not the virtual environment's launcher):

| Baker | Peak working set | Wall time | CPU time |
|---|---|---|---|
| reference | 196.3 MiB | 9.96 s | 9.84 s |
| native | 60.8 MiB | 7.82 s | 7.81 s |

3.5: `docs/native.md` gives no limit of 100 million points (searched: no match); the
native terrain join and the join rules above are described in `docs/native.md` and
`docs/join.md`.

## 4.1 The five test areas

46's steps with the native build of the change: `bake` of the five areas (`--ids
--workers 8`), `bake-terrain` of the five, then `join` of each of the five, in point mode
(`bake.toml`) and grid mode (`data/46/settings/bake-grid.toml`), into `data/49/rs-point` and
`data/49/rs-grid`. The same steps with the base build into `data/49/base-rs-*`, so that a
difference from 46's bakes can be told from those of 47 and 48, merged since. Compared with
`tools/compare_bakes.py` (logs `data/49/compare-*.txt`, steps `data/49/steps.txt`,
`grid-steps.txt`, `base-steps.txt`).

| Step | Change | Base build |
|---|---|---|
| point bake, terrain, 5 joins | all exit 0 | all exit 0 |
| grid bake | exit 0 | exit 0 |
| grid bake-terrain | exit 1: boston's tiles reach past its terrain fetch (as in 46's run) | exit 1, same |
| grid joins | 5 of 5 exit 0 | bangkok only; boston, kamikochi, osaka, tokyo stop on a missing terrain tile |

| Comparison | Equal | Only in the change | Differ |
|---|---|---|---|
| point, 46 vs change | every tile, side file, `set.json`, terrain tile and Kamikōchi's 7 joined files | 28 joined files of the four areas 46 did not join | the 5 set reports |
| point, base vs change | everything | none | the 5 set reports, run figures only (seconds, `measured`) |
| grid, 46 vs change | every tile, side file, `set.json`, notice | 4 joined city files each of boston, kamikochi, osaka, tokyo; bangkok's 7 joined files (46 joined no bangkok) | the 5 grid reports |
| grid, base vs change | everything, bangkok's joined files included | 4 joined city files each of boston, kamikochi, osaka, tokyo: the joins that stopped before | the 5 grid reports, run figures only |

The reports' figures beyond run times that differ from 46's (segment rows read per chunk,
segments dropped outside the tiles, edges of one grade class) are the same in the base
build's bakes: they come from 47 and 48, not from this change.

### Grid mode with terrain of every area (48's fetches)

The grid terrain fetches of 48 cover every grid tile of the five areas. With the change's
build and with the reference, in parallel, each from its own data folder (`--data-dir
data/48/rs`, `data/48/py`), split by provider as 48 did (a grid folder holds one terrain
provider): `bake` of the five areas and `bake-terrain` of Bangkok and Boston into
`data/49/grid48-<baker>/baked`; `bake` and `bake-terrain` of Kamikōchi, Osaka and Tokyo into
`.../baked-gsi`; then `join` of each area in its folder (`--ids`), city and terrain. Script
`data/49/grid48.ps1`, steps `data/49/grid48-steps.txt`.

| Step | Native | Reference |
|---|---|---|
| bake, five areas (baked) | exit 0, 18.1 s | exit 0, 51.6 s |
| bake-terrain Bangkok, Boston (baked) | exit 0, 21.2 s | exit 0, 110.9 s |
| bake, three areas (baked-gsi) | exit 0, 10.3 s | exit 0, 28.9 s |
| bake-terrain three areas (baked-gsi) | exit 0, 32.3 s | exit 0, 126.1 s |
| join Bangkok, Boston, Kamikōchi, Osaka, Tokyo | 5 of 5 exit 0 | 5 of 5 exit 0 |

| Comparison | Folder | Equal | Differ |
|---|---|---|---|
| reference vs native (`byte_parity.py` exit 0, `compare_bakes.py`) | baked | city 607 (605 tiles, Bangkok's and Boston's joined), terrain 244 (242 tiles, 2 joined), ids 607, sources 605, notices 6, `set.json` 1 | reports only (each baker lays its report out its own way) |
| reference vs native | baked-gsi | city 366 (363 tiles, 3 joined), terrain 366 (363 tiles, 3 joined), ids 366, sources 363, notices 8, `set.json` 1 | reports only |
| 48's native vs change | baked | every tile, side file, `set.json`, notice and strip report | 14 joined files only in the change; the 5 set reports in run figures only (seconds, `measured`) |
| 48's native vs change | baked-gsi | every tile, side file, `set.json`, notice and strip report | 21 joined files only in the change; the 3 set reports in run figures only |

Every joined city and terrain file of the five areas in grid mode equals the reference's,
and the tiles equal 48's.

3.1 on Kamikōchi: its joined grid files are those 46's reference wrote and the native
baker did not (SHA-256 equal to `data/46/after/py-grid`): `kamikochi.city.parquet`
`4427c20a…`, `kamikochi.NOTICE.txt` `51009b51…`, `kamikochi.ids.tsv` `6e0521ae…`.

## 4.2 Checks

Changed: Rust (`native/`), two Python test suites (`native/tests/offline.py`,
`native/tests/terrain_parity.py`) and `tools/measure-native.ps1`; `src/`, `tests/` and the
viewer unchanged, so neither pytest nor the viewer's tests ran.

| Check | Exit | Result |
|---|---|---|
| `cargo fmt --check` | 0 | formatted (after `cargo fmt`) |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | no warning |
| `cargo test --locked --release` | 0 | 38 passed, 1 ignored |
| `ruff format --check` | 0 | 819 files formatted |
| `ruff check` | 0 | passed |
| `pyright` | 0 | 0 errors, 0 warnings |

## 4.3 Not tested

- Linux: postponed (owner's rule); the same bytes are checked on this machine only.
- Two nodes on one vertex and a part without area: no native code changed for them; their
  cases show no difference (2.1) and stay in `offline.py`.
- A point set whose city tiles have no terrain tile beside them (the native point join takes
  both tile kinds as one list): no case asks for it.
- `offline.py` run whole (the golden and synthetic join checks of `verify` with every case
  in one process): each new case ran alone, once before and once after the change.
- The 10 001 x 10 001 join was measured once per baker; no repeat, so no spread.
- No picture: nothing the viewer draws changed for the test areas (every existing file
  equal); views not taken: all.
