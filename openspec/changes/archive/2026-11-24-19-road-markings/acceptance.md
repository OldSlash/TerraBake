# Acceptance: 19 road markings

Measured on 2026-11-24 on the owner's Windows 11 machine, branch
`change/19-road-markings`, release `2026-11-18.0`, Edge in the screenshot runs.

Change 18 (`18-terrain-file`) was applied just before and is not committed, so this
branch stands on the commit of change 17 (`699b24b`) with change 18's work in the working
tree (task 1.1).

## Format (tasks 2.1, 2.2)

Layer code 9 is `road_points` with the kinds crossing (1), stop (2) and give_way (3) and
the column `marking` (uint8, codes 0 to 9). The golden file `full.city.parquet` used code
9 for its layer of an unknown code; that layer now has code 10, and its hand-written dump
changed in the lines that name the code (`layers.layer10`, `row_groups.4.layer`, the
row group's CRC-32 and length, `layer layer10 10 1`). The new golden file
`road_points.city.parquet` holds points of every kind with the markings unknown, none,
marked, zebra, ladder, other and an unknown code 42; its dump is written by hand. Both
readers print both hand-written dumps (`pytest tests/test_citymap.py`, `node --test
viewer/reader.test.mjs`).

## Bake of the five areas (task 5.2)

`citybake bake --all` with every layer; the conformance check passes on every file (in
the `pytest` run below). Road points read, written and dropped:

| Area | Read: crossing / stop / give_way | Written | Dropped outside the box | Layer bytes | File bytes, change 18 → 19 | Bake seconds |
|---|---|---|---|---|---|---|
| Bangkok | 6 576 / 20 / 0 | 6 596 | 0 | 64 228 | 4 181 656 → 4 304 438 (+122 782) | 17.6 |
| Boston | 17 427 / 1 091 / 108 | 18 626 | 0 | 115 172 | 3 088 744 → 3 258 510 (+169 766) | 18.5 |
| Kamikōchi | 0 / 0 / 0 | 0 | 0 | none | 291 626 → 300 290 (+8 664) | 0.5 |
| Osaka | 11 636 / 2 037 / 0 | 13 670 | 3 | 95 814 | 6 090 073 → 6 251 688 (+161 615) | 26.9 |
| Tokyo | 16 022 / 3 509 / 0 | 19 528 | 3 | 122 220 | 5 465 631 → 5 651 036 (+185 405) | 29.5 |

Kamikōchi has no road point; its file grows by the empty `marking` column that every row
group now carries.

Crossings written by marking code:

| Area | 0 unknown | 1 none | 2 marked | 3 zebra | 4 ladder | 5 lines | 6 dashes | 7 dots | 8 surface | 9 other | Values taken as other |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Bangkok | 4 126 | 978 | 1 424 | 43 | 4 | 0 | 1 | 0 | 0 | 0 | none |
| Boston | 1 576 | 3 642 | 4 562 | 2 737 | 3 914 | 753 | 47 | 26 | 148 | 22 | `pictograms` 19, `lader` 3 |
| Osaka | 781 | 2 438 | 6 340 | 2 039 | 6 | 26 | 0 | 1 | 2 | 0 | none |
| Tokyo | 4 431 | 740 | 8 735 | 2 089 | 2 | 17 | 0 | 0 | 1 | 4 | `half_ladder` 4 |

## Views without markings (task 5.3)

`node viewer/tools/shoot.mjs --all --run 19/plain --compare data/screens/accepted/15`
(the newest accepted set of views without terrain or markings): 40 views; the 36 views
that existed before are 0 pixels different above the credit strip ("Plain views
unchanged", and "No markings asked for" on Tokyo's views). The four new `markings` views
have no accepted image, which the tool reports as a failure; they are accepted below.

## Views with markings (tasks 4.4, 5.4)

`node viewer/tools/shoot.mjs --all --markings --run 19/markings`: 40 views, every
automatic check passed (state ready, not blank, credit strip, repeat shot identical, no
console error). Every picture was looked at, the four close views at full size.

Columns: time to the ready mark in ms, draw calls and triangles, each without / with
markings (without from the run `19/plain`). With markings every view of the four cities
draws two calls more ("Draw calls": Tokyo overview 43 / 45); in three Kamikōchi views one
of the two meshes has nothing in sight, so one call more.

| View | Ready ms | Draw calls | Triangles | General items | Marking items | Verdict |
|---|---|---|---|---|---|---|
| bangkok-canals | 1594 / 1661 | 18 / 20 | 976 181 / 1 317 185 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-elevated-rail | 1641 / 1734 | 33 / 35 | 2 279 387 / 2 620 391 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-expressway | 1615 / 1729 | 28 / 30 | 1 839 695 / 2 180 699 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-markings | 1597 / 1714 | 22 / 24 | 1 289 821 / 1 630 825 | pass | dashed lines on Sukhumvit Road where it shows beside the BTS viaduct; the viaduct and a tower hide most of the road and its crossings | known issue K2 |
| bangkok-old-town | 1577 / 1724 | 25 / 27 | 1 470 904 / 1 811 908 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-overview | 1685 / 1845 | 43 / 45 | 2 845 958 / 3 186 962 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-rama8-bridge | 1540 / 1687 | 25 / 27 | 1 547 008 / 1 888 012 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| bangkok-river-bridges | 1564 / 1724 | 28 / 30 | 1 940 192 / 2 281 196 | pass | lines too fine to read at this distance; nothing on rail, water or the viaduct sides | pass |
| boston-back-bay | 1856 / 2263 | 23 / 25 | 1 407 106 / 2 674 242 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail or water | pass |
| boston-boston-common | 1869 / 2284 | 26 / 28 | 1 448 810 / 2 715 946 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail or water | pass |
| boston-charles-river | 1878 / 2304 | 22 / 24 | 1 313 431 / 2 580 567 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail or water | pass |
| boston-financial-district | 1884 / 2394 | 28 / 30 | 1 610 213 / 2 877 349 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail or water | pass |
| boston-markings | 1888 / 2282 | 22 / 24 | 1 345 189 / 2 612 325 | pass | Commonwealth Avenue and the cross street: ladders and zebras across each carriageway, dashed lane lines that follow the road; lines readable; lane counts not checked against the street | pass |
| boston-overview | 1861 / 2300 | 38 / 40 | 1 928 833 / 3 195 969 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail or water | pass |
| kamikochi-forest-trails | 411 / 403 | 12 / 13 | 7 441 719 / 7 444 225 | pass | no road points; the few road lines too fine to read; nothing on trails or water | pass |
| kamikochi-kappa-bridge | 413 / 405 | 12 / 13 | 7 442 064 / 7 444 570 | pass | no road points; the few road lines too fine to read; nothing on trails or water | pass |
| kamikochi-overview | 415 / 418 | 27 / 29 | 7 442 909 / 7 445 855 | pass | no road points; the few road lines too fine to read; nothing on trails or water | pass |
| kamikochi-streams | 398 / 400 | 10 / 11 | 7 441 547 / 7 444 053 | pass | no road points; the few road lines too fine to read; nothing on trails or water | pass |
| kamikochi-taisho-pond | 401 / 412 | 13 / 15 | 7 441 906 / 7 444 852 | pass | no road points; the few road lines too fine to read; nothing on trails or water | pass |
| osaka-castle-moats | 1911 / 2164 | 26 / 28 | 2 219 581 / 2 873 245 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-castle-walls | 1880 / 2158 | 28 / 30 | 2 220 427 / 2 874 091 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-dotonbori | 1942 / 2218 | 29 / 31 | 2 706 195 / 3 359 859 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-markings | 1873 / 2175 | 22 / 24 | 1 718 802 / 2 372 466 | pass | zebras across the avenue and the side streets, dashed lane lines follow the avenue; nothing on the river or the footbridges; lines readable | pass |
| osaka-minatomachi | 1928 / 2221 | 32 / 34 | 2 531 031 / 3 184 695 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-nakanoshima | 1881 / 2207 | 28 / 30 | 2 126 381 / 2 780 045 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-nakanoshima-line | 1885 / 2215 | 26 / 28 | 2 131 457 / 2 785 121 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-overview | 1972 / 2213 | 47 / 49 | 4 191 199 / 4 844 863 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-west-waterfront | 1928 / 2180 | 17 / 19 | 1 184 903 / 1 838 567 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| osaka-yodogawa-portal | 1905 / 2176 | 22 / 24 | 1 350 621 / 2 004 285 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-aoyama | 1839 / 2061 | 27 / 29 | 2 613 173 / 3 117 103 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-chidorigafuchi-portal | 1815 / 1997 | 23 / 25 | 1 691 432 / 2 195 362 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in the trench | pass |
| tokyo-dense-houses | 1808 / 1988 | 22 / 24 | 1 735 484 / 2 239 414 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-hama-rikyu-expressway | 1813 / 2035 | 20 / 22 | 1 394 177 / 1 898 107 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-markings | 1813 / 1994 | 23 / 25 | 1 828 136 / 2 332 066 | pass | Harumi-dōri at Sukiyabashi: dashed lane lines on both carriageways, zebras across every arm; the crosswalks of the cross street are drawn across it inside the junction, over the lane lines of Harumi-dōri; centre and lane lines readable | pass |
| tokyo-marunouchi-towers | 1784 / 1996 | 29 / 31 | 2 486 722 / 2 990 652 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-overview | 1873 / 2006 | 43 / 45 | 3 727 103 / 4 231 033 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-palace-moats | 1823 / 1995 | 31 / 33 | 2 942 982 / 3 446 912 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-palace-walls | 1813 / 2069 | 26 / 28 | 2 209 305 / 2 713 235 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-shuto-expressway | 1803 / 2072 | 29 / 31 | 2 884 054 / 3 387 984 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |
| tokyo-tokyo-station | 1796 / 1986 | 29 / 31 | 2 584 305 / 3 088 235 | pass | crosswalks show as pale bars at junctions, lines too fine to read; nothing on rail, water or in tunnels | pass |

Markings add 0.07 to 0.16 s to the time to ready in Bangkok, 0.18 to 0.27 s in Tokyo, 0.24
to 0.33 s in Osaka and 0.39 to 0.51 s in Boston, and 0.34 to 1.27 million triangles in the
cities (Boston the most: its width spans give wide roads many lanes). No crosswalk was
seen along a road.

Known issue K2: the Bangkok close view looks along Sukhumvit Road, which runs under the
BTS viaduct; the viaduct and a tower hide most of the road and its crossings. Headings
of 30°, 120° and 210° from the same target were tried in the browser and are no better.
A view on another street would need the landmark in the visual-acceptance spec changed;
it is left to the owner.

## Close views with terrain (task 5.4)

`--all --view markings --terrain --markings --run 19/markings-terrain` and the same
without `--markings` (`--run 19/terrain-close`), timeout 180 s. A first run lost one
request to the local server (`ERR_CONNECTION_REFUSED`) on Bangkok; the rerun passed all
four.

| View | Ready ms | Draw calls | Triangles | Marking items | Verdict |
|---|---|---|---|---|---|
| bangkok-markings | 4306 / 4848 | 22 / 24 | 5 816 093 / 6 612 705 | as without terrain | known issue K2 |
| boston-markings | 4731 / 6750 | 22 / 24 | 6 437 672 / 9 189 446 | lines and crosswalks lie on the ground, none hidden under it | pass |
| osaka-markings | 4165 / 5296 | 22 / 24 | 5 504 494 / 6 982 395 | lines and crosswalks lie on the ground, none hidden under it | pass |
| tokyo-markings | 4412 / 5288 | 23 / 25 | 5 953 099 / 7 132 173 | lines and crosswalks lie on the ground, none hidden under it | pass |

Cut to the ground mesh, the markings take 0.8 to 2.8 million triangles, more than twice
as many as on flat ground. "Street on a slope" is also checked by `node --test` on a
synthetic slope.

## Accepted images (task 5.5)

The starting values were kept: no picture asked for a change. Copied to
`data/screens/accepted/19/`: the 40 images with markings and their `shots.json`; the 40
views without markings in `plain/` (the four new views among them, for later comparisons
of plain views); the four close views with terrain in `terrain/`.

## Checks (task 6.1)

Run on 2026-11-24 on the branch's working tree:

- `ruff format --check`: 257 files already formatted (exit 0).
- `ruff check`: all checks passed (exit 0).
- `pyright`: 0 errors, 0 warnings (exit 0).
- `pytest`: 651 passed (exit 0), the conformance check on every golden and baked city and
  terrain file included.
- `node --test "viewer/**/*.test.mjs"`: 138 tests, 138 passed (exit 0).

`openspec validate 19-road-markings --strict`: valid.

## Not tested (task 6.2)

- Linux: everything ran on Windows 11 only.
- Marking values that do not occur in the five areas, beyond the synthetic rows of the
  tests; give-way points outside Boston (Boston has 108, the other areas none).
- Kamikōchi: no road point and no close view; judged by the general checks only.
- Lane counts against the real roads: lanes come from the drawn width and were not
  compared with the streets in any area.
- Flicker while the camera moves: the screenshot runs compare two still shots of each
  view; the views were not flown through by hand.
- The markings switch clicked by hand in a browser (the `?markings=1` addresses were
  opened; the checkbox was not clicked).
- Frame rates: the runs record time to the ready mark, not frames per second.
- Stop lines across only the approaching lanes, skewed crossings and markings at
  signalled junctions: not in this change.
- Known issue K2 (the Bangkok close view) is recorded, not solved.
