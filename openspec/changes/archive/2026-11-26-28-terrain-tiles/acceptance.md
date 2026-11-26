# Acceptance: 28 terrain tiles

Measured on 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9 275HX, 24
cores, 31.4 GB), branch `change/28-terrain-tiles` from `tile-map` at `8132f1c` (the merge of
change 27), the terrain fetches of 2026-11-24 (none was fetched again), the city sets and
joined files of change 26.

## Branch and reconciliation (tasks 1.1, 1.2)

The branch was made from the tip of `tile-map` after change 27's merge. The deltas were read
against the specs as changes 24 to 27 left them; every MODIFIED requirement keeps the
scenarios of the current text. "Terrain only on request" now keeps change 27's scenario
"Terrain asked for on a tile set", turned around: with terrain tiles baked, the set is drawn
on them (it was refused while no terrain tiles existed). The names of change 26 (`[tiles]`
`mode`, `size_m`, `chunk`; `[output]` `join`, `keep_tiles`; the set and strip folders;
`index.json` with its common fields and parts; `citybake join`) and of change 27 (the set's
address, the scene origin, the views on tile corners) are used as applied. Change 27 already
joins the loaded pieces of a cut line into one line before drawing, so this change adds no
chain of its own (design, "Cut lines on terrain as one line"). "Views on tile corners with
terrain" is kept: change 27's Kamikōchi corner lies on a switchback trail and its Boston
corners on the river and the harbour, none near `slope-road` or Beacon Hill.
`openspec validate 28-terrain-tiles --strict --no-interactive` passes.

## Terrain tile format (task 2)

`src/citymap/terrain.py` and `viewer/terrain.js` write and read terrain tile files: the
`tile` object, the closed square's grid, one block numbered 0, and the checks of "Terrain tile
header checked" (mode, strip, the spacing dividing the tile edge, first point, points, extent,
block fields), the same in both readers; a joined file's `tile_grid` is read like any field.
Every scenario the tasks name is a test of that name in `tests/test_terrain_tiles.py` and
`viewer/terrain.test.mjs`, besides "Last block narrower" and "Header read", which change 18's
tests keep. Four golden tiles in `testdata/golden/` with dumps checked by hand (the block
lines' sums, extremes and source counts recomputed from the grids in
`tests/golden_terrains.py`): `tile_point` (point tile (−2, 3)), `tile_grid` (strip 18, south
of the equator), `tile_west` (assembled without the writer) and `tile_east`, whose west column
is `tile_west`'s east column. The damaged variants (a first point that disagrees, n / cell
points across, a grid tile without `strip`) are refused by both readers
(`tests/test_conformance.py` runs the viewer's reader on each). The writer's bytes of the
golden files of change 18 did not change.

## Sampling, fetch, bake, join (tasks 3 and 4)

`citybake.terrain.sample_points` samples grid points from their whole indices; per level it
loads only the elevation tiles the points read (`LevelSource`). `citybake_cli.terrain_fetch`
covers the area's tiles (per tile the box of its border points, widened by the sampling
margin; the manifest names the tiles); `citybake_cli.terrain_bake` bakes the tiles by the
city bake's chunks, compares every shared border, and writes the set's terrain part, notice
and report; `citybake_cli.terrain_join` joins the tiles and removes them after a join without
`keep_tiles`; `citybake join` joins the terrain of a set that has it. The scenarios of tasks
3.1 to 4.4 are tests of those names in `tests/test_terrain_bake.py` and
`tests/test_terrain_fetch.py` on synthetic elevation tiles from a local tile server (tiles of
100 m there, so that a tiny area takes four tiles and a 1 km area 100); "Test area" and
"Tiles named in the manifest" also run on the area files of Tokyo, Kamikōchi and Boston
without network: 100 tiles from (−5, −5) to (4, 4), and a fetched region that reaches past
the area's outline by the 50 m margin and less than 1 m more. A test of the scenario "Test
area" first compared the region with the box of the area's corners; the area's edges, straight
in metres, bend in degrees (the middle of a 10 km edge lies 1.4 m farther from the anchor's
parallel than its corners at Tokyo, computed), so the region is compared with the area's
outline in degrees instead. `tests/test_terrain_seams.py` checks every baked terrain set:
each shared border from both sides and each tile against the joined grid.

## New terrain bake (tasks 7.1, 7.2)

Change 24's terrain files of the six areas (18 files) were moved to
`data/baked-before/28-terrain-tiles/`. Every area baked as a set beside its city tiles, then
joined with `citybake join` (which also joined the city tiles again: every joined city file
kept its SHA-256). No fetch had to be repeated: every elevation tile the tiles' points read
was stored or recorded as absent in the fetch of 2026-11-24.

| Area | Provider | Tiles | Bytes of the tiles | Change 24's file | Joined file | Tiles / file | Smallest / median / largest tile | Bake (s) | Change 24 (s) | Elevation tiles held at most | Borders compared |
|---|---|---|---|---|---|---|---|---|---|---|---|
| kamikochi | GSI | 100 | 4 364 316 | 3 928 583 | 3 928 673 | 1.11 | 34 614 / 43 339 / 50 650 | 31.4 | 21.7 | 441 | 180 |
| tokyo | GSI | 100 | 2 498 421 | 2 035 577 | 2 035 666 | 1.23 | 7 241 / 25 425 / 31 196 | 33.8 | 23.1 | 437 | 180 |
| osaka | GSI | 100 | 1 737 776 | 1 365 020 | 1 365 112 | 1.27 | 13 716 / 17 173 / 22 689 | 39.5 | 22.5 | 36 | 180 |
| boston | Mapterhorn | 100 | 2 126 927 | 1 752 133 | 1 752 226 | 1.21 | 3 484 / 22 727 / 29 206 | 45.8 | 21.6 | 49 | 180 |
| bangkok | Mapterhorn | 100 | 1 566 186 | 1 241 461 | 1 241 551 | 1.26 | 11 408 / 15 698 / 18 410 | 46.2 | 21.1 | 4 | 180 |
| kobe (local) | GSI | 100 | 3 313 708 | 2 858 401 | 2 858 491 | 1.16 | 3 332 / 39 188 / 48 129 | 35.2 | 22.2 | 441 | 180 |

Points per source, each point counted once (4 004 001 points in every set, 2 001 × 2 001):
Kamikōchi DEM1A 3 225 793, DEM5A 637 181, DEM10B 141 027, none without data; Tokyo DEM1A
3 586 065, DEM10B 187 440, DEM5A 112 508, without data 117 988 (the sea); Osaka DEM5A
3 677 226, DEM10B 325 995, without data 780; Boston `us1lb` 4 004 001, `usgs3dep13` and
`glo30` credited with 0; Bangkok `glo30` 4 004 001; Kobe DEM1A 2 645 430, DEM5A 805 400,
DEM10B 13 456, DEM5B 644, without data 539 071. The tiles cost 1.11 to 1.27 times the one
file, as the proposal's emulation measured (1.12 to 1.27).

The joined terrain file of every area equals change 24's terrain file point for point:
the same `system`, `extent_m` and grid, every height and every source key equal (checked on
the six areas); the files differ in their headers alone (`tile_grid`, about 90 bytes). The bake
takes 1.5 to 2.2 times change 24's: four chunks of 5 × 5 tiles decode the elevation tiles
under a chunk border twice (Kamikōchi: 1 529 DEM1A tiles decoded against 1 455), each tile
is encoded on its own, and the tiles are read back to count each point once. The most
elevation tiles held at once is the finest level's under one chunk (441 at Kamikōchi, 5 km
of DEM1A at zoom 17), not the area's.

`pytest tests/test_terrain_seams.py tests/test_conformance.py -k terrain`: 621 passed (every
terrain tile of the six sets and every joined terrain file dumped equal by both readers,
every set's borders equal from both sides and every tile equal to its joined grid). "Point
set", "Every border of a set" and "Joined grid equals the tiles" hold on Kamikōchi.

## Viewer (task 5)

`viewer/drape.js` merges a set's loaded terrain tiles into one grid
(`mergeTerrainTiles`) and draws the ground as one mesh per tile (`Ground.tileRanges`), every
node placed from its index in the merged grid; heights, the surface and the shade come from
the merged grid. `viewer/main.js` loads the terrain tile of each loaded city tile from the
index's terrain part, checks it against the index and its city tile, compares every shared
border, keeps the terrain across window moves, and records the terrain state;
`viewer/params.js` takes `?terrain=1` on a set and refuses a path, and a step that does not
divide the tile edge; `viewer/folders.js` and the folder list add the "with terrain" link of
a set; `viewer/tools/shoot.mjs` shoots sets with `--terrain`. The scenarios of tasks 5.1 to
5.4 are tests of those names in `viewer/drape.test.mjs`, `viewer/params.test.mjs`,
`viewer/tiles.test.mjs`, `viewer/folders.test.mjs` and `viewer/tools/shoot.test.mjs`; "Shade
across a tile edge" and "Road level across a tile edge" compare the merged ground with the
same ground as one grid and find them equal to the bit, positions of the whole mesh included.

Browser checks, headless over DevTools on the final code (Kamikōchi's set, and copies of its
index in a temporary folder, removed afterwards):

- "State of a set with terrain": ready in 2.2 s, the state names `index.json`, 100 terrain
  tiles and the keys `gsi-dem1a`, `gsi-dem5a`, `gsi-dem10b`, and the terrain credit (GSI's
  two sentences, once); 126 draw calls on the overview (the ground as 100 meshes, against 27
  without terrain), no console error.
- "Set without terrain": fails naming `citybake bake-terrain`. "Terrain tile missing": fails
  naming the tile (`HTTP 404`). "Terrain tile of another set" (Tokyo's tile (0, 0) in its
  place, with its bytes and SHA-256 in the index): fails naming `system`. "Neighbours that
  disagree" (tile (1, 0) with one height of its west column changed): fails naming tiles
  (0, 0) and (1, 0). "Step that does not divide the tile" (`terrainstep=30`): fails naming
  `terrainstep` and the tile edge.
- "Border over a ridge" (`slope-corner` with `&tiles=1`): the borders follow the ground over
  the ridge and meet at the frame's centre; 29 draw calls, the tile meshes outside the view
  culled.
- "Set with terrain listed": every set's row has a "with terrain" link to
  `?file=…/index.json&terrain=1`.
- A window with terrain: Kamikōchi's set with `&terrain=1&window=3000`, the `d` key held
  from `cam=137.62,36.25,1500,0,45` until the target lay 4 km east: three new windows of 9
  tiles, each with 3 new city and terrain tiles, loaded 0.09 to 0.12 s after the first tile
  request; 9 terrain tiles held after each, no console error, the ground and the map whole
  in the picture after the pan.

## Views (task 6)

`tools/find_views.py` adds `slope-corner` (Kamikōchi: the tile corner (−2 000, −4 000) m,
nearest `slope-road`'s target) and `hill-corner` (Boston: (0, 0), nearest `boston-common`'s
target), each from 500 m; `pytest tests/test_views.py` passes (20 tests).

## Check across systems (tasks 8, 10.2)

`tools/compare_bakes.py` already compares a whole folder recursively, the terrain tiles,
joined files, notices and indexes by SHA-256 and the reports without their run times; a test
on two synthetic terrain sets differing in one height names the tile and the first line of
its dump that differs. 8.2 and 10.2 are postponed, as the owner decided on 2026-11-25 for
every change: no Linux system is installed for them. "Kamikōchi and Boston on two systems" is
untested.

## Pictures (tasks 9.1 to 9.5)

Taken on 2026-11-26 in headless Microsoft Edge (ANGLE on Direct3D 11, the machine's GPU),
the repository served on port 8000, 49 named views each (47 of change 27 and the two new
corner views): `--all --set --terrain --run 28/terrain` (the sets on their terrain tiles),
`--all --terrain --run 28/terrain-joined` (the joined city and terrain files), `--all --run
28/plain --compare data/screens/accepted/27/plain` (without terrain) and `--all --set
--terrain --tiles --run 28/terrain-tiles`. Every shot of the four runs was ready, not blank,
identical when shot again, without a page or console error; `shots.json` of a set names its
`index.json`, its SHA-256, 100 terrain tiles and their source keys. Every picture was looked
at on contact sheets of six; the corner views, the tile-border shots and every view where
the set and the joined files differ most at full size or in crops. The sets with terrain
were shot while `pytest` ran beside them, so their times to the ready mark are high by an
unknown share.

### No terrain asked for (task 9.3)

`28/plain` against change 27's accepted images: 0 differing pixels in all 47 views; the two
new views have no image of change 27. "No terrain asked for" holds.

### Sets against joined files with terrain (tasks 9.1, 9.2)

The ground alone is the same both ways: shot with `--layers buildings` (the ground and the
buildings only), Kamikōchi's `overview`, `slope-corner` and `forest-trails` and Tokyo's
`palace-walls` differ in 1 pixel (of a distant building edge in the overview) and 0, 0, 0.
"Same ground both ways" holds for the ground and its shade.

The first run differed more, in the flat layers (forest, parks, land use, water) on the
ground: a flat layer's vertex took the shade at its own point (`shadeAt`), which is not linear
inside a ground triangle, so a polygon in pieces (as the set holds it) and the same polygon
whole (as the joined file holds it) were shaded differently between their vertices, by 1 to
3 steps of 255 along the pieces' borders and along the triangle edges of large polygons; on
Kamikōchi's views this showed as faint lines along the tile borders, 74 740 differing pixels
in `slope-corner`. The pictures asked for a change: a flat layer's vertex now takes the
drawn ground's shade at its point (`meshShadeAt`, the nodes' shades interpolated over the mesh
triangle), which is affine in each triangle, so the shade inside a piece no longer depends
on how the polygon was cut, and the flat layers match the ground's own shading. After it
(`slope-corner` 36 312 pixels, all by one step) what is left differs by one step of 255 in
almost every pixel: the colours are rounded to whole steps at each vertex, and the pieces
have other vertices. A few pixels differ more (at most 71 of 255, in 0 to 104 pixels per
view): on silhouettes of ridges seen at a grazing angle (Kamikōchi's `streams`,
`taisho-pond`, `overview`; Kobe's mountains), where a flat layer's fragments pass or fail the
depth test against the ground they lie on by a hair, and their depths come from other
triangles; and at the edge of a tree or a deck. No difference shows a gap, a step or a line
along a tile edge.

Draw calls: a set's ground is one mesh per terrain tile, so the set draws more calls (the
overviews 148 against 49; close views 33 to 83 against 21 to 34) and fewer triangles (tile
meshes outside the view are culled: Tokyo's `palace-walls` 6.02 M against 6.42 M).

Per view (time to the ready mark in ms; terrain tiles loaded; draw calls / triangles;
pixels of the set's picture differing from the joined files' outside the counters box; and
of the plain picture from change 27's):

| View | Set with terrain: ms, tiles, calls / triangles | Joined with terrain: ms, calls / triangles | px set − joined | px plain − 27 |
|---|---|---|---|---|
| bangkok-overview | 4381, 100, 148 / 7.38 M | 4192, 49 / 7.43 M | 8096 | 0 |
| bangkok-river-bridges | 4235, 100, 57 / 5.80 M | 4146, 27 / 6.20 M | 37746 | 0 |
| bangkok-rama8-bridge | 4279, 100, 52 / 5.70 M | 4317, 26 / 6.11 M | 27856 | 0 |
| bangkok-elevated-rail | 4435, 100, 82 / 6.30 M | 4349, 34 / 6.60 M | 11072 | 0 |
| bangkok-markings | 4349, 100, 33 / 5.28 M | 4332, 22 / 5.77 M | 10809 | 0 |
| bangkok-expressway | 4335, 100, 62 / 5.99 M | 4268, 31 / 6.38 M | 18431 | 0 |
| bangkok-canals | 4353, 100, 36 / 5.20 M | 4108, 21 / 5.67 M | 13656 | 0 |
| bangkok-old-town | 4400, 100, 55 / 5.68 M | 4314, 26 / 6.08 M | 26752 | 0 |
| bangkok-seam-river | 4504, 100, 48 / 5.78 M | 4362, 26 / 6.22 M | 32306 | 0 |
| tokyo-overview | 4956, 100, 148 / 7.89 M | 4876, 49 / 7.93 M | 5269 | 0 |
| tokyo-palace-moats | 4804, 100, 66 / 6.47 M | 4845, 29 / 6.83 M | 27500 | 0 |
| tokyo-tokyo-station | 4856, 100, 58 / 6.00 M | 4820, 27 / 6.38 M | 13327 | 0 |
| tokyo-shuto-expressway | 4969, 100, 50 / 6.30 M | 4904, 27 / 6.72 M | 2125 | 0 |
| tokyo-marunouchi-towers | 4958, 100, 62 / 6.44 M | 4810, 30 / 6.83 M | 25816 | 0 |
| tokyo-chidorigafuchi-portal | 4832, 100, 53 / 5.54 M | 4840, 25 / 5.94 M | 16039 | 0 |
| tokyo-hama-rikyu-expressway | 4859, 100, 39 / 5.06 M | 4864, 21 / 5.51 M | 18677 | 0 |
| tokyo-palace-walls | 4905, 100, 53 / 6.02 M | 4987, 26 / 6.42 M | 86845 | 0 |
| tokyo-aoyama | 5040, 100, 49 / 5.94 M | 4765, 27 / 6.37 M | 14797 | 0 |
| tokyo-dense-houses | 4862, 100, 33 / 5.19 M | 4824, 20 / 5.66 M | 10759 | 0 |
| tokyo-markings | 4908, 100, 32 / 5.39 M | 4817, 22 / 5.89 M | 598 | 0 |
| tokyo-seam-expressway | 4934, 100, 42 / 5.74 M | 4853, 23 / 6.19 M | 5714 | 0 |
| osaka-overview | 4770, 100, 148 / 7.28 M | 4496, 49 / 7.34 M | 3883 | 0 |
| osaka-nakanoshima | 4796, 100, 60 / 4.87 M | 4576, 28 / 5.27 M | 10324 | 0 |
| osaka-castle-moats | 4650, 100, 51 / 4.81 M | 4432, 26 / 5.24 M | 46889 | 0 |
| osaka-dotonbori | 4686, 100, 60 / 5.39 M | 4532, 31 / 5.79 M | 1645 | 0 |
| osaka-castle-walls | 4725, 100, 53 / 4.73 M | 4447, 25 / 5.14 M | 107135 | 0 |
| osaka-minatomachi | 4640, 100, 76 / 5.19 M | 4504, 30 / 5.51 M | 3199 | 0 |
| osaka-yodogawa-portal | 4600, 100, 38 / 4.10 M | 4686, 22 / 4.58 M | 5230 | 0 |
| osaka-nakanoshima-line | 4676, 100, 49 / 4.74 M | 4494, 24 / 5.17 M | 40066 | 0 |
| osaka-west-waterfront | 4669, 100, 26 / 3.86 M | 4407, 19 / 4.38 M | 9665 | 0 |
| osaka-markings | 4685, 100, 32 / 4.24 M | 4527, 21 / 4.74 M | 302 | 0 |
| osaka-seam-river | 4658, 100, 49 / 4.88 M | 4552, 27 / 5.32 M | 33530 | 0 |
| kamikochi-overview | 1791, 100, 126 / 9.94 M | 1669, 27 / 10.00 M | 19184 | 0 |
| kamikochi-kappa-bridge | 1619, 100, 20 / 9.49 M | 1662, 12 / 10.00 M | 19385 | 0 |
| kamikochi-taisho-pond | 1650, 100, 31 / 9.53 M | 1628, 14 / 10.00 M | 20967 | 0 |
| kamikochi-forest-trails | 1639, 100, 26 / 9.52 M | 1616, 11 / 10.00 M | 65178 | 0 |
| kamikochi-streams | 1615, 100, 27 / 9.53 M | 1659, 10 / 9.99 M | 40998 | 0 |
| kamikochi-slope-road | 1633, 100, 20 / 9.48 M | 1665, 12 / 9.99 M | 24943 | 0 |
| kamikochi-seam-switchback | 1647, 100, 19 / 9.49 M | 1699, 10 / 9.99 M | 27239 | 0 |
| kamikochi-slope-corner | 1634, 100, 28 / 9.52 M | 1663, 14 / 10.00 M | 36312 | new |
| boston-overview | 3917, 100, 148 / 7.06 M | 4570, 49 / 7.13 M | 7484 | 0 |
| boston-financial-district | 3818, 100, 64 / 6.24 M | 4504, 28 / 6.63 M | 14547 | 0 |
| boston-boston-common | 3841, 100, 53 / 6.08 M | 4504, 25 / 6.51 M | 15835 | 0 |
| boston-charles-river | 3976, 100, 58 / 6.19 M | 4567, 27 / 6.61 M | 16269 | 0 |
| boston-back-bay | 3790, 100, 50 / 6.09 M | 4563, 24 / 6.53 M | 10531 | 0 |
| boston-markings | 3864, 100, 28 / 5.83 M | 4568, 20 / 6.36 M | 18033 | 0 |
| boston-seam-river | 3825, 100, 45 / 5.89 M | 4543, 24 / 6.36 M | 30632 | 0 |
| boston-seam-harbour | 3791, 100, 41 / 5.76 M | 4593, 23 / 6.24 M | 12204 | 0 |
| boston-hill-corner | 3968, 100, 44 / 5.92 M | 4576, 25 / 6.39 M | 88084 | new |

### Tile borders and seam items (task 9.1, 10.3)

`--set --terrain --tiles`: 49 views, 0 failed. The borders lie on the ground and follow it
over ridges (Kamikōchi's `slope-corner`: the four tiles meet at the frame's centre, the lines
bend with the slope). Judged against the general checks, the terrain items, the road items
on slopes and the terrain seam items: no gap along a tile edge; no line or step in the
ground's shade along a tile edge; flat layers continuous across it; roads and rail level on
both sides with no step; decks and trenches straight across it (Tokyo's and Osaka's
expressways, Bangkok's bridges); buildings reaching into a neighbouring tile standing on its
ground (Kobe's hillside, Boston's Beacon Hill at `hill-corner`). All pass.

### Kobe by address (task 9.4)

At the three corner addresses of change 27 (Omote-Rokko, Kitano, Shin-Kobe) with
`&terrain=1`, the set and the joined files, each with and without `&tiles=1`: 12 pictures,
every one ready in 2.8 to 3.1 s without an error. Judged against the seam items: pass, the
corner at the frame's centre, the borders over the mountain slopes on the ground. The set's
pictures differ from the joined files' as above: 10 024 to 85 841 pixels, nearly all by one
step; 99 to 654 by more than five, all on the distant mountain ridges.

The accepted images: `data/screens/accepted/28/` (the joined files with terrain),
`accepted/28/set/` (the sets with terrain) and `accepted/28/plain/` (without terrain: change
27's images and the two new views), 49 each.

## Verification (tasks 10.1 to 10.4)

10.1, on 2026-11-26 with the six areas' city and terrain sets and joined files in
`data/baked/`: `ruff format --check` and `ruff check` pass, `pyright` 0 errors,
`node --test "viewer/**/*.test.mjs"` 310 passed, `pytest` 2 494 passed in 1 754.8 s (29 min
15 s; 668 more tests than change 27's run, most of them the dumps of the 600 terrain tiles
and the seam checks of the six terrain sets; the run shared the machine with the screenshots
for most of its time).

10.2 is postponed with 8.2 (above). 10.3: the pictures above were taken on the final code
and every one was looked at; no view could not be taken.

## Not tested

- Grid mode and strip borders on real terrain: every bake of this change is in point mode;
  grid strips are tested on synthetic tiles only (the same grid tile from two areas, another
  fetch date, tiles of two strips refused).
- Terrain of the 100 × 100 km Bangkok set (out of scope); memory and time of chunks over a
  large area are estimates.
- Tile edges other than 1 km on real terrain (500 m and 2 km), and steps other than 20 m.
- Sets of thousands of terrain tiles in the viewer; windows with terrain other than the one
  pan on Kamikōchi below.
- Frame rates; systems other than this machine; the check on Linux (postponed).
- Areas whose fetched region crosses the edge of GSI's box; areas across the 180th meridian.
- A fetch of terrain over the new region: no area needed one (the fetches of 2026-11-24
  already held every elevation tile the tiles read); the region's arithmetic is tested on the
  area files and on a local tile server.
- Kobe is a local area, looked at by address only.
- Rust.
