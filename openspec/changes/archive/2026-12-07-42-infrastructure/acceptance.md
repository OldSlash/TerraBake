# Acceptance: 42 infrastructure

Measured on this machine (Windows 11, Python 3.14, Node 24, Edge, 8 workers) on 2026-12-06,
Overture release 2026-11-18.0. Every byte count is the size of a file on disk, after minus
before.

## Branch and reference (tasks 1.1 and 1.2)

`change/42-infrastructure` was created from `lean-bake` after 41-terrain-features was merged
into it (4aeee18); `git status` listed nothing but the OpenSpec changes 40, 42 and 43, not yet
committed. The sets, joined files and terrain files of Bangkok, Tokyo, Osaka, Kamikōchi and
Boston and the grid strips were moved to `data/baked-before/42-infrastructure/`;
`tools/compare_bakes.py` gave "equal" for each copy before the originals were removed.

## Shipped settings change nothing (task 6.1)

Baked again with the shipped settings (`[infrastructure]` has no types): point sets, joined
files and terrain files of the five areas, and the grid strips. `tools/compare_bakes.py`
against `data/baked-before/42-infrastructure/` gave "equal" for every file: the point sets,
the joined files and the grid strips. A bake without types writes no trace of the layer.

## Cost (task 6.2)

Each type alone and all eighteen types, every layer on, were baked into `data/baked-42-cases/`
(one folder per case) in point mode, joined, and for the grid strips 135 and 139 (Tokyo L,
Osaka triangle and Kobe areas of the grid test; Kobe is not a test area). The full tables
(per type, per area, with features, exact bytes and percent) are produced by
`data/table_42.py` from `data/42-measure/*.json`; the totals that matter:

All types, joined file (percent of the city file, and of the city and terrain files together):

| Area | Features | City file before → after | Added | Of the city file | Of city + terrain |
|---|---:|---|---:|---:|---:|
| Tokyo | 42 432 | 6 119 229 → 6 532 039 | +412 810 B | +6.75 % | +5.06 % |
| Osaka | 35 335 | 6 646 958 → 7 012 698 | +365 740 B | +5.50 % | +4.56 % |
| Bangkok | 9 450 | 4 751 444 → 4 955 915 | +204 471 B | +4.30 % | +3.41 % |
| Boston | 33 558 | 3 727 918 → 4 087 569 | +359 651 B | +9.65 % | +6.56 % |
| Kamikōchi | 108 | 446 424 → 496 330 | +49 906 B | +11.18 % | +1.14 % |

All types, point sets (100 city tiles each):

| Area | City tiles before | Added | Of the city tiles | Of city + terrain tiles |
|---|---:|---:|---:|---:|
| Tokyo | 8 722 004 | +655 496 B | +7.52 % | +5.79 % |
| Osaka | 9 254 386 | +607 293 B | +6.56 % | +5.49 % |
| Bangkok | 7 149 372 | +430 964 B | +6.03 % | +4.92 % |
| Boston | 6 065 637 | +594 166 B | +9.80 % | +7.22 % |
| Kamikōchi | 1 606 323 | +101 624 B | +6.33 % | +1.70 % |
| The five | 32 797 722 | +2 389 543 B | +7.29 % | |

Grid strips, tiles (the strips' terrain bytes were not counted, so the percent is of the city
tiles only): strip 135, 3 610 features, 678 398 → +61 278 B (+9.03 %); strip 139, 6 177
features, 746 958 → +87 448 B (+11.71 %).

Same figures in megabytes (1 MB = 1 000 000 B), all types, before → after:

| Area | Joined city file | Joined city + terrain | Point set city tiles | Point set city + terrain |
|---|---|---|---|---|
| Tokyo | 6.12 → 6.53 | 8.16 → 8.57 | 8.72 → 9.38 | 11.31 → 11.97 |
| Osaka | 6.65 → 7.01 | 8.01 → 8.38 | 9.25 → 9.86 | 11.06 → 11.67 |
| Bangkok | 4.75 → 4.96 | 5.99 → 6.20 | 7.15 → 7.58 | 8.76 → 9.19 |
| Boston | 3.73 → 4.09 | 5.48 → 5.84 | 6.07 → 6.66 | 8.23 → 8.83 |
| Kamikōchi | 0.45 → 0.50 | 4.38 → 4.43 | 1.61 → 1.71 | 5.97 → 6.07 |
| The five | 21.69 → 23.08 | 32.02 → 33.41 | 32.80 → 35.19 | 45.33 → 47.72 |

Grid strips, city tiles: strip 135 0.68 → 0.74 MB, strip 139 0.75 → 0.83 MB.

Where the bytes go: the layer's own row groups are about two thirds of the added bytes (Tokyo
joined 347 459 of 412 810 B); the rest is the Parquet footer, about 64 KB per joined file for
the 30 to 40 more row groups. A layer with no feature (types chosen, nothing found) adds about
60 B. Per type, in the joined file of Tokyo: barrier +3.38 %, transit +2.90 %, pedestrian
+2.89 %, transportation +2.50 %, power +1.94 %, water +1.84 %, bridge +1.81 %, emergency
+1.55 %, pier +0.61 %; aerialway, quay and manhole add nothing where the area has none. The
same tables for the other areas, the point sets and the strips are in `data/42-tables.md`.

Largest infrastructure overhang, point sets, all types (m), with the buildings' largest
overhang unchanged beside it:

| Area | Infrastructure | What it is | Buildings |
|---|---:|---|---:|
| Tokyo | 4 802.5 | a power line | 165.5 |
| Osaka | 2 217.2 | a power line | 278.0 |
| Bangkok | 1 158.9 | a bridge | 164.9 |
| Boston | 2 809.4 | a power line | 306.8 |
| Kamikōchi | 561.6 | an aerialway | 7.8 |

Whole features go to the tile owning the centre of their box, so a power line of 4.8 km
sticks out of its tile by that much; the report and the tile index state it as
`infrastructure_overhang_m`, apart from the buildings' figure.

Facts found on the data: the bridge LineStrings (Tokyo 9 697) are copies of road and rail
segments and are counted, not stored; Kamikōchi's 108 features are 71 pedestrian, 14 water, 2 aerialways and a few of
other types.

## Both readers agree (task 6.3)

`data/check_42_cases.py` (the conformance check's comparison on every file of every case): 19
cases, 524 city files each (the joined file, the tiles of the point set up to 100, and the
tiles of the grid strips), 9 956 files, both readers' dumps identical, 0 differ. The dumps of
the full-<type> cases were not run, only the all-types and per-type cases above.

## Views (task 6.4)

The viewer draws bridge, pier and quay areas and platforms flat, power and aerialway lines as
raised ribbons and towers as columns (`viewer/infrastructure.js`); every other class is read
and counted in `window.viewerState.infrastructure`. All 29 PNGs were opened and judged
against the `visual-acceptance` general checks. Shots: `data/screens/42-infrastructure/`, from the all-types bake
(`data/baked-42-cases/all/`); cameras are [lon, lat, distance m, bearing, pitch].

| View | Camera | What it shows | Verdict |
|---|---|---|---|
| tokyo-power-lines | 139.7800 35.7180 900 20 55 | line ribbons and columns across the north of the area | pass |
| tokyo-power-line-close | 139.7800 35.7180 350 30 60 | one line on its columns above the roofs | pass |
| tokyo-bridge-outlines | 139.7720 35.7000 800 30 55 | bridge outlines along the elevated roads | pass |
| tokyo-piers | 139.7600 35.6520 700 30 55 | pier areas in the bay | pass, small |
| tokyo-pier-close | 139.7794 35.6448 350 30 55 | one pier area | pass |
| tokyo-platforms | 139.7000 35.6910 600 30 55 | platforms at the station | known issue: not told from the buildings around them |
| tokyo-platform-close | 139.7682 35.6810 300 30 60 | a platform beside the tracks | known issue: the flat polygon is hidden among tracks and buildings; nothing broken |
| tokyo-infrastructure-only | 139.753 35.685 3500 315 45, `?layers=infrastructure` | the layer alone, whole area | pass |
| osaka-power-towers | 135.4680 34.7250 900 30 55 | towers and lines | pass |
| osaka-towers-close | 135.4680 34.7250 350 30 60 | towers as columns | pass |
| osaka-piers | 135.4800 34.6680 800 30 55 | piers and quays | pass |
| osaka-platform-close | 135.4956 34.7024 300 30 60 | camera inside a building, not judged | not taken, replaced by the next row |
| osaka-platform-wide | 135.4956 34.7024 700 30 50 | a platform among buildings | known issue: not told apart; nothing broken |
| osaka-infrastructure-only | 135.505 34.686 3500 315 45, `?layers=infrastructure` | the layer alone | pass |
| bangkok-piers | 100.5120 13.7280 700 30 55 | piers along the river | pass |
| bangkok-pier-close | 100.4886 13.7527 350 30 55 | the river bank with its piers, pale areas on the water edge | known issue: faint, the pier areas are the same pale grey as the bank; nothing broken |
| bangkok-bridge-outlines | 100.5160 13.7520 800 30 55 | bridge outlines | pass |
| bangkok-bridge-outline | 100.5198 13.7403 600 30 55 | an elevated road and its bridge outline | pass |
| bangkok-infrastructure-only | 100.52 13.745 3500 315 45, `?layers=infrastructure` | the layer alone | pass |
| boston-power-lines | -71.0680 42.3930 900 20 55 | lines on columns | pass |
| boston-towers-close | -71.0240 42.3960 400 30 60 | towers | pass |
| boston-piers | -71.0520 42.3720 800 30 55 | piers | pass |
| boston-large-pier | -71.0405 42.3515 500 30 55 | large pier areas, a power line crossing the view | pass |
| boston-bridge-outlines | -71.0720 42.3900 800 30 55 | bridge outlines | pass |
| boston-bridge-outline | -71.0631 42.3688 500 30 55 | one bridge | pass |
| boston-infrastructure-only | -71.07 42.355 3500 315 45, `?layers=infrastructure` | the layer alone | pass |
| kamikochi-aerialway | 137.5920 36.2760 1200 30 55 | the cable car line | pass |
| kamikochi-cable-car | 137.5913 36.2752 500 30 55 | the line close | pass |
| kamikochi-infrastructure-only | 137.64 36.26 6000 315 45, `?layers=infrastructure` | the layer alone | pass, only the line: its pylons lie outside the baked tiles |

General checks on all of them: something drawn, no text over the map besides the counters,
no flicker, no seams, buildings standing right, ribbons continuous, no errors; the checks for
holes, box edges, heights and landmarks do not apply to a layer of lines and thin areas
(n/a). The towers and the lines stand where the data puts them, on the ground of the viewer's
flat map.

A file without the layer: ten existing views, two per area (`overview` and the area's named
view), shot with the viewer of this change and with the viewer from before it on the same
files without the layer, give byte-identical PNGs (`data/screens/42-same-new/` and
`42-same-old/`): the layer's code changes no picture where it is absent.

Views not taken: piers given as lines (Boston has the most) and platform lines, power
polygons and every class not listed above are read, counted and not drawn, as the viewer spec
says; a quay view of Bangkok, Boston and Kamikōchi (the areas have few or none); the pylons of
Kamikōchi (outside the baked tiles); any view with terrain on, so infrastructure draped on
terrain was not looked at; no view was added to `viewer/views.json`, the shots above are
local only.

## Checks (task 7.1)

| Check | Result |
|---|---|
| `ruff format --check` | exit 0 |
| `ruff check` | exit 0 |
| `pyright` | exit 0, 0 errors |
| `pytest` | exit 0, 2 188 passed, 18 skipped (the skips need tile sets the test names, e.g. `test_water.py:291`), 1 139 s |
| `node --test "viewer/**/*.test.mjs"` | exit 0, 420 passed, 0 failed |

## Not tested (task 7.3)

- Linux, and any machine other than this one: the same bytes on every system is checked here
  only.
- The drawing of the classes the viewer does not draw (piers and platforms as lines, power
  polygons, street furniture, and the rest), and every view not taken above; platform areas
  were not told apart from their surroundings.
- A class or type that a later release adds: such a class gets the type's "other" code, as the
  tests check, but no real file with one was seen.
- An area outside the five test areas and Kobe; the grid strips were baked for the grid-test
  areas only, not for each of the five.
- The dumps of the full-<type> bakes (the per-type size cases beyond the type-alone ones).
- Infrastructure drawn over terrain.
