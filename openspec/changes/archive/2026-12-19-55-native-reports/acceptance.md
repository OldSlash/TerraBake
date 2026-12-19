# Acceptance of 55-native-reports

Machine: this one (Windows 11). Overture release `2026-11-18.0`. Script:
`data/55/report_diff.py` (left out: `steps_seconds`, `total_seconds`, `memory`,
`placement_error_m` at any depth, and `/tool/name`); runner `data/55/diff-all.ps1`; raw
lists `data/55/logs/before-*.txt`.

## 2.1 The differences of the paired bakes at hand (older native builds)

Reports that differ, per folder pair and kind (all reports of every pair differ):

| Pair (reference / native) | city set | city grid | city join | terrain set | terrain strip | terrain join |
|---|---|---|---|---|---|---|
| `data/48/py` / `rs` `baked` | | 5 | | | 2 | |
| `data/48/py` / `rs` `baked-gsi` | | 3 | | | 3 | |
| `data/48/strip-*` `baked-ok` | | 2 | | | 1 | |
| `data/48/strip-*` `baked-ko` | | 2 | 1 | | 1 | 1 |
| `data/48/edge-*` `baked` | | 1 | | | 2 | |
| `data/49/grid48-*` `baked` | | 5 | 2 | | 2 | 2 |
| `data/49/grid48-*` `baked-gsi` | | 3 | 3 | | 3 | 3 |
| `data/46/after/*-point` | 5 | | 1 | 5 | | 1 |

Fields over all eight pairs, by kind and top key: values (same path, other value) / only in
the reference / only in the native report, and where each is counted.

| Kind | Field | Value | Only ref. | Only native | Reference | Native |
|---|---|---|---|---|---|---|
| city set, grid | `settings` | 0 | 78 | 260 | `Settings.as_dict()` via `tile_bake.py` `report()` | `pipeline.rs` report `settings` (the header's settings) |
| city set, grid | `set` | 0 | 509 | 140 | `tile_bake.py` `report()` (`systems`, `outline`, `km2`, `overhang_m`, ...) | `pipeline.rs` report `set` |
| city set, grid | `layers` | 66 | 593 | 71 | `tile_bake.py` `layer_figures()`, readers in `src/citybake/` | `report.rs` `Set::finish` (inputs by fingerprint) |
| city set, grid | `figures` | 84 624 | 7 249 | 4 476 | `src/citybake/figures.py` per whole feature before tiling | `report.rs` `Set::feature` per piece in the tiles, `Segments` |
| city set, grid | `chunks[]` | 17 | 1 832 | 94 | `tile_bake.py` `chunk_entries` (`estimate`, `network`, `written`) | `report.rs` `Set::chunk` (`seconds`) |
| city set, grid | `estimate` | 57 | 0 | 0 | size warning (`warning.py`) | `report.rs` `Estimate` ("Osaka reference") |
| city set, grid | `measured` | 0 | 0 | 52 | `tile_bake.py` `report()` | `report.rs` `Set::finish` |
| city set, grid | `sizes` | 26 | 0 | 0 | `tile_bake.py` sizes `result()` (`side_files_bytes`) | `pipeline.rs` |
| city set, grid | `sources` | 0 | 979 | 107 | `tile_bake.py` sources `result()` (credit, licence, url, first_source, named) | `report.rs` `Set::feature` (pieces per dataset) |
| city set, grid | `bytes`, `rows`, `seconds`, `tiles`, `verification`, `workers` | 0 | 0 | 504 | not written | `pipeline.rs` report |
| city join | `name`, `block_m`, `block_min`, `blocks_x`, `extent_m`, `first_source_rule`, `joined_from`, `layers`, `sources` | 0 | 795 | 0 | `src/citybake_cli/join.py` `:1265` | not written |
| city join | `settings`, `bytes`, `rows`, `tiles` | 0 | 21 | 161 | `join.py` | `native/join.rs` `:561` |
| terrain set, strip | `settings` | 0 | 779 | 76 | `terrain_bake.py` `:1510` (`terrain`, `tiles`) | `terrain.rs` `:1592` (`block_m`, `cell_m`, ...) |
| terrain set, strip | `chunks`, `borders_compared`, `elevation_tiles`, `bytes`, `finer_than_data` | 0 | 304 | 0 | `terrain_bake.py` `:1505-1545` | not written |
| terrain set, strip | `points` | 0 | 170 | 19 | `terrain_bake.py` (`total`, `by_source`, `without_data`, `by_level`, `around_anchors`) | `terrain.rs` (`points`, `points_by_source`) |
| terrain set, strip | `heights_m` | 13 | 0 | 0 | `terrain_bake.py` | `terrain.rs` |
| terrain set, strip | `anchor_cells`, `missing_anchor_cells`, `points_by_source`, `sizes`, `sources` | 0 | 0 | 581 | not written | `terrain.rs` `:1592` |
| terrain join | `file`, `from`, `extent_m`, `heights_m`, `points`, `finer_than_data` | 0 | 156 | 7 | `src/citybake_cli/terrain_join.py` `:487-510` | `native/join.rs` terrain part |
| terrain join | `settings`, `sizes`, `tiles`, `tool/version` | 0 | 0 | 157 | not written | `native/join.rs` |

Of the 84 624 figure values, 84 430 are `figures/segments/heights/steeper_ramps` (other rows
in another order); the other 194 are counts per piece against counts per whole feature
(`data_source`, `height_source`, spans).

## 3.1 City reports

Native city bakes of the five areas (`data/55/bake-grid.ps1 -Steps bake` from 48's fetches,
`data/55/bake-point.ps1 -Steps bake` from `data/raw`) against the reference's
(`data/49/grid48-py/baked/grid`, `data/46/after/py-point`), `report_diff.py` (run figures and
`tool.name` left out); logs `data/55/logs/grid-city-9.txt`, `point-city-3.txt`.

| Report | Grid | Point |
|---|---|---|
| Bangkok | equal | equal |
| Boston | equal | equal |
| Kamikōchi | equal | equal |
| Osaka | equal | equal |
| Tokyo | equal | equal |

City tiles, sources files and ids of both bakes: equal to the native bakes before the change
(`compare-grid-city-4.txt`, `compare-point-city-2.txt`: 0 differences outside the terrain
files and `set.json`, which these city-only runs leave without their terrain part).

What it took, per group of 2.1: the reference's `settings`, `set` (systems, outline, km²,
overhang), `sources` (credit, licence, link, first source and named per layer),
`estimate` (the size warning), `sizes` (side files without ids), `measured`; per chunk
`written`, `estimate` and `network` (the segments and the seven height counters of
`citybake.heights`, the clash count by the reference's two passes); `layers` with every
reason of the reference's readers; `figures` by whole feature the first chunk writes, with
the labels and tallies of every raw row read, the polygon figures of the tiles and the
segment facts; the steeper ramps sorted as the reference sorts listed items. The native
positions along the height network follow the reference's running sum, and the edge length
of span placement its operation order, so that ties fall the same way.

The settings the five areas leave out, on Kamikōchi in point mode from `data/raw`, both
bakers (`data/55/cases.ps1`; settings in `data/55/settings/`, the polygon area in
`data/55/areas/`; logs `data/55/logs/cases-*-2.txt`):

| Case | Reports | Differing |
|---|---|---|
| `graph = true` and all 18 `[infrastructure]` types (108 infrastructure features written), with the join | city set, city join | 0 |
| the area given by a polygon (`outline` with `polygon`) | city set | 0 |
| the five extras the reference bakes on (`street_names`, `places`, `roof_shape`, `facade_material`, `num_floors`) | city set | 0 |

## 3.2 Terrain reports

Native terrain bakes of the five areas against the reference's; logs
`data/55/logs/grid-all-2.txt`, `grid-gsi-all-2.txt`, `point-all-2.txt`.

| Report | Grid (strip report) | Point (set report) |
|---|---|---|
| Bangkok | `grid/100`: equal | equal |
| Boston | `grid/-72`: equal | equal |
| Kamikōchi, Osaka, Tokyo | `grid/137`, `grid/135`, `grid/139`: equal | equal, equal, equal |

## 3.3 Join reports

| Join | City report | Terrain report |
|---|---|---|
| Kamikōchi, point | equal | equal |
| Bangkok, grid | equal | equal |
| Boston, grid | equal | equal |
| Kamikōchi, grid | equal | equal |
| Osaka, grid | equal | equal |
| Tokyo, grid | equal | equal |

## 3.4 Strip and edge area

`data/55/strip-edge.ps1` (48's steps) against `data/48/strip-py`, `data/48/edge-py`; logs
`data/55/logs/after2-strip-ok.txt`, `after2-strip-ko.txt`, `after2-edge.txt`.

| Folder | Reports | Differing |
|---|---|---|
| Osaka then Kobe (`baked-ok`) | 2 city grid, 1 terrain strip | 0 |
| Kobe then Osaka with Osaka joined (`baked-ko`) | 2 city grid, 1 terrain strip, 2 join | 0 |
| Tijuana (`edge`, strips -118 and -117) | 1 city grid, 2 terrain strip | 0 |

Cost of the sampling figures, measured back to back on this machine (`data/55/time.ps1`:
the base build, tip of `feature/python-to-rust`, in its own target folder; bake-terrain of
Kamikōchi, Osaka and Tokyo from 48's fetches, twice each):

| Build | Round 1 | Round 2 |
|---|---|---|
| base | 41.7 s | 41.0 s |
| this change | 41.6 s | 42.4 s |

Of this change's time, the figures take 0.17 to 0.27 s per area (a stage timer, taken out
again): they come from the level each point's sampling found and the anchors' sampling as
the tiles ran it, no point sampled twice.

## 3.5 `docs/native.md`

The report paragraph and the comparison paragraph rewritten; `grep -i "differ|diagnostic|
other_tiles_bytes_read"` finds nothing in it.

## 4.1 Map files

Final build, `data/55/final.ps1`, then `data/55/final-compare.ps1` (`tools/compare_bakes.py`
against the native bakes before the change; logs `data/55/logs/final-compare-*.txt`,
`final-reports-*.txt`).

| Bake | Against | Files differing outside the reports | Reports against the reference |
|---|---|---|---|
| point, five areas, terrain, Kamikōchi joined | `data/46/after/rs-point` | 0 | 0 of 12 differ |
| grid from `data/raw`, five areas, terrain | `data/46/after/rs-grid` | 0 | 0 of 6 differ; Kamikōchi's joined report only in `py-grid` (46 joined it there, not in its native run) |
| grid from 48's fetches, `baked` | `data/49/grid48-rs/baked` | 0 | 0 of 11 differ |
| grid from 48's fetches, `baked-gsi` | `data/49/grid48-rs/baked-gsi` | 0 | 0 of 12 differ |

Boston's terrain in the grid run from `data/raw` stops as it did before the change: the fetch
lacks tile 15/9921/12119. Run again after the graph and infrastructure figures (the line
marks of the default bake moved into a function, the connectors' offsets added): the same
results in every row.

## 4.2 Checks

Rust only changed (`native/`); no Python, no `reader/`. `cargo fmt`, then the checks of
`docs/native.md`, once with the final code (`data/55/checks.ps1`):

| Check | Exit | Result |
|---|---|---|
| `cargo fmt --check` | 0 | formatted |
| `cargo clippy --locked --release --all-targets -- -D warnings` | 0 | no warning |
| `cargo test --locked --release` | 0 | 40 passed, 2 ignored |

## Orchestrator's check

Kamikōchi in grid mode from 48's fetch (`data/55/cases-grid.ps1`), both bakers:

| Case | Tiles | City files | Reports differing |
|---|---|---|---|
| Road graph and every infrastructure type | 121 | equal | 0 |
| Area given by a list of four tiles (`data/55/areas-tiles/`) | 4 | equal | 0 |

## 4.3 Not tested

- The four extras only the native baker bakes (`building_names`, `speed_limits`,
  `prohibited_transitions`, `operating_status`): the reference stops on them, so there is no
  report to pair.
- `--trace-memory` (a run figure under `memory`).
- Linux (postponed).
