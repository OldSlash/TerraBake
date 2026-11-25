# Acceptance: 26 tile bake

Measured on 2026-11-25 and 2026-11-26 on the owner's Windows 11 machine (Intel Core Ultra 9
275HX, 24 cores, 31.4 GB), branch `change/26-tile-bake` from `tile-map` at `44afd2e` (the
merge of change 25), Overture release `2026-11-18.0` throughout. The first run on real data
(2026-11-25) found three kinds of seam differences; the owner decided the rules for them the
same day (tasks of section 12), and every figure below on baked data is from the code after
those fixes unless it says "first run".

## Branch (tasks 1.1, 1.2)

The branch was made from the tip of `tile-map`; `git status` listed only the OpenSpec changes
not yet committed. The deltas were reconciled with the specs as changes 23, 24 and 25 left
them; `openspec validate 26-tile-bake --strict --no-interactive` passes, also after the
revisions of section 12.

## Areas, settings, warning, fetch (tasks 2 to 4)

Every scenario the tasks name is a test of that name: `tests/test_areas.py` (polygon areas,
the anchor required in point mode, the large area accepted, a polygon crossing itself),
`tests/test_settings_tiles.py` (`[tiles]` and `[output]`), `tests/test_warning.py` (the size
warning from area files alone), `tests/test_fetch_region.py` (the region with its margin,
the cover rule, the streamed read, rows ordered by the Morton code of the box centre in
groups of 16 384), and the fetch tests of earlier changes, adapted. The 50 km refusal is
gone.

## Tile bake, join, checks (tasks 5 to 7)

`src/citybake_cli/tile_bake.py`, `tile_set.py`, `raw_read.py`, `join.py` and `warning.py`,
`src/citybake/tiles/join.py`, `src/citybake/figures.py` and `src/citybake/layers/whole.py`,
with `tests/test_tile_bake.py` (39 tests), `test_tile_bake_grid.py` (5), `test_join.py` (26),
`test_joined_format.py` (19), the golden joined file `testdata/golden/joined.city.parquet`
with its hand-written dump and damaged variants, `tests/test_conformance.py` over sets and
joined files, `tests/test_seams.py` with `tests/seam_checks.py`, and
`tools/compare_bakes.py` comparing folders recursively (`tests/test_compare_bakes.py`).
Every scenario the tasks name is a test of that name. Two faults found on the way and
fixed: a green feature of several outer rings was assembled as one polygon with holes
(Boston; a test of that case), and the screenshot tool left browsers running when killed
(`viewer/tools/cdp.mjs` kills the whole process tree and closes browsers a run before left
behind; checked by killing a run halfway).

## Fixes after the first run on real data (section 12)

The first run's seam checks failed in 11 cases: 1 of heights, 8 of distances, 2 of
polygons. They were marked as known for the
owner and are now fixed; the marks are gone (12.7).

### Heights (12.1 to 12.3)

Measured on Bangkok's 100 km set with the first run's code, six of the cut points whose two
sides differed (script kept outside the repository): each lies on one deck stretch of level
2 or 3, 8.0 to 21.8 km long within one segment, raised as a whole, and the two chunks see a
different set of the crossings on that stretch.

| Cut point (units) | Heights (dm) | Stretch | Crossings seen by the two chunks | Raised by (m) | Nearest crossings (m) |
|---|---|---|---|---|---|
| (71250, 60000) | 215 / 205 | 10.4 km | 76 / 49 | 2.0 / 1.0 | 270, 288, 313 |
| (58182, 140000) | 225 / 205 | 11.9 km | 52 / 43 | 3.0 / 1.0 | 606, 640, 647 |
| (58092, 140000) | 215 / 205 | 10.8 km | 69 / 45 | 2.0 / 1.0 | 602, 617, 635 |
| (−100000, −36102) | 205 / 210 | 8.0 km | 35 / 66 | 1.0 / 1.5 | 75, 90, 302 |
| (140000, 46412) | 215 / 205 | 21.8 km | 64 / 64 | 2.0 / 1.0 | 69, 330, 375 |
| (102561, 60000) | 140 / 130 | 17.0 km | 134 / 100 | 1.0 / 0.0 | 82, 112, 173 |

At (140000, 46412) both chunks see 64 crossings, but the lower decks they cross were raised
differently.

Built as the design says: a crossing raises its deck only around the crossing point (a
vertex of the deck, valued at the height the crossing needs, the deck coming back to its
target at its grade), and `[heights] reach_m` (1 400 m) bounds every search; the bake refuses
a margin below twice the reach. New tests in `tests/test_heights.py`: "Long viaduct over one
railway", "Hump on a footbridge", "Network beyond the reach" (a railway, a tunnel and a deck
added 4 to 11 km along one viaduct leave a ramp at its start unchanged; the old rule moved
it by 1 m), "Margin below twice the reach"; the 49 earlier height tests pass unchanged.
After baking Bangkok's 100 km set again, no cut point of its 19 800 shared borders has two
heights, so the stitching of neighbouring chunks (the owner's fallback) was not needed and
is not built.

Report figures of the decks (per chunk, Tokyo's four chunks): crossings checked 9 351,
8 816, 8 615, 8 440; decks raised 205, 129, 271, 190; crossing vertices inserted 666, 440,
859, 594; crossings whose clearance falls short 1 245, 828, 1 390, 1 067 (13.3, 9.4, 16.1
and 12.6 %; change 24's one file of Tokyo: 1 245 of 8 603, 14.5 %, with the old rule). A
shortfall is a deck pulled down by a nearby junction or portal, as before.

### Distances (12.4, 12.5)

The 8 distance cases (margins of 3 and 6 km in Bangkok, Tokyo, Osaka and Kobe; grid tiles
from two areas in Bangkok, Tokyo and Osaka; a chunk border in Osaka, all 1 dm) came from
segments 10 to 17 km long. A piece's distance is now its position along the line before
simplification and rounding (`FlatGeometry.along`, carried from the segment, water line and
wall layers into `cut_lines`). New tests in `tests/test_tiles_cut.py`: "Distance of a
simplified line" and "Far end simplified otherwise" (dropping a vertex 18 km before the tile
changes no distance there; summed along the stored vertices the two would differ by 66 m).
The join takes pieces of equal distance in the order that continues the row, the part rule
asks a next part's distance to be at least the end of the piece before less 1 dm, the seam
check asks a distance not to fall across a border, and the three tile sizes now give equal
distances, not distances within 1 dm per border. The golden files did not change (their
byte tests pass).

### Polygons (12.6)

Both places reproduced (scripts kept outside the repository), on the 4 km area at 1 km
tiles:

- Bangkok, commercial land use: the outline distance was 4.23 m; no point of the joined
  filled shape lies farther than 0.07 m from the unsimplified one, and no point of the
  unsimplified one farther than 1.99 m from the joined one (bound 2.15 m). Two commercial
  polygons lie side by side with a gap of up to 0.5 m for about 20 m, touching at
  (−5892, −13523); the tile's simplification closed the gap, and with it the gap's outline.
- Boston, grass: 2.42 m. The tile and the joined file keep the tip of a thin wedge at
  (−14263, 10091); simplification had removed a vertex of its other side (within the
  tolerance), which left the wedge narrower than a unit for its last 5 m, and the check's
  union on the unit grid collapsed that sliver. Unioned exactly, the distance is 0.

No polygon step lost area beyond the bound, so the bake is unchanged. A limit on how long a
spike `geometry.clean` may remove was tried and taken out again, as neither case was a
spike. The check (`tests/seam_checks.py`) now measures filled shapes (`within_filled`, by
buffers, exact for a bound; `filled_distance`, outline samples every 0.5 m, for the printed
figure) and unions each kind exactly. New synthetic tests: a closed gap within the bound
whose outlines lie 50 units apart, a hole the other shape fills found beyond the bound, a
thin tip kept in the union.

### Polygon seams the rounding leaves (found on the 100 km set after the fixes)

Bangkok's 100 km set baked again had no line seam left, and 7 polygon stretches covered
from one side only, each a case change 25 accepted:

| Tiles | Layer, kind | Stretch (units) | What it is |
|---|---|---|---|
| (−29, −21), (−28, −21) | land use 3 | (−200001, −200000) | a crossing rounded onto the corner |
| (−29, −21), (−29, −20) | land use 3 | (−280001, −280000) | the same corner, the other border |
| (−7, −11), (−6, −11) | land use 1 | (−100001, −100000) | a crossing rounded onto the corner |
| (−7, −11), (−7, −10) | land use 1 | (−60001, −60000) | the same corner, the other border |
| (8, 13), (9, 13) | water | (130000, 130001) | a crossing rounded onto the corner |
| (20, 26), (21, 26) | water | (260000, 260008) | a shore crossing y = 260000 at 0.17 units from the corner, rounded onto it; the edge is nearly parallel to the border, so 8 units of it lie along the border |
| (−43, 14), (−42, 14) | green 3 | (140796, 140999) | a land outline lying on the line x = −420000 for 20 m |

The check of a stored set now accepts exactly these: a stretch within one unit of a tile
corner, or one the layer's whole polygons of the two tiles, baked again from the area's
fetch, explain (an outline on the border line, or an edge passing within one unit of the
corner and crossing the line within one unit of the stretch's end). A synthetic test shows
a stretch off a corner is still a problem.

## Real data (tasks 8.1 to 8.5)

8.1: the raw folders of the five test areas and Kobe are in `data/raw-before/26-tile-bake/`,
change 24's city files, reports, notices and id files in `data/baked-before/26-tile-bake/`;
terrain files stayed.

8.2: fetched with `--margin 6000` on 2026-11-25, release `2026-11-18.0` (the same as change
24's, so the comparisons below are within one release). The five test areas in one run:
312.1 s, 2.65 GB read, Arrow peak 286 MiB; Kobe alone: 122.1 s, 1.19 GB, 132 MiB. Rows and
raw bytes per area: Tokyo 2 439 783 rows, 416.9 MiB; Kamikōchi 7 484, 30.9 MiB; Kobe 425 114,
100.1 MiB; Boston 860 802, 181.6 MiB; Bangkok 1 526 184, 231.8 MiB; Osaka 2 011 376,
330.6 MiB. `citybake inspect --all` and `tools/find_views.py` were run; `pytest
tests/test_views.py` passes.

8.3 to 8.5: each area baked as a 1 km point set with `--ids` and joined with `--ids`
(2026-11-26, after the fixes), in the owner's order.

| Area | Bake (s) | Chunks: time (s) / tracemalloc peak (MiB) | Estimate per chunk | Set (bytes) | Joined | Change 24 | Join (s) |
|---|---|---|---|---|---|---|---|
| Tokyo | 134.5 | 32.3/388, 28.9/346, 35.2/453, 37.8/501 | 357 MiB, 18.5 s | 8 624 261 | 6 112 687 | 5 937 009 | 15.6 |
| Kamikōchi | 3.8 | 1.0/49, 0.8/47, 1.0/50, 0.9/49 | 357 MiB, 18.5 s | 1 379 360 | 369 533 | 331 041 | 2.2 |
| Kobe | 39.3 | 13.1/187, 9.8/145, 7.4/131, 9.0/142 | 357 MiB, 18.5 s | 4 115 028 | 2 337 533 | 2 214 457 | 7.0 |
| Boston | 85.3 | 23.3/337, 15.9/226, 26.9/381, 19.0/274 | 357 MiB, 18.5 s | 5 966 684 | 3 721 240 | 3 563 996 | 10.7 |
| Bangkok | 79.3 | 19.2/216, 19.9/221, 20.0/224, 20.0/228 | 357 MiB, 18.5 s | 7 124 422 | 4 747 524 | 4 596 444 | 13.2 |
| Osaka | 117.4 | 24.7/325, 30.6/390, 29.5/378, 32.2/417 | 357 MiB, 18.5 s | 9 163 486 | 6 642 152 | 6 482 229 | 16.9 |

The joined files are 3 to 12 % larger than change 24's single files: lines and polygons now
reach whole to the set's border, so a few more features are kept, and polygons are
simplified per tile and keep their vertices on former tile borders. Features of the joined
files against change 24's:

| Area | Buildings | Segments | Water areas | Water lines | Green | Trees | Walls | Land use | Road points |
|---|---|---|---|---|---|---|---|---|---|
| Tokyo | 221 782 / 221 777 | 72 182 / 72 092 | 394 / 392 | 316 / 316 | 1 590 / 1 590 | 6 996 / 6 990 | 904 / 904 | 8 433 / 8 431 | 19 529 / 19 523 |
| Kamikōchi | 62 / 62 | 384 / 381 | 10 / 10 | 117 / 117 | 28 / 28 | — | — | 34 / 34 | — |
| Kobe | 64 965 / 64 965 | 22 901 / 22 888 | 162 / 162 | 462 / 461 | 451 / 450 | 1 239 / 1 239 | 407 / 407 | 1 845 / 1 847 | 2 057 / 2 057 |
| Boston | 73 287 / 73 287 | 54 988 / 54 951 | 112 / 112 | 104 / 103 | 2 875 / 2 874 | 12 807 / 12 807 | 677 / 677 | 5 417 / 5 414 | 18 628 / 18 624 |
| Bangkok | 191 791 / 191 789 | 42 988 / 42 948 | 805 / 806 | 605 / 605 | 1 310 / 1 311 | 13 032 / 13 031 | 3 127 / 3 121 | 4 991 / 5 022 | 6 598 / 6 595 |
| Osaka | 274 233 / 274 234 | 67 183 / 67 170 | 462 / 462 | 95 / 95 | 1 974 / 1 974 | 6 495 / 6 495 | 1 068 / 1 067 | 11 068 / 11 070 | 13 653 / 13 653 |

The chunk peaks of Tokyo and Osaka exceed the warning's estimate of 357 MiB (up to 501 MiB);
times per chunk reach 2 times the estimate (Tokyo); the estimates come from Osaka's bake of
one file on 2026-11-24 and 2026-11-25. Steps of Tokyo's set (seconds over its four
chunks): heights 58.1, spans 20.8, cut 11.3, filter 6.6, encode 6.3, project 5.8, the rest
under 3.1 each.

Seam checks (`pytest tests/test_seams.py -m realdata`): the per-area part, 24 tests, passed
in 1 293 s (Tokyo 120 s for the margins, 107 s for the two areas, 107 s for the three
sizes; Osaka 100, 91 and 90 s; Boston 76, 72 and 82 s; Bangkok, Kobe and Kamikōchi less);
the stored sets, 7 tests including the 100 km set, in 61 s. Conformance
(`tests/test_conformance.py`): 732 passed in 111 s.

## Bangkok 100 × 100 km (tasks 10.1 to 10.3)

10.1: `data/areas-extra/bangkok-100km.toml`, fetched on 2026-11-25 with the shipped 3 km
margin: 418.1 s, 1.97 GB read, Arrow peak 122 MiB, 7 615 595 rows, 1 199.4 MiB of raw
files; the manifest lists every type.

10.2 (the bake after the fixes, the machine otherwise idle): 1 369.1 s (22.8 minutes)
against the warning's 89 minutes; 169 chunks, the longest 38.2 s, the median 5.6 s; the
largest peaks 441 MiB in `tracemalloc` and 312 MiB in Arrow's pool, against the estimate of
753 MB per chunk; it did not run out of memory. 10 000 tiles, 257 451 200 bytes of city
tiles: buildings 74.8 MB, segments 30.9 MB, green areas 11.1 MB, water lines 9.3 MB, land
use 8.0 MB, water areas 5.9 MB, road points 1.1 MB, walls 0.6 MB, trees 0.4 MB. Rows read
in the row groups the chunks opened: 72.7 M, for 7.5 M rows used (9.7 times). Steps
(seconds over all chunks): heights 358, cut 182, encode 166, spans 137, project 70, filter
64, read 46, the rest under 20 each. The first run took 19 min 52 s (wall clock). Every
layer of the report adds up: read 4 460 013 buildings and 902 370 segments,
written 4 457 503 and 861 498.

10.3: `pytest tests/test_seams.py -k bangkok-100km`: every border passes and no building
lies in two tiles (90 s); the conformance check reads 100 of its tiles drawn with a fixed
seed and passes.

## Pictures (tasks 9.1, 9.2)

Taken on 2026-11-26 from the joined files of the bake after the fixes, the repository served
on port 8000: `node viewer/tools/shoot.mjs --all --run 26/plain --compare
data/screens/accepted/24/plain`, `--all --terrain --run 26/terrain --compare
data/screens/accepted/24` (the joined files on change 24's terrain files, which they match by
`system` and `extent_m`) and `--all --markings --run 26/markings --compare
data/screens/accepted/24/markings`: 41 views each, every one ready, not blank, the repeat
shot identical, no page or console error. Every view differs from change 24's image, as
expected, and the tool exits 1 for that reason alone. Every picture was looked at on
contact sheets of six, and the most changed ones beside change 24's: the buildings, bridges, decks, ramps, tunnels, water,
parks, forest and markings are in place, nothing is missing at the areas' edges, and the
decks look as before at the scale of the named views (the humps lie within tens of metres
of a crossing and rise by 1 to 3 m). The largest differences in the plain run (Bangkok's
canals, 19 988 pixels of 1.6 M; Osaka's west waterfront, 18 884) are a few roads and
buildings at the areas' edges, where lines now reach whole to the set's border; in the
terrain run Kamikōchi's views differ most (up to 166 672 pixels), all of it template trees
at forest edges, as the forest polygons are now simplified per tile. No view needed a
change. The three sets are kept as `data/screens/accepted/26/` (terrain),
`accepted/26/plain/` and `accepted/26/markings/`, one image per view.

Columns: time to ready in ms and pixels different from change 24's accepted image, each
plain / terrain / markings.

| View | Ready (ms) | Different pixels | Judged |
|---|---|---|---|
| bangkok-overview | 1731 / 3867 / 1764 | 3474 / 15374 / 3608 | area centred, ground over the whole extent, nothing missing at the edges |
| bangkok-river-bridges | 1527 / 3746 / 1680 | 3438 / 32706 / 3417 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-rama8-bridge | 1541 / 3746 / 1668 | 3467 / 27386 / 3534 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-elevated-rail | 1582 / 3694 / 1667 | 4517 / 21202 / 4605 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-markings | 1547 / 3680 / 1663 | 1116 / 15870 / 1143 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-expressway | 1547 / 3741 / 1670 | 11980 / 47311 / 12051 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-canals | 1572 / 3790 / 1660 | 19988 / 39849 / 20301 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| bangkok-old-town | 1546 / 3690 / 1695 | 6783 / 37154 / 6834 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-overview | 2016 / 3957 / 2108 | 2343 / 10512 / 2576 | area centred, ground over the whole extent, nothing missing at the edges |
| tokyo-palace-moats | 1947 / 3960 / 2071 | 6280 / 36384 / 6415 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-tokyo-station | 1920 / 3955 / 2062 | 3254 / 15624 / 3353 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-shuto-expressway | 1956 / 3936 / 2111 | 9273 / 15892 / 10373 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-marunouchi-towers | 1911 / 4092 / 2086 | 6273 / 25474 / 6586 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-chidorigafuchi-portal | 1902 / 4051 / 2110 | 1840 / 12050 / 1961 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-hama-rikyu-expressway | 1900 / 4155 / 2075 | 4105 / 30602 / 4190 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-palace-walls | 1908 / 4093 / 2160 | 2396 / 38130 / 2447 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-aoyama | 1918 / 4160 / 2075 | 2538 / 32217 / 2625 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-dense-houses | 1896 / 4021 / 2060 | 834 / 5717 / 855 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| tokyo-markings | 1924 / 4072 / 2129 | 284 / 1281 / 413 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-overview | 1951 / 3721 / 2157 | 2864 / 9071 / 3001 | area centred, ground over the whole extent, nothing missing at the edges |
| osaka-nakanoshima | 1955 / 3585 / 2147 | 3929 / 16517 / 4162 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-castle-moats | 1886 / 3643 / 2190 | 6149 / 46111 / 6268 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-dotonbori | 1903 / 3620 / 2066 | 1918 / 5484 / 1953 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-castle-walls | 1906 / 3558 / 2151 | 3649 / 59737 / 3652 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-minatomachi | 1862 / 3512 / 2154 | 3030 / 6635 / 3099 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-yodogawa-portal | 1859 / 3560 / 2126 | 1535 / 11127 / 1743 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-nakanoshima-line | 1881 / 3581 / 2233 | 4225 / 27992 / 4290 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-west-waterfront | 1796 / 3585 / 2205 | 18884 / 29313 / 20582 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| osaka-markings | 1812 / 3640 / 2131 | 1125 / 2350 / 1221 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| kamikochi-overview | 410 / 1837 / 400 | 240 / 28308 / 185 | area centred, ground over the whole extent, nothing missing at the edges |
| kamikochi-kappa-bridge | 391 / 1801 / 403 | 108 / 81596 / 139 | as change 24; the terrain run differs where template trees stand at forest edges (forest polygons now simplified per tile) |
| kamikochi-taisho-pond | 383 / 1768 / 394 | 198 / 166672 / 204 | as change 24; the terrain run differs where template trees stand at forest edges (forest polygons now simplified per tile) |
| kamikochi-forest-trails | 384 / 1770 / 401 | 166 / 119148 / 149 | as change 24; the terrain run differs where template trees stand at forest edges (forest polygons now simplified per tile) |
| kamikochi-streams | 395 / 1788 / 403 | 105 / 76934 / 124 | as change 24; the terrain run differs where template trees stand at forest edges (forest polygons now simplified per tile) |
| kamikochi-slope-road | 392 / 1778 / 399 | 79 / 98470 / 83 | as change 24; the terrain run differs where template trees stand at forest edges (forest polygons now simplified per tile) |
| boston-overview | 1891 / 4226 / 2276 | 2762 / 13870 / 3039 | area centred, ground over the whole extent, nothing missing at the edges |
| boston-financial-district | 1929 / 4334 / 2253 | 11862 / 24372 / 12505 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| boston-boston-common | 1907 / 4335 / 2272 | 9464 / 30773 / 10287 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| boston-charles-river | 1910 / 4223 / 2226 | 7482 / 28241 / 7841 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| boston-back-bay | 1920 / 4183 / 2318 | 4900 / 14815 / 4908 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |
| boston-markings | 1913 / 4233 / 2276 | 6008 / 22199 / 5938 | checks pass; as change 24 apart from template trees at forest edges and single road and building pixels |

## Verification (tasks 11.1 to 11.3)

11.1, on 2026-11-26 with every area fetched and baked and the 100 km set in `data/baked/`:
`ruff format --check` and `ruff check` pass, `pyright` 0 errors, `node --test
"viewer/**/*.test.mjs"` 228 passed, `pytest` 1 813 passed in 1 576.6 s (26 min 17 s), of
which the real-data seam checks take about 21 minutes (Tokyo's margins 118 s, its three
sizes 107 s, its two areas 105 s; Osaka 100, 91 and 89 s; Boston 76 to 83 s).

11.2 is postponed, as the owner decided on 2026-11-25 for every change: no Linux system is
installed for it. "Baked on Windows and on Linux" is untested.

## Not tested

- Linux: the byte check of Tokyo's set and joined file on a second system (postponed).
- Grid mode on areas across a strip border and the band both strips hold; grid strips on
  real data beyond the diamond of the seam checks.
- Areas across the 180th meridian; areas far from the test areas' latitudes.
- Joining the 100 km set and inspecting it.
- Polygon areas on real data beyond the diamond of the seam checks.
- Margins other than 3 and 6 km, chunk sizes other than 2 and 8, and tile edges other than
  500 m, 1 km and 2 km on real data; a `reach_m` other than 1 400 m on real data.
- A fetch interrupted in its streamed read.
- The stitching of neighbouring chunks (not needed, not built).
- How the humps look at every crossing: judged on the named views only.
- Drawing tile sets (change 27); terrain tiles (change 28); Rust.
