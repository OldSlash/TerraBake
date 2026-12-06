# Acceptance: 41 terrain features

Measured on this machine (Windows 11, Python 3.14, Node 24, Edge, 8 workers) on
2026-12-06, Overture release 2026-11-18.0.

## Branch and reference (tasks 1.1 and 1.2)

`change/41-terrain-features` was created from `lean-bake` (f93fb89); `git status` listed
nothing but the OpenSpec changes 40, 41 and 42, not yet committed. The sets, joined files and
terrain files of Bangkok, Tokyo, Osaka, Kamikōchi and Boston and the whole of
`data/baked/grid/` were moved to `data/baked-before/41-terrain-features/`;
`tools/compare_bakes.py` gave "equal" for each copy before the originals were removed.

## Bakes (task 5.1)

`citybake bake --all --ids --workers 8`, `citybake bake-terrain --all`, `citybake join --all`
and the grid strips' bake (`--settings data/grid-test/bake-grid.toml --areas-dir
data/grid-test/areas`) all exit 0, 340 s for the four (logs in
`data/baked-before/41-terrain-features/logs-after/`).

Against the files from before, with the canonical dump of every city file read by
`citymap` (a script outside the repository): the dump without the layers walls, land use
and terrain points equals the one from before in every file, and the header differs only in
`layers` (the new `terrain_points` entry, and `walls` where cliffs bring the layer),
`row_groups` and, in 3 Kamikōchi tiles, `attribution` (the cliffs' sources). No file is
missing on either side.

| Files | City files | Equal bytes | Other layers differ |
|---|---:|---:|---:|
| Bangkok tiles | 100 | 97 | 0 |
| Tokyo tiles | 100 | 77 | 0 |
| Osaka tiles | 100 | 81 | 0 |
| Kamikōchi tiles | 100 | 36 | 0 |
| Boston tiles | 100 | 59 | 0 |
| Joined files of the five | 5 | 0 | 0 |
| Grid strips 135 and 139 | 19 | 13 | 0 |

Every terrain tile and joined terrain file, and every terrain notice, has the bytes it had
before. The other files that differ are the city tiles' `sources.parquet` and `ids.tsv`, the
sets' `index.json`, `NOTICE.txt` and `report.json`, and the joined notices (the new layer's
counts and the index's SHA-256). `tools/compare_bakes.py` lists the same differences.

The conformance check (`pytest tests/test_conformance.py`, both readers' dumps of every
golden and baked city and terrain file, tiles included) passes on the new files: 1 796
passed.

`data/baked/grid/` also holds strip 131 and `oita.report.json`, written at 14:22 by a bake
run from the bake panel (`data/areas-extra/oita.toml`), not by this change's commands; it
is left out of every comparison here.

## Sizes (task 5.2)

Bytes on this machine, before → after. The percent of the whole set is of the city and
terrain files together (the terrain files did not change).

Joined files:

| Area | City file | Of city + terrain |
|---|---|---|
| Bangkok | 4 748 536 → 4 751 444 (+2 908 B, +0.06 %) | +0.05 % of 5 990 669 B |
| Tokyo | 6 115 415 → 6 119 229 (+3 814 B, +0.06 %) | +0.05 % of 8 154 626 B |
| Osaka | 6 643 583 → 6 646 958 (+3 375 B, +0.05 %) | +0.04 % of 8 009 324 B |
| Kamikōchi | 369 580 → 446 424 (+76 844 B, +20.79 %) | +1.79 % of 4 298 253 B |
| Boston | 3 721 507 → 3 727 918 (+6 411 B, +0.17 %) | +0.12 % of 5 473 733 B |
| The five | 21 598 621 → 21 691 973 (+93 352 B, +0.43 %) | +0.29 % of 31 926 605 B |

Point sets (100 city tiles each):

| Area | City tiles | Of city + terrain tiles |
|---|---|---|
| Bangkok | 7 146 496 → 7 149 372 (+2 876 B, +0.04 %) | +0.03 % of 8 755 353 B |
| Tokyo | 8 674 430 → 8 722 004 (+47 574 B, +0.55 %) | +0.42 % of 11 264 864 B |
| Osaka | 9 198 879 → 9 254 386 (+55 507 B, +0.60 %) | +0.50 % of 11 004 024 B |
| Kamikōchi | 1 379 491 → 1 606 323 (+226 832 B, +16.44 %) | +3.95 % of 5 744 025 B |
| Boston | 5 985 306 → 6 065 637 (+80 331 B, +1.34 %) | +0.99 % of 8 150 562 B |
| The five | 32 384 602 → 32 797 722 (+413 120 B, +1.28 %) | +0.92 % of 44 918 828 B |

Grid strips (the tiles of each area's chunks; the strips hold no terrain tiles):

| Area | Strip | Tiles | City tiles | Walls | Land use | Terrain points |
|---|---|---:|---|---:|---:|---:|
| Tokyo | 139 | 10 | 743 989 → 746 958 (+2 969 B, +0.40 %) | +0 | +0 | +1 299 |
| Osaka | 135 | 5 | 394 818 → 403 639 (+8 821 B, +2.23 %) | +0 | +0 | +3 817 |
| Kobe (not a test area) | 135 | 4 | 271 880 → 274 759 (+2 879 B, +1.06 %) | +0 | +0 | +1 213 |

Bangkok, Kamikōchi and Boston have no grid strip.

Per layer, the bytes of its row groups (from the header's `row_groups`) before → after;
"other layers" is the change in all other layers' row groups, "rest" the change in the
Parquet footer and the header. The land use column is the rock row: it counts only the
change against the old sand, since rock was in the file before as sand.

| Area | File | Walls (cliffs) | Land use (rock, scree, glacier) | Terrain points | Other layers | Rest |
|---|---|---|---|---|---:|---:|
| Bangkok | joined | 99 350 → 99 350 (+0) | 233 978 → 233 979 (+1) | 0 → 1 213 | +0 | +1 694 |
| Bangkok | set | 189 383 → 189 383 (+0) | 341 495 → 341 494 (−1) | 0 → 1 213 | +0 | +1 664 |
| Tokyo | joined | 59 859 → 60 392 (+533) | 276 561 → 276 562 (+1) | 0 → 1 543 | +0 | +1 737 |
| Tokyo | set | 121 767 → 124 985 (+3 218) | 381 238 → 381 238 (+0) | 0 → 17 459 | +0 | +26 897 |
| Osaka | joined | 65 113 → 65 113 (+0) | 294 982 → 294 983 (+1) | 0 → 1 646 | +0 | +1 728 |
| Osaka | set | 135 640 → 135 640 (+0) | 402 628 → 402 628 (+0) | 0 → 23 799 | +0 | +31 708 |
| Kamikōchi | joined | 0 → 44 555 (+44 555) | 28 404 → 30 655 (+2 251) | 0 → 1 560 | +0 | +28 478 |
| Kamikōchi | set | 0 → 77 827 (+77 827) | 69 877 → 74 211 (+4 334) | 0 → 21 696 | +7 475 | +115 500 |
| Boston | joined | 59 579 → 62 410 (+2 831) | 251 008 → 251 162 (+154) | 0 → 1 588 | +0 | +1 838 |
| Boston | set | 120 943 → 129 636 (+8 693) | 350 863 → 351 065 (+202) | 0 → 27 380 | +0 | +44 056 |

The joined terrain point layer costs 1 213 to 1 646 B in its one row group (the design
measured about 3 KB, footer included). In a set the points are spread over the tiles that
own them, a row group each, so the sets pay more (Tokyo +17 459 B of row groups and most of
its +26 897 B of footer over 14 tiles). Kamikōchi pays most: its tiles had no wall layer, so
the cliffs bring the layer with its row groups and its two columns, which every other row
group of a tile without buildings now carries as nulls (+7 475 B in other layers' row
groups). The design's table gave Kamikōchi +84 602 B on the joined file with the rock on
top of the old sand and a 16-bit elevation; measured: +76 844 B.

## Counts (task 5.3)

From each set's `report.json`. Terrain points written per kind, those with an elevation in
brackets:

| Area | Peak | Saddle | Volcano | Hill | Cliff | Cave entrance | Rock | Other | With an elevation |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Bangkok | 0 | 0 | 0 | 0 | 0 | 0 | 1 (0) | 0 | 0 |
| Tokyo | 6 (3) | 0 | 0 | 0 | 0 | 0 | 23 (0) | 0 | 3 |
| Osaka | 2 (1) | 0 | 0 | 0 | 0 | 0 | 57 (0) | 0 | 1 |
| Kamikōchi | 24 (20) | 4 (0) | 1 (1) | 0 | 0 | 0 | 1 (1) | 0 | 22 |
| Boston | 17 (16) | 0 | 0 | 0 | 0 | 0 | 14 (0) | 0 | 16 |

No class of subtype physical fell to kind 0 in any area. In every joined file all terrain
points lie in block −1, one row group; the highest elevation is 3 190 m (Kamikōchi), then
Boston 62.0 m, Tokyo 45.0 m, Osaka 26.0 m. Cliffs and land use:

| Area | Cliffs | Cliff length | Cliffs read as line / polygon | Rock | Scree | Glacier |
|---|---:|---:|---|---:|---:|---:|
| Bangkok | 0 | 0 km | 0 / 0 | 2 | 0 | 0 |
| Tokyo | 18 | 1.142 km | 18 / 0 | 0 | 1 | 0 |
| Osaka | 0 | 0 km | 0 / 0 | 0 | 1 | 0 |
| Kamikōchi | 588 | 63.498 km | 587 / 1 | 18 | 36 | 0 |
| Boston | 22 | 12.815 km | 7 / 15 | 25 | 4 | 0 |

Every cliff has height 0 and source unknown. Kamikōchi's scree counts 35 scree and 1
shingle. No area has a glacier in its tiles: Kamikōchi's one glacier polygon lies at
36.333° N, about 3.1 km north of the area's box, in the fetch's margin. The land use
report's "skipped as terrain points and walls" counts the physical and rock points and lines
the layer no longer drops: Bangkok 1, Tokyo 47, Osaka 59, Kamikōchi 623, Boston 38.

## Pictures (task 6.1)

Shot with the repository served on port 8000: Kamikōchi's named views with terrain
(`data/screens/41/kamikochi-terrain/`), Tokyo's and Boston's named views
(`data/screens/41/tokyo/`, `data/screens/41/boston/`); 30 views, none failed, no console
error. Every PNG was opened and judged against the `visual-acceptance` spec.

To see what this change alone moves, each view of the three areas was also shot with
terrain on the joined files from before and from after it with the same camera
(`--file`, `data/screens/41/file-before/` and `file-after/`) and compared pixel by pixel.
Outside the counters box the pictures differ only where the change draws: Tokyo 0 pixels in
11 views, 27 in `overview` and 7 in `chidorigafuchi-portal` (the counters' longer line);
Boston 0 in 5 views, 2 to 47 in 3 and 224 in `overview` (the rock along Logan airport's
shore, sand-coloured before, rock grey now); Kamikōchi 0 in 4 views, 451 to 14 314 in the
others (scree and the Azusa's gravel bed from the sand colour to grey, and the cliff bands).

| View | Terrain | Judgement |
|---|---|---|
| kamikochi-overview | on | The whole box on its terrain; scree in light grey on the Hotaka slopes and the Azusa's gravel bed, no sand colour there; cliffs too thin to show at this distance. Passes. |
| kamikochi-kappa-bridge | on | Kappa Bridge raised over the Azusa, buildings on the ground; unchanged by this change. Passes. |
| kamikochi-taisho-pond | on | Taisho Pond and its forest; no cliff in the view. Passes. |
| kamikochi-forest-trails | on | Trails as thin ribbons in forest; a cliff shows as a dark band on the slope, top left, no body. Passes. |
| kamikochi-streams | on | Streams and the river; several cliffs as dark bands lying on the slopes (top, right, bottom left), none standing. Passes. |
| kamikochi-slope-road | on | The road on its slope, a portal; unchanged. Passes. |
| kamikochi-seam-switchback | on | The switchback across the tile corner; a cliff band top left on the slope. Passes. |
| kamikochi-slope-corner | on | The slope with the pond; unchanged. Passes. |
| tokyo-overview | off | The whole box, nothing outside it; no visible change. Passes. |
| tokyo-palace-moats | off | Moats and palace grounds; unchanged. Passes. |
| tokyo-tokyo-station | off | The station's tracks and towers; unchanged. Passes. |
| tokyo-shuto-expressway | off | The expressway over the river; unchanged. Passes. |
| tokyo-marunouchi-towers | off | Towers and rail; unchanged. Passes. |
| tokyo-chidorigafuchi-portal | off | The portal at the moat; unchanged. Passes. |
| tokyo-hama-rikyu-expressway | off | The expressway along the garden; unchanged. Passes. |
| tokyo-palace-walls | off | The palace walls still stand as low bodies; no cliff band. Passes. |
| tokyo-aoyama | off | Aoyama cemetery and the streets around; unchanged. Passes. |
| tokyo-dense-houses | off | Dense houses and the viaducts; unchanged. Passes. |
| tokyo-markings | off | Road markings under the viaduct; unchanged. Passes. |
| tokyo-viaduct-edge | off | The viaduct ending at the box edge; unchanged. Passes. |
| tokyo-seam-expressway | off | The expressway across the tile corner; unchanged. Passes. |
| boston-overview | off | The whole box; rock along the airport's shore in grey. Passes. |
| boston-financial-district | off | Towers and the harbour bridges; unchanged. Passes. |
| boston-boston-common | off | The Common and the Public Garden; unchanged. Passes. |
| boston-charles-river | off | The river and its bridge; unchanged. Passes. |
| boston-back-bay | off | Back Bay's rows of houses; unchanged. Passes. |
| boston-markings | off | Markings on Back Bay's streets; unchanged. Passes. |
| boston-seam-river | off | The esplanade across the tile seam; unchanged. Passes. |
| boston-seam-harbour | off | The harbour park across the seam; unchanged. Passes. |
| boston-hill-corner | off | The Common at the tile corner; unchanged. Passes. |

The viewer spec's scenarios: "Cliff in a mountain area" is seen in `kamikochi-streams`,
`forest-trails` and `seam-switchback` (dark bands on the slope, no wall body); "Scree above
the forest" in `kamikochi-overview` (light grey, neither the ground colour nor the sand
colour); "File with terrain points" in every view (the page loads without error and draws
no mark for them).

Views not taken: Kamikōchi's views without terrain; Tokyo's and Boston's views with terrain
other than as the comparison above; every view of Bangkok, Osaka and Kobe; every view on a
tile set (`--set`), with the tile borders, with markings or with
`--colour height-source`. No named view looks at a glacier (none is baked) or at a terrain
point.

## Checks (tasks 7.1 and 7.2)

The five checks, run once on the final code with the new bakes in `data/baked/` (log in
`data/baked-before/41-terrain-features/logs-after/checks.log`), all exit 0:

| Check | Result |
|---|---|
| `ruff format --check` | 536 files already formatted |
| `ruff check` | All checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 3 428 passed, 6 skipped in 1 034 s |
| `node --test "viewer/**/*.test.mjs"` | 409 passed, 0 failed |

The 6 skipped: the seam anchors of five sets baked before the anchors existed (the 100 km
Bangkok, Lisbon, London, Providence, Yerevan) and the graph test, which finds no set baked
with the road graph.

`openspec validate 41-terrain-features --strict --no-interactive`: "Change
'41-terrain-features' is valid", exit 0.

## Not tested (task 7.3)

- Linux, and any machine other than this one.
- A summit above 6 553 m, on real data or in a test: the highest elevation baked is
  3 190 m (Kamikōchi), the highest in the tests 3 190 m.
- A glacier larger than a block, and any glacier at all on real data: none lies in the
  tiles of the five areas.
- An area outside the five and Kobe; Kobe only in its grid strip. The other areas in
  `data/baked/` (Lisbon, London, Providence, Yerevan, Bay Coast, Da Nang, the 100 km
  Bangkok, Kobe's set) were baked before this change and hold no terrain points; they read as
  before.
- Terrain points of kinds hill, cliff and cave entrance on real data: none lies in the tiles
  of the five areas (Boston's hills, cave entrance and cliff points lie outside its tiles).
- Cliffs drawn on a tile set, and any view listed above as not taken.
- The bake panel with the new layer.
