# Acceptance: 36 road graph

Machine: the owner's Windows 11 machine. Data: release `2026-11-18.0`. Tile sets of 100
tiles of 1 km, `--ids`.

## Reference (tasks 1.2 to 1.4)

The sets and joined files of the five test areas and Kobe were copied to
`data/baked-before/36-road-graph/`, and `data/baked/grid/` moved to
`data/baked-before/36-road-graph/grid/`. Tokyo's and Kobe's sets baked again from the tip of
`lean-bake` equal their copies (`tools/compare_bakes.py`: equal).

Bake times before the change (seconds; the steps are summed over all layers, `spans` and
`heights` are the segment layer's own):

| Area | Run | Total | spans | heights | simplify | cut | encode |
|---|---|---:|---:|---:|---:|---:|---:|
| Tokyo | 1 | 36.37 | 4.00 | 9.29 | 0.49 | 3.32 | 5.02 |
| Tokyo | 2 | 35.02 | 4.01 | 8.59 | 0.48 | 3.26 | 4.94 |
| Kobe | 1 | 9.87 | 1.22 | 2.14 | 0.14 | 1.18 | 1.59 |
| Kobe | 2 | 9.58 | 1.19 | 2.03 | 0.13 | 1.15 | 1.55 |

Shots before the change: `node viewer/tools/shoot.mjs --all --run 36/before` and
`--all --set --run 36/before-set`, 49 views each, none failed.

## Graph off: the same bytes (task 7.1)

With the change's code and the shipped `bake.toml` (no `graph`), the five test areas and Kobe
baked again with `--ids`, joined again (`citybake join --all`, and Kobe), and the grid strips
baked again from `data/grid-test/`. `tools/compare_bakes.py` against the copies of task 1.2:

| Compared | Result |
|---|---|
| Sets of Bangkok, Tokyo, Osaka, Kamikōchi, Boston, Kobe (point mode) | equal, each |
| Their joined city and terrain files, notices and reports | equal |
| Grid strips 135 and 139 (grid mode) | equal |

## Graph on: what it costs (task 7.2)

Baked with `data/graph-test/bake-graph.toml` (the shipped settings with `graph = true`),
`--ids`, and joined; the grid strips with the grid settings and `graph = true` (the strips
without the graph were removed first: they equal their copies, and a strip holds tiles of one
set of header settings). Measured on this machine against the copies of task 1.2; the whole
set is every file in `data/baked/<area>/` (tiles, side files, id lists, terrain tiles,
index, notice, report).

| Area | City files of the set | Whole set | Joined city file |
|---|---|---|---|
| Bangkok | 7.12 → 7.73 MB (+0.60 MB, +8.5 %) | 23.82 → 24.43 MB (+2.5 %) | 4.75 → 5.17 MB (+9.0 %) |
| Tokyo | 8.62 → 9.54 MB (+0.92 MB, +10.6 %) | 30.10 → 31.01 MB (+3.1 %) | 6.11 → 6.85 MB (+12.0 %) |
| Osaka | 9.16 → 9.92 MB (+0.76 MB, +8.3 %) | 32.13 → 32.90 MB (+2.4 %) | 6.64 → 7.22 MB (+8.7 %) |
| Kamikōchi | 1.38 → 1.49 MB (+0.11 MB, +7.9 %) | 6.13 → 6.24 MB (+1.8 %) | 0.37 → 0.40 MB (+8.2 %) |
| Boston | 5.97 → 6.72 MB (+0.76 MB, +12.7 %) | 17.93 → 18.69 MB (+4.2 %) | 3.72 → 4.31 MB (+15.9 %) |
| Five areas | 32.26 → 35.40 MB (+3.15 MB, +9.8 %) | 110.11 → 113.26 MB (+2.9 %) | 21.59 → 23.95 MB (+10.9 %) |
| Kobe (not a test area) | 4.12 → 4.45 MB (+8.2 %) | 13.08 → 13.42 MB (+2.6 %) | 2.34 → 2.54 MB (+8.5 %) |

The proposal's measurement before the change gave +3.22 MB (+10.0 %, +2.9 %) for the city
files of the five areas; the bake gives +3.15 MB (+9.8 %, +2.9 %).

Graph figures of the set reports:

| Area | Nodes | On grid lines | Edges | References in tiles | Vertices kept for nodes | Connector off its vertex (> 0.1 m); largest distance |
|---|---:|---:|---:|---:|---:|---|
| Bangkok | 63 127 | 13 | 83 855 | 126 465 | 31 953 | 0; 0.033 m |
| Tokyo | 105 893 | 27 | 158 579 | 230 140 | 67 250 | 0; 0.026 m |
| Osaka | 81 256 | 19 | 124 215 | 190 913 | 45 487 | 0; 0.073 m |
| Kamikōchi | 406 | 0 | 523 | 888 | 54 | 0; 0 m |
| Boston | 81 652 | 16 | 125 035 | 179 620 | 54 682 | 0; 0.001 m |
| Kobe | 23 058 | 7 | 34 489 | 57 178 | 8 670 | 0; 0.015 m |

No reference was lost with a part or dropped on a vertex another node holds, in any area. No
bake stopped on two nodes in one place on a tile border.

## Graph on: bake time (task 7.3)

| Area | Run | Total | spans | heights | simplify | cut | encode |
|---|---|---:|---:|---:|---:|---:|---:|
| Tokyo | 1 | 38.48 | 4.04 | 10.06 | 0.52 | 3.58 | 5.59 |
| Tokyo | 2 | 38.33 | 4.07 | 10.03 | 0.52 | 3.55 | 5.56 |
| Kobe | 1 | 10.43 | 1.20 | 2.30 | 0.15 | 1.25 | 1.75 |
| Kobe | 2 | 10.61 | 1.23 | 2.35 | 0.15 | 1.26 | 1.76 |

Against task 1.3: Tokyo about 3 s (8 %) longer, Kobe about 0.8 s (8 %), mostly in the heights
step (the connectors joined into keys) and in the cut and encode steps (more vertices and
two more columns).

## Pictures (task 7.5)

Shot with the graph on: `--all --run 36/graph --compare data/screens/36/before` and
`--all --set --run 36/graph-set --compare data/screens/36/before-set`. Every view of both runs
differs from its shot before the change, by 25 to 31 266 pixels of 1 600 000 (at most
1.95 %, median 0.8 %); none is blank, none has a console error, every view was the same
in its repeat. Each view was looked at beside its shot from before with the differing
pixels marked: the differences are thin strips along the edges of road, rail and footway
ribbons (most at the tracks of Tokyo Station, the paths of Boston Common and Aoyama
cemetery, and Osaka Castle park, where many connectors lie inside segments), and in the
joined views the counters, which count more vertices. The restored node vertices move a
ribbon by at most the simplification tolerance (1 m). No feature is missing or added, no seam
opened, buildings, water, green, land use, walls, trees and terrain are the same.

Pixels counted over the whole picture, the counters included (the shooting tool leaves the
counters out on a set: there 47 of 49 views differ).

| View | Joined file: pixels differing | Tile set: pixels differing | Judgement |
|---|---:|---:|---|
| bangkok-canals | 18919 | 18944 | same picture; strips along the edges of roads and rail |
| bangkok-elevated-rail | 11401 | 11411 | same picture; strips along the edges of roads and rail |
| bangkok-expressway | 22810 | 22791 | same picture; strips along the park's paths and the roads |
| bangkok-markings | 5635 | 5655 | same picture; strips along the edges of roads and rail |
| bangkok-old-town | 25246 | 25212 | same picture; strips along the edges of roads and rail |
| bangkok-overview | 5422 | 5412 | same picture; strips along the edges of roads and rail |
| bangkok-rama8-bridge | 8275 | 8290 | same picture; strips along the edges of roads and rail |
| bangkok-river-bridges | 16575 | 16588 | same picture; strips along the edges of roads and rail |
| bangkok-seam-river | 7618 | 7617 | same picture; strips along the edges of roads and rail |
| boston-back-bay | 11702 | 11726 | same picture; strips along the edges of roads and rail |
| boston-boston-common | 17255 | 17299 | same picture; strips along the Common's paths and the roads |
| boston-charles-river | 18838 | 18847 | same picture; strips along the edges of roads and rail |
| boston-financial-district | 12221 | 12139 | same picture; strips along the edges of roads and rail |
| boston-hill-corner | 22391 | 22361 | same picture; strips along the paths of the Common and the Public Garden |
| boston-markings | 11893 | 11972 | same picture; strips along the edges of roads and rail |
| boston-overview | 4769 | 4762 | same picture; strips along the edges of roads and rail |
| boston-seam-harbour | 4795 | 4778 | same picture; strips along the edges of roads and rail |
| boston-seam-river | 11195 | 11261 | same picture; strips along the edges of roads and rail |
| kamikochi-forest-trails | 184 | 184 | same picture; counters and a few strips along roads |
| kamikochi-kappa-bridge | 3862 | 3862 | same picture; strips along the edges of roads and paths |
| kamikochi-overview | 67 | 67 | same picture; counters |
| kamikochi-seam-switchback | 106 | 93 | same picture; counters |
| kamikochi-slope-corner | 424 | 431 | same picture; counters and a few strips along the road |
| kamikochi-slope-road | 1175 | 1182 | same picture; strips along one edge of the road |
| kamikochi-streams | 102 | 125 | same picture; counters |
| kamikochi-taisho-pond | 670 | 677 | same picture; counters and a few strips along the road |
| osaka-castle-moats | 28079 | 28065 | same picture; strips along the park's paths, the tracks and the roads |
| osaka-castle-walls | 20250 | 20235 | same picture; strips along the park's paths and the roads |
| osaka-dotonbori | 12811 | 12809 | same picture; strips along the edges of roads and rail |
| osaka-markings | 12701 | 12682 | same picture; strips along the edges of roads and rail |
| osaka-minatomachi | 6556 | 6555 | same picture; strips along the edges of roads and rail |
| osaka-nakanoshima-line | 15511 | 15521 | same picture; strips along the edges of roads and rail |
| osaka-nakanoshima | 15720 | 15743 | same picture; strips along the edges of roads and rail |
| osaka-overview | 4507 | 4510 | same picture; strips along the edges of roads and rail |
| osaka-seam-river | 14369 | 14354 | same picture; strips along the edges of roads and rail |
| osaka-west-waterfront | 13913 | 13940 | same picture; strips along the edges of roads and rail |
| osaka-yodogawa-portal | 7117 | 7093 | same picture; strips along the edges of roads and rail |
| tokyo-aoyama | 24009 | 23974 | same picture; strips along the cemetery's paths and the roads |
| tokyo-chidorigafuchi-portal | 17563 | 17576 | same picture; strips along the edges of roads and rail |
| tokyo-dense-houses | 18596 | 18575 | same picture; strips along the edges of roads and rail |
| tokyo-hama-rikyu-expressway | 14423 | 14462 | same picture; strips along the edges of roads and rail |
| tokyo-markings | 25047 | 25039 | same picture; strips along the edges of roads and their markings |
| tokyo-marunouchi-towers | 24090 | 24097 | same picture; strips along the station's tracks and the roads |
| tokyo-overview | 7498 | 7526 | same picture; strips along the edges of roads and rail |
| tokyo-palace-moats | 30778 | 30787 | same picture; strips along the edges of roads and rail |
| tokyo-palace-walls | 13664 | 13646 | same picture; strips along the palace grounds' paths |
| tokyo-seam-expressway | 12513 | 12495 | same picture; strips along the edges of roads and rail |
| tokyo-shuto-expressway | 16477 | 16500 | same picture; strips along the edges of roads and rail |
| tokyo-tokyo-station | 31266 | 31231 | same picture; strips along the tracks of the station and the roads |

Views not taken: none.

## Tests on the graph-on data (task 7.4)

The first full `pytest` on the graph-on data (2 835 passed, 972 s) failed in one place: the
new check that the graph of every set's tiles equals the graph of its joined file, in
Bangkok, Tokyo, Osaka, Boston and Kobe (Kamikōchi passed). Two causes, both found by looking
at the failing nodes:

- The design identified a node on a tile border by its x, y and height. The height rules
  may give the rows meeting at one node different heights there (a footway kept on the
  ground where a road's ramp has risen, a portal), so a node has no single height. Fixed in
  the bake: across tiles a node on a grid line is known by its x and y; the check stops a
  bake for two nodes at one x and y on a grid line (none in the five areas, Kobe and the grid
  strips); the design, the specs and `docs/ARCHITECTURE.md` say so. A new test bakes a
  footbridge and a footway on the ground sharing a connector on a border, at two heights,
  and finds one node in the tiles and in the joined file.
- The test itself compared nodes by one place. A connector the data puts on slightly
  different points of two segments is one node at two points: three such nodes in the five
  areas and Kobe (Tokyo 1.97 m, Osaka 0.10 m, Boston 0.14 m apart, none on a grid line). The
  test now compares each node by the places of all its references.

Baked again after the fix: every tile and every joined file has the bytes of the first
graph-on bake, and the report figures are the same, so the sizes, figures and pictures above
stand. `tests/test_graph.py` then passed, its six real sets included (23 tests, 15 s).

The code changed after task 7.1 runs only where the segment layer carries node lists (the
check, the border points of the figures, the join's node ids), so the graph-off comparison
of task 7.1 stands; it was not run again.

## The five checks (task 8.1)

On the change's final code, with the graph-on sets, joined files and grid strips in
`data/baked/`:

| Check | Result |
|---|---|
| `ruff format --check` | 445 files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 2 841 passed in 932 s (the conformance check of every file, the seam checks, `tests/test_viewer_sets.py` and `tests/test_graph.py` with its six real sets among them) |
| `node --test "viewer/**/*.test.mjs"` | 324 passed |

`openspec validate 36-road-graph --strict --no-interactive`: valid.

## Not tested

- Linux (postponed) and any machine other than this one.
- The 100 × 100 km Bangkok area and the other local areas: not baked with the graph.
- `--workers N` with the graph: the tiles' independence of the chunks was tested (one chunk
  against a chunk per tile, and two grid areas of different chunks), parallel processes were
  not.
- Tile edges other than 1 km with the graph.
- The graph of the grid strips against a joined file: the strips were baked with the graph and
  pass the conformance and seam checks, but no grid area was joined and compared.
- The stop for two nodes at one x and y on a tile border on real data: it never happened;
  only the synthetic test triggers it.
- A reader building a route, and the graph drawn: the viewer draws nothing from it.
- The peak memory of the join's map of node ids, apart from the join's process peak.
- Releases other than 2026-11-18.0.
