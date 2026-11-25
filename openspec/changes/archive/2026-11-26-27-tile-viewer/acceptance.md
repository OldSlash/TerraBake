# Acceptance: 27 tile viewer

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), branch `change/27-tile-viewer` from `tile-map` at `c0d7d66` (the merge of
change 26), Overture release `2026-11-18.0`, the sets and joined files change 26 baked.
Pictures and browser checks in headless Microsoft Edge at 1600 × 1000, served by
`python -m http.server 8000` from the repository root.

## Branch (tasks 1.1, 1.2)

The branch was made from the tip of `tile-map` after change 26's merge; `git status` listed
only the OpenSpec changes not yet committed. The deltas were reconciled with the specs as
changes 23 to 26 left them (the MODIFIED requirements copied again from the current text,
change 26's `index.json` fields, set and strip paths, `tile_grid` and the join rule as
applied); `openspec validate 27-tile-viewer --strict --no-interactive` passes.

## Opening a set, merged layers, windows, credit, borders (tasks 2 to 4)

`viewer/tiles.js` holds the pure functions; every scenario the tasks name is a test of that
name in `viewer/tiles.test.mjs`, `viewer/params.test.mjs`, `viewer/segments.test.mjs`,
`viewer/walls.test.mjs`, `viewer/markings.test.mjs`, `viewer/green.test.mjs`,
`viewer/mesh.test.mjs` and `viewer/drape.test.mjs`, besides the further cases the tasks ask
for (a synthetic index of 100 × 100 tiles never gives more than 121 tiles; a line that
leaves the loaded tiles and comes back gives two rows of one key; a closed wall ring cut in
two is closed again; heights at a code-1 joint are kept from the first piece; pieces of
equal distance are taken in the order that continues the row). `tests/test_viewer_sets.py`
(marked `realdata`) compares, for every baked set, the lines, buildings and points the
viewer draws from the set with those it draws from the joined file
(`node viewer/tools/dump.mjs --merged`): equal for the six sets.

Change 26 made a piece's distance its position along the unsimplified line; the dashes of
markings run along the drawn vertices from the line's first vertex, and a line beginning at
a cut starts at its stored distance (design, "Dashes along the line"). Merged on Tokyo's
set in Node: reading the 100 tiles 1 069 ms, merging 1 378 ms; the joined file 817 and
1 235 ms. Buildings, segments, water lines, trees, walls and road points merge equal to the
joined file's; polygons stay in pieces (water areas 515 pieces against 394 polygons), as the
design keeps them.

Browser checks (in the app's browser pane, then again headless on the final code, below):
"Tokyo's set opened" (100 tiles, ready, no console error), "Tile missing" (a tile renamed in
a copy of the set in a temporary folder: the page fails naming
`tiles/0_0.city.parquet: HTTP 404`), "Index without city tiles" (refused, naming
`citybake bake`), "Dropped index" (refused), "Draw calls of a set" (Tokyo's overview 49 draw
calls from the set and from the joined file; `palace-moats` 30 and 30), "Borders of Tokyo's
set" (one draw call more with `&tiles=1`), "File without a tile grid" (the golden file with
`&tiles=1` ready, no border, 4 draw calls).

## Folder list (task 5)

"Set beside its joined file", "Tokyo's set listed", "Strips listed" and "Back from a tile
set" are tests in `viewer/folders.test.mjs`; the folder list of change 22 keeps its tests.

## Views and screenshots (task 6)

`tools/find_views.py` writes the corner views and each area's `set`; `pytest tests/test_views.py`
passes (19 tests, "Corner views exist" and "Landmark across a border" among them). The corners
found, in metres from each anchor: Bangkok `seam-river` (−2 000, −1 000) on the Chao Phraya,
Tokyo `seam-expressway` (2 000, 0) on the Inner Circular Route, Osaka `seam-river` (−2 000, 0)
on the Dojima River, Kamikōchi `seam-switchback` (0, 0) on the Dakesawa Trail (the second name
the tool tries; the first gives no corner there), Boston `seam-river` (−1 000, 0) on the Charles River and `seam-harbour` (2 000, 0) on
Fort Point Channel. `viewer/tools/shoot.test.mjs` and `viewer/tools/png.test.mjs` hold "Views of
the sets" and the count that leaves out two rectangles.

Kobe (a local area, task 6.3): the corners of its 1 000 m tiles shared by four tiles nearest
the targets of change 21, by the same corner function, each projecting back within 0.1 mm of
its corner:

| Place | Tile corner (i, j) | Address | From change 21's target |
|---|---|---|---|
| Omote-Rokko | (2, 3) | `?cam=135.226840324,34.742040756,700,20,62` | 582 m |
| Kitano | (−1, −2) | `?cam=135.194085762,34.696970969,900,20,70` | 583 m |
| Shin-Kobe | (−1, −1) | `?cam=135.194084578,34.705985246,1200,300,72` | 284 m |

## Pictures (tasks 7.1 to 7.7)

Taken on 2026-11-26 in headless Microsoft Edge (ANGLE on Direct3D 11, the machine's GPU, no
software renderer), the repository served on port 8000, 47 named views each (41 of change 26
and the six corner views):

- joined files: `--all --run 27/joined --compare data/screens/accepted/26/plain`, `--markings
  --run 27/joined-markings --compare data/screens/accepted/26/markings`, `--colour
  height-source --run 27/joined-height-source` (no accepted height-source images exist; every
  picture looked at) and `--terrain --run 27/joined-terrain --compare data/screens/accepted/26`;
- sets: `--set --run 27/set --compare data/screens/27/joined`, `--set --markings --run
  27/set-markings --compare data/screens/27/joined-markings`, `--set --colour height-source
  --run 27/set-height-source --compare data/screens/27/joined-height-source`, and `--set
  --tiles --run 27/set-tiles`.

Every shot of the eight runs was ready, not blank, identical when shot again, without a page
or console error. Every picture was looked at on contact sheets of six, the corner views and
every view that differs at full size.

### Joined files against change 26 (task 7.1)

Every view of the 41 differs from change 26's image (66 to 1 113 pixels plain, 96 to 4 695
with markings, 4 to 7 209 with terrain), Kamikōchi's plain views not (0 or 1 pixel); the six
corner views have no image of change 26. The causes, traced:

- Triangles: each area draws fewer, by exactly the portals and wall end faces this change no
  longer draws at a cut end on the joined file's edge (its lines are cut at the set's border
  with cut codes): Bangkok 2 portals and 76 wall triangles (−80), Tokyo 6 and 4 (−16), Osaka
  1 and 16 (−18), Boston 10 and 12 (−32), Kamikōchi none (0), counted on the joined files in
  Node with and without the cut codes.
- Pixels scattered over the picture, single and short runs along edges: every layer is now
  drawn in one order of its features' content and buildings in 2 km squares from the system's
  origin, so where two coplanar features of one layer meet or overlap the other one is drawn
  last.
- With markings, more: dashes are laid along the line from its first vertex, not per stretch,
  so their phase moved (Kamikōchi's markings: +32 to +42 triangles).
- With terrain, Boston Common: patches differing by one colour step (5 237 of 5 325 pixels
  there by 1 of 255), where overlapping park polygons are drawn in another order and their
  slope shading, baked per vertex, rounds differently; the triangles are the same (1 292, same
  set, other order, checked in Node).

No difference shows a missing, moved or wrong feature. These images are accepted as change
27's: `data/screens/accepted/27/plain/`, `markings/`, `height-source/` and the terrain images
in `accepted/27/` itself, one per view (47 each).

### Sets against joined files (tasks 7.2, 7.3)

Draw calls equal in every view and run. Pixels outside the counters box: 0 in 43 views of 47
in all three kinds; 1 pixel in `bangkok-elevated-rail`, `bangkok-canals`, `osaka-overview` and
`kamikochi-overview` in each kind (the same pixel). Traced by shooting those views with one
layer group at a time: buildings, segments and walls give no difference; land use gives all
four (Bangkok 9 and 3 pixels alone, Osaka and Kamikōchi 1), water one in Osaka.

- Bangkok: the joined file's land use polygon of kind 14 east of the anchor is not the union of
  the set's pieces: the exact symmetric difference of the two is 18.8 m² in three slivers, at
  (3 300, 927), (3 634, 851) and (3 418, 898) m, 73 to 149 m from a tile border; 11.3 and 5.1
  m² lie only in the set's pieces, 2.3 m² only in the joined polygon. Tile (3, 0) holds that
  land as two polygons of kind 14 that the tile's merge left apart; the join merged them on the
  unit grid. The differing pixels lie along these slivers. This is change 26's join rule, not
  the viewer's.
- Osaka and Kamikōchi: the unions of the set's pieces and of the joined polygons are equal
  (symmetric difference under 0.00001 m² for every polygon layer and kind); their one pixel
  lies within one pixel of a tile border (19.6 m and 14.0 m from it at 17.5 and 19.5 km
  range). No border point lies on one side only there (no T-junction; counted per polygon
  layer over every shared border of the six sets: one in Bangkok's green areas at (−1 518,
  −1 000) and one in Osaka's land use at (2 000, −1 422), both kilometres from these pixels,
  none elsewhere). The cause is the triangulation of a piece against that of
  the whole polygon at one pixel; not traced further.

They are recorded as known issues for the owner's decision (design, "Risks"), not changed.

Per area, the set against its joined file (bytes of the 100 city tiles against the joined
file):

| Area | Tiles | Bytes of the tiles | Joined file | Ratio |
|---|---|---|---|---|
| bangkok | 100 | 7 124 422 | 4 747 524 | 1.50 |
| tokyo | 100 | 8 624 261 | 6 112 687 | 1.41 |
| osaka | 100 | 9 163 486 | 6 642 152 | 1.38 |
| kamikochi | 100 | 1 379 360 | 369 533 | 3.73 |
| boston | 100 | 5 966 684 | 3 721 240 | 1.60 |
| kobe | 100 | 4 115 028 | 2 337 533 | 1.76 |

Per view (time to the ready mark in ms; draw calls / triangles / geometry in MiB; pixels of the
set's picture differing from the joined file's in each kind, and of the joined file's from
change 26's; "new" for a view change 26 has not):

| view | joined: ms, calls / triangles / MiB | set: ms, tiles, calls / triangles / MiB | px set−joined plain, markings, height | px joined−26 plain, markings, terrain |
|---|---|---|---|---|
| bangkok-overview | 2279, 49 / 2.85 M / 75.9 | 2195, 100, 49 / 2.86 M / 76.0 | 0, 0, 0 | 837, 1106, 886 |
| bangkok-river-bridges | 2233, 27 / 1.63 M / 75.9 | 2163, 100, 27 / 1.63 M / 76.0 | 0, 0, 0 | 382, 489, 649 |
| bangkok-rama8-bridge | 2235, 26 / 1.54 M / 75.9 | 2247, 100, 26 / 1.54 M / 76.0 | 0, 0, 0 | 276, 460, 1506 |
| bangkok-elevated-rail | 2160, 34 / 2.03 M / 75.9 | 2110, 100, 34 / 2.03 M / 76.0 | 1, 1, 1 | 526, 775, 738 |
| bangkok-markings | 2200, 21 / 1.10 M / 75.9 | 2137, 100, 21 / 1.10 M / 76.0 | 0, 0, 0 | 66, 143, 161 |
| bangkok-expressway | 2193, 31 / 1.81 M / 75.9 | 2103, 100, 31 / 1.81 M / 76.0 | 0, 0, 0 | 642, 1309, 3917 |
| bangkok-canals | 2172, 21 / 1.09 M / 75.9 | 2080, 100, 21 / 1.09 M / 76.0 | 1, 1, 1 | 564, 987, 994 |
| bangkok-old-town | 2243, 26 / 1.51 M / 75.9 | 2116, 100, 26 / 1.51 M / 76.0 | 0, 0, 0 | 586, 876, 991 |
| bangkok-seam-river | 2174, 26 / 1.64 M / 75.9 | 2137, 100, 26 / 1.64 M / 76.0 | 0, 0, 0 | new, new, new |
| tokyo-overview | 2853, 49 / 3.74 M / 97.4 | 2635, 100, 49 / 3.74 M / 97.5 | 0, 0, 0 | 797, 972, 988 |
| tokyo-palace-moats | 2792, 29 / 2.64 M / 97.4 | 2630, 100, 29 / 2.64 M / 97.5 | 0, 0, 0 | 595, 1153, 2348 |
| tokyo-tokyo-station | 2787, 27 / 2.19 M / 97.4 | 2556, 100, 27 / 2.19 M / 97.5 | 0, 0, 0 | 954, 1175, 1625 |
| tokyo-shuto-expressway | 2819, 27 / 2.53 M / 97.4 | 2591, 100, 27 / 2.53 M / 97.5 | 0, 0, 0 | 226, 2351, 321 |
| tokyo-marunouchi-towers | 2856, 30 / 2.64 M / 97.4 | 2614, 100, 30 / 2.64 M / 97.5 | 0, 0, 0 | 511, 987, 3010 |
| tokyo-chidorigafuchi-portal | 2807, 25 / 1.75 M / 97.4 | 2573, 100, 25 / 1.75 M / 97.5 | 0, 0, 0 | 112, 1173, 504 |
| tokyo-hama-rikyu-expressway | 2802, 21 / 1.32 M / 97.4 | 2568, 100, 21 / 1.32 M / 97.5 | 0, 0, 0 | 196, 590, 320 |
| tokyo-palace-walls | 2826, 26 / 2.23 M / 97.4 | 2612, 100, 26 / 2.23 M / 97.5 | 0, 0, 0 | 183, 537, 363 |
| tokyo-aoyama | 2862, 27 / 2.18 M / 97.4 | 2547, 100, 27 / 2.18 M / 97.5 | 0, 0, 0 | 227, 445, 1128 |
| tokyo-dense-houses | 2799, 20 / 1.47 M / 97.4 | 2539, 100, 20 / 1.47 M / 97.5 | 0, 0, 0 | 215, 168, 383 |
| tokyo-markings | 2786, 22 / 1.70 M / 97.4 | 2580, 100, 22 / 1.70 M / 97.5 | 0, 0, 0 | 119, 800, 106 |
| tokyo-seam-expressway | 2795, 23 / 2.00 M / 97.4 | 2565, 100, 23 / 2.00 M / 97.5 | 0, 0, 0 | new, new, new |
| osaka-overview | 2934, 49 / 4.19 M / 112.9 | 2795, 100, 49 / 4.19 M / 113.0 | 1, 1, 1 | 939, 1055, 970 |
| osaka-nakanoshima | 2797, 28 / 2.12 M / 112.9 | 2868, 100, 28 / 2.12 M / 113.0 | 0, 0, 0 | 399, 1191, 825 |
| osaka-castle-moats | 2735, 24 / 1.92 M / 112.9 | 2762, 100, 24 / 1.92 M / 113.0 | 0, 0, 0 | 534, 1773, 1623 |
| osaka-dotonbori | 2818, 31 / 2.64 M / 112.9 | 2877, 100, 31 / 2.64 M / 113.0 | 0, 0, 0 | 174, 752, 292 |
| osaka-castle-walls | 2967, 25 / 1.99 M / 112.9 | 2742, 100, 25 / 1.99 M / 113.0 | 0, 0, 0 | 171, 352, 1529 |
| osaka-minatomachi | 2826, 30 / 2.36 M / 112.9 | 2781, 100, 30 / 2.36 M / 113.0 | 0, 0, 0 | 170, 660, 247 |
| osaka-yodogawa-portal | 2746, 22 / 1.43 M / 112.9 | 3015, 100, 22 / 1.43 M / 113.0 | 0, 0, 0 | 333, 3065, 367 |
| osaka-nakanoshima-line | 2814, 24 / 2.02 M / 112.9 | 2890, 100, 24 / 2.02 M / 113.0 | 0, 0, 0 | 152, 535, 876 |
| osaka-west-waterfront | 2742, 19 / 1.23 M / 112.9 | 2913, 100, 19 / 1.23 M / 113.0 | 0, 0, 0 | 622, 1318, 593 |
| osaka-markings | 2867, 21 / 1.59 M / 112.9 | 2768, 100, 21 / 1.59 M / 113.0 | 0, 0, 0 | 107, 682, 757 |
| osaka-seam-river | 2774, 27 / 2.17 M / 112.9 | 2780, 100, 27 / 2.17 M / 113.0 | 0, 0, 0 | new, new, new |
| kamikochi-overview | 379, 27 / 7.44 M / 14.0 | 447, 100, 27 / 7.44 M / 14.0 | 1, 1, 1 | 0, 116, 7 |
| kamikochi-kappa-bridge | 376, 12 / 7.44 M / 14.0 | 411, 100, 12 / 7.44 M / 14.0 | 0, 0, 0 | 0, 105, 81 |
| kamikochi-taisho-pond | 381, 16 / 7.44 M / 14.0 | 396, 100, 16 / 7.44 M / 14.0 | 0, 0, 0 | 1, 810, 15 |
| kamikochi-forest-trails | 384, 11 / 7.44 M / 14.0 | 402, 100, 11 / 7.44 M / 14.0 | 0, 0, 0 | 0, 96, 4 |
| kamikochi-streams | 361, 11 / 7.44 M / 14.0 | 410, 100, 11 / 7.44 M / 14.0 | 0, 0, 0 | 0, 100, 5 |
| kamikochi-slope-road | 376, 12 / 7.44 M / 14.0 | 407, 100, 12 / 7.44 M / 14.0 | 0, 0, 0 | 0, 1384, 0 |
| kamikochi-seam-switchback | 376, 10 / 7.44 M / 14.0 | 406, 100, 10 / 7.44 M / 14.0 | 0, 0, 0 | new, new, new |
| boston-overview | 2327, 49 / 1.95 M / 44.5 | 1602, 100, 49 / 1.95 M / 44.5 | 0, 0, 0 | 508, 1651, 990 |
| boston-financial-district | 2320, 28 / 1.45 M / 44.5 | 1608, 100, 28 / 1.45 M / 44.5 | 0, 0, 0 | 760, 4695, 4089 |
| boston-boston-common | 2382, 26 / 1.37 M / 44.5 | 1588, 100, 26 / 1.37 M / 44.5 | 0, 0, 0 | 1113, 4551, 7209 |
| boston-charles-river | 2337, 27 / 1.42 M / 44.5 | 1573, 100, 27 / 1.42 M / 44.5 | 0, 0, 0 | 1068, 4068, 4475 |
| boston-back-bay | 2338, 24 / 1.34 M / 44.5 | 1585, 100, 24 / 1.34 M / 44.5 | 0, 0, 0 | 540, 3793, 2923 |
| boston-markings | 2365, 20 / 1.18 M / 44.5 | 1620, 100, 20 / 1.18 M / 44.5 | 0, 0, 0 | 191, 203, 4531 |
| boston-seam-river | 2390, 24 / 1.17 M / 44.5 | 1595, 100, 24 / 1.17 M / 44.5 | 0, 0, 0 | new, new, new |
| boston-seam-harbour | 2304, 23 / 1.06 M / 44.5 | 1604, 100, 23 / 1.06 M / 44.5 | 0, 0, 0 | new, new, new |

The set is ready sooner than the joined file in Bangkok, Tokyo and Boston (its tiles are
fetched and read in parallel), later in Kamikōchi and in parts of Osaka. A set's polygons in
pieces take up to 0.1 MiB more geometry and up to 0.3 % more triangles.

### Tile borders (task 7.4)

`--set --tiles`: 47 views, 0 failed, one draw call more than without borders in every view.
The borders lie at every 1 000 m over the whole set in the overviews; in close views they are
hidden where buildings and decks stand in front of them (a check on Tokyo's
`seam-expressway` with segments only shows the two lines crossing at the frame's centre). In
the six corner views the corner lies at the frame's centre, and judged against the seam items:
no line, gap, step or overlap along a border; water, parks, forest, trees, roads, decks,
ribbons, walls and markings continue across it; no portal, end face or cap at a border;
buildings across a border whole and once. All pass.

### Bangkok 100 × 100 km (task 7.5)

Driven over DevTools in headless Edge, the set opened with the default window of 10 km at
three addresses (without `?still=1`, the camera still for 3 s):

| Address | Ready | Tiles held | Draw calls | Triangles | Geometry | Frame rate |
|---|---|---|---|---|---|---|
| `cam=100.52,13.745,17678,315,45` (`overview`) | 2 440 ms | 100 | 49 | 2 855 203 | 76.0 MiB | 30 fps |
| `cam=100.497571,13.739283,900,20,55` (`river-bridges`) | 2 262 ms | 100 | 22 | 1 363 076 | 78.2 MiB | 30 fps |
| `cam=100.7975,13.745,3000,0,45` (30 km east of the anchor) | 1 020 ms | 100 | 33 | 1 835 895 | 23.0 MiB | 30 fps |

30 fps is the headless browser's frame clock, not a measure of the map's cost. Moving east:
from `cam=100.52,13.745,3000,0,45` the `d` key held until the target lay 20 km east
(20 060 m, 15.4 s): seven new windows, each loaded 0.86 to 1.28 s after its first tile request,
20 or 30 tiles fetched, 100 held after each; no console error; at the end 100 tiles around the
new target and none of the first window. The credit stayed the same: every tile on the way
credits the same datasets, so "Credit after moving" is shown by its unit test only. The
pictures (with and without `&tiles=1`, and after the pan) show no seam.

### Kobe by address (task 7.6)

At the three addresses above, Kobe's set and its joined file, each with and without
`&tiles=1`: 12 pictures, every one ready without an error; the set's picture equals the joined
file's pixel for pixel outside the counters box at all six pairs; draw calls equal (17, 32,
27; one more with borders). Judged against the seam items: pass; the corner lies at the frame's
centre.

### Browser checks on the final code

Headless, over DevTools: "Tokyo's set opened" (ready in 3.0 s, 100 tiles from (−5, −5) to (4,
4), the index's SHA-256 in the state), "Ground of Tokyo's set" (extent −5 000 to 5 000 m),
"Draw calls of a set" (49 and 49), "Borders of Tokyo's set" (50), "File without a tile grid"
(the golden file with `&tiles=1`: ready, 4 draw calls), "Tokyo's set listed" (`../data/baked/`
lists the six sets with their tiles and bytes beside the joined files, each linking to its
`index.json`), no console error.

## Verification (tasks 8.1 to 8.3)

8.1, on 2026-11-26 with every area fetched and baked and the sets of change 26 in
`data/baked/`: `ruff format --check` and `ruff check` pass, `pyright` 0 errors,
`node --test "viewer/**/*.test.mjs"` 277 passed, `pytest` 1 826 passed in 1 615.2 s
(26 min 55 s).

8.2: the pictures above were taken on the final code (nothing in `viewer/` changed after the
runs) and every one was looked at; no view could not be taken.

## Not tested

- Grid strips on real data: no bake of change 26 leaves one in `data/baked/`.
- Sets of 500 m and 2 km tiles in the viewer; windows other than 10 km on real data.
- Frame rates on other machines and other browsers than headless Edge; the headless frame
  clock caps at 30 fps.
- Sets read from another server; a set copied under another folder name.
- "Credit after moving" on real data (every tile of the pan credits the same datasets).
- Linux.
- Terrain under a set (change 28).
- Kobe and the 100 km Bangkok set looked at by address only.
- Rust.
