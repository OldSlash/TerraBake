# Acceptance: 23 trees from data

Measured on 2026-11-25 on the owner's Windows 11 machine, branch
`change/23-trees-from-data` (from `tile-map` at `935f1da`), release `2026-11-18.0`, the
terrain files of change 18, Edge in the screenshot runs.

## Branch (task 1.1)

`change/23-trees-from-data` was created from the tip of `tile-map` (`935f1da`);
`git status` listed nothing changed besides the OpenSpec changes not yet committed.

## Bake (tasks 2.1 to 2.5)

pytest, new or changed: "Old settings file" for `single_trees`, `tree_spacing_m` and an
invented key `tree_colour`, both on the settings and on a synthetic bake (exit code 1,
the key named as `green.<key>`, nothing written); "Settings in the header" and "Header
without tree spacing" on a synthetic bake (`settings.green` holds `forest_source` and
`land_cover_level` only; no dump line starts with `header tree_spacing`); "Mapped trees
baked", "Layer left out" and "Area without mapped trees" on synthetic rows; a tree point
outside the box dropped as "outside the map box"; "Trees accounted for" on a synthetic
bake of two tree points (read 2 = `mapped_points`, written 2, nothing dropped). The green
layer's counts are the same with and without tree points, and every layer's counts add
up. The fetch cuts a point outside the area's box away, so the synthetic bake cannot hold
one; the layer's unit test covers that drop.

## Format (tasks 3.1 to 3.3)

The golden files `green` and `land_use` were written again without `tree_spacing`, and
their dumps lost the line `header tree_spacing ...`; `git status` showed only those four
files changed under `testdata/`. "Trees read back" (two features, one part of one vertex
each, kind 0), "Tree in the dump" and "Layer absent" pass with pytest; the viewer's reader
tests pass with `node --test`.

## Viewer (tasks 4.1 to 4.4)

The candidates of cells (0, 0), (3, 5), (−1, 0), (−1, −1), (−7, 12) and (100, −100) at
S = 200 and S = 37 were printed from the Python copy of the rule and pinned in
`viewer/green.test.mjs` ("Pinned candidates"); "Cell west of the origin" is checked for
j from −50 to 50 at S = 200, 37 and 400. The Python copy and its test are deleted; pytest
collects and passes. `params.test.mjs` checks the default (200 units at 0.1 m), `40`
(400), the refusal of `0`, `-5`, `abc`, an empty value and `0.25`, and "File that still
holds a tree spacing" (a header with `tree_spacing` 100 gives 200).

In the browser (the in-app browser, its pane hidden, so the counts are read before the
page marks itself ready): the file of Kamikōchi moved to
`data/baked-before/23-trees-from-data/` draws 218 205 template trees at `forest-trails`,
the same number as the new file; `?treestep=0.25` fails the page with "treestep 0.25 m is
not a whole number of the file's unit 0.1 m" and the state `failed`.

## New bake (tasks 5.1, 5.2)

The city files of the five test areas and Kobe, with their reports, notices and id files
(23 files), were moved to `data/baked-before/23-trees-from-data/`; the terrain files
stayed. `citybake bake --all` took 1 min 39 s; Kobe 8.2 s. Tree layer from the reports;
stored bytes of the layer from `citybake stats`; file sizes in bytes, the file moved away
→ the new one:

| Area | Read | Written | Dropped | Layer stored | File size | Difference | Proposal |
|---|---|---|---|---|---|---|---|
| Bangkok | 13 033 | 13 032 | 1 outside the map box | 67 660 | 4 304 438 → 4 404 675 | +100 237 (2.33 %) | +100 305 |
| Tokyo | 6 998 | 6 996 | 2 outside the map box | 59 582 | 5 651 036 → 5 751 951 | +100 915 (1.79 %) | +100 983 |
| Osaka | 6 496 | 6 496 | 0 | 55 292 | 6 251 688 → 6 346 711 | +95 023 (1.52 %) | +95 091 |
| Kamikōchi | 0 | 0 | 0 | 0 | 300 290 → 300 234 | −56 | +12 |
| Boston | 12 808 | 12 807 | 1 outside the map box | 70 329 | 3 258 510 → 3 361 436 | +102 926 (3.16 %) | +102 994 |
| Kobe (local area) | 1 239 | 1 239 | 0 | 19 008 | 2 045 887 → 2 083 810 | +37 923 (1.85 %) | +37 991 |

Every difference is 68 bytes below the proposal's measurement (the header lost
`tree_spacing` and the two green settings), at most 0.03 % of the file. On every report
the tree layer's written plus dropped equal its read, and its read equals `mapped_points`
("Trees accounted for"). The conformance check passes on every file in `data/baked/`
(including the local areas `bay-coast` and `danang`, baked before this change and not
baked again).

## Pictures (tasks 5.3, 5.4)

`node viewer/tools/shoot.mjs --all --run 23/plain --compare data/screens/accepted/21/plain`
and `--all --terrain --run 23/terrain --compare data/screens/accepted/21`: 41 views each,
every one ready, not blank, the credit strip present, the repeat shot identical, no
console error, and 0 pixels different from the accepted image above the credit strip
("Default grid"). Every picture was looked at on contact sheets; the forests, the trees in
the parks of Tokyo and Osaka and the clearances along roads and streams are as before.
Columns: time to ready in ms / pixels different above the strip, without and with terrain.

| View | Plain | Terrain | Judged |
|---|---|---|---|
| bangkok-overview | 1771 / 0 | 4064 / 0 | as accepted |
| bangkok-river-bridges | 1665 / 0 | 3841 / 0 | as accepted |
| bangkok-rama8-bridge | 1578 / 0 | 3772 / 0 | as accepted |
| bangkok-elevated-rail | 1660 / 0 | 3912 / 0 | as accepted |
| bangkok-markings | 1640 / 0 | 3904 / 0 | as accepted |
| bangkok-expressway | 1656 / 0 | 3865 / 0 | as accepted |
| bangkok-canals | 1582 / 0 | 3847 / 0 | as accepted |
| bangkok-old-town | 1647 / 0 | 3854 / 0 | as accepted |
| tokyo-overview | 2003 / 0 | 4110 / 0 | as accepted |
| tokyo-palace-moats | 1921 / 0 | 4030 / 0 | as accepted |
| tokyo-tokyo-station | 1881 / 0 | 4182 / 0 | as accepted |
| tokyo-shuto-expressway | 1869 / 0 | 4021 / 0 | as accepted |
| tokyo-marunouchi-towers | 1879 / 0 | 3957 / 0 | as accepted |
| tokyo-chidorigafuchi-portal | 1895 / 0 | 4062 / 0 | as accepted |
| tokyo-hama-rikyu-expressway | 1853 / 0 | 4082 / 0 | as accepted |
| tokyo-palace-walls | 1887 / 0 | 4072 / 0 | as accepted |
| tokyo-aoyama | 1829 / 0 | 4097 / 0 | as accepted |
| tokyo-dense-houses | 1906 / 0 | 4056 / 0 | as accepted |
| tokyo-markings | 1867 / 0 | 4028 / 0 | as accepted |
| osaka-overview | 2108 / 0 | 3737 / 0 | as accepted |
| osaka-nakanoshima | 2014 / 0 | 3695 / 0 | as accepted |
| osaka-castle-moats | 2014 / 0 | 3695 / 0 | as accepted |
| osaka-dotonbori | 2005 / 0 | 3720 / 0 | as accepted |
| osaka-castle-walls | 1971 / 0 | 3647 / 0 | as accepted |
| osaka-minatomachi | 1984 / 0 | 3726 / 0 | as accepted |
| osaka-yodogawa-portal | 2002 / 0 | 3704 / 0 | as accepted |
| osaka-nakanoshima-line | 1996 / 0 | 3746 / 0 | as accepted |
| osaka-west-waterfront | 1997 / 0 | 3699 / 0 | as accepted |
| osaka-markings | 1963 / 0 | 3913 / 0 | as accepted |
| kamikochi-overview | 429 / 0 | 1912 / 0 | as accepted |
| kamikochi-kappa-bridge | 406 / 0 | 1895 / 0 | as accepted |
| kamikochi-taisho-pond | 411 / 0 | 1901 / 0 | as accepted |
| kamikochi-forest-trails | 434 / 0 | 1896 / 0 | as accepted |
| kamikochi-streams | 418 / 0 | 1894 / 0 | as accepted |
| kamikochi-slope-road | 408 / 0 | 1930 / 0 | as accepted |
| boston-overview | 2005 / 0 | 4454 / 0 | as accepted |
| boston-financial-district | 1953 / 0 | 4475 / 0 | as accepted |
| boston-boston-common | 2010 / 0 | 4404 / 0 | as accepted |
| boston-charles-river | 1969 / 0 | 4330 / 0 | as accepted |
| boston-back-bay | 1962 / 0 | 4386 / 0 | as accepted |
| boston-markings | 1967 / 0 | 4448 / 0 | as accepted |

`kamikochi-forest-trails` in the browser (5.4), `window.viewerState.trees`: 218 205 with
the default of 20 m, 872 983 with `&treestep=10` (4.00 times), 54 544 with
`&treestep=40` (0.25 times) ("Coarser grid"). At 10 m the forest reads as a dense even
carpet of small cones; at 40 m single cones stand apart with the forest colour between
them; the clearances along the streams and trails hold at both steps.

## Checks (task 6.1)

- `ruff format --check`: 329 files already formatted, exit 0.
- `ruff check`: all checks passed, exit 0.
- `pyright`: 0 errors, 0 warnings, exit 0.
- `pytest`: 664 passed, exit 0.
- `node --test "viewer/**/*.test.mjs"`: 170 tests, 170 passed, exit 0.

## Not tested (task 6.2)

- Linux: neither the bake nor the byte identity of the files.
- Readers other than the two in this repository.
- Drawing the mapped trees: the viewer reads the `trees` layer but does not draw it.
- Tree points on the box's edge in real data: not looked for.
- Frame rates with steps finer than 10 m, and frame rates at all (the pane was hidden).
- Local areas other than Kobe: `bay-coast` and `danang` were not baked again and keep
  `tree_spacing` in their headers.
- The pictures at 10 m and 40 m are judged from the in-app browser only; no screenshot tool
  run takes `treestep`.
