# Acceptance: 24 anchor projection

Measured on 2026-11-25 on the owner's Windows 11 machine, branch
`change/24-anchor-projection` (from `tile-map` after changes 23 and 20 were merged, at
`573016a`), Overture release `2026-11-18.0`, the terrain fetches of 2026-11-24, Edge in the
screenshot runs.

## Branch (tasks 1.1, 1.2)

The branch was made from the tip of `tile-map`, the merge of change 20 (applied after 23
by the owner's instruction that every change created so far goes into `tile-map`).
`openspec validate 24-anchor-projection --strict` passed against the main specs as 23 and
20 left them; none of this change's requirements is one 23 or 20 modified. One delta was
added: "Common columns" of `city-file-format` said `x0`, `y0` count from the south-west
corner; it now says from the system's origin. The golden dumps were taken as 23 left them
and written again below.

## Our own math (tasks 2.1 to 2.3)

`citybake.ieeemath`: `sin`, `cos`, `tan`, `atan`, `atan2`, `asin`, `exp`, `log`, `sinh`,
`cosh`, `tanh`, `asinh`, `atanh`, `norm`. Worst error against Python's `math` on 600 000
seeded inputs per function over the ranges the bake uses: 1 unit in the last place for
`sin`, `cos`, `atan`, `atan2`, `exp`, `log` and `norm`; 2 for `tan`, `asin`, `sinh`, `cosh`,
`tanh`, `asinh` and `atanh` ("Close to the system's own", tested within 4 on 10 000 inputs
each). The SHA-256 of the result bits of 100 000 seeded inputs per function, and of the
forward and inverse projection, are pinned in `tests/test_ieeemath.py` and
`tests/test_projection_tm.py` (the first half of "Pinned bits"; the inputs come from
NumPy's raw PCG64 stream, fixed across versions, and are pinned too). Departures from the
design's wording, each within its rules: the arctangent is reduced with breakpoints 0,
1/4, 1/2 and 1 (|u| ≤ 0.1875, below tan(π/12)) instead of one π/6 step, which kept it
within 1 ulp; `asin` forms 1 − x² as (1 − |x|)(1 + |x|) near ±1; the reduced argument of
sine and cosine is kept as two doubles. Besides the listed operations the module uses
`signbit`, `isfinite`, `isnan`, `isinf` and boolean masks, all exact.

## The projection (tasks 3.1 to 3.3)

`citybake.projection.TransverseMercator` (EPSG method 9807, JHS formulas, fourth order,
eight iterations for the latitude) and `AreaProjection` (the projection and the area's
extent); `LocalProjection` is gone.

The worked example of IOGP Guidance Note 7-2 (publication 373-7-2, revised September 2019,
pages 54 and 55; OSGB 1936 / British National Grid on Airy 1830): n, B, h1 to h4, h1' to
h4' and M0 match the note to every printed digit, and so do its intermediate Q, β, η0, ξ0,
ξ and η. From the note's own ξ and η the formulas give E = 577 274.984 m and
N = 69 740.492 m, and our code 577 274.98381 and 69 740.49227 (within 1 mm, as the task
asks). The note prints E = 577 274.99 and N = 69 740.50, the figures of its USGS example on
the same page, which do not follow from its JHS figures: we are 6.2 and 7.7 mm from them,
so the test holds the printed E and N within 1 cm only, with the reason in a comment. Two
other references agree with our result: Karney's series within 2e-8 m, and the Ordnance
Survey's published example (651 409.903, 313 177.270) to the millimetre. The reverse of the
printed E and N lands 0.00024" and 0.00033" from 50°30'N and 0°30'E.

"Anchor at zero": exactly (0, 0) at all six anchors. "Along the central meridian": x = 0
exactly, |y − 1 000| ≤ 1.9e-9 m. "Distances agree with the ellipsoid": 2.83e-7 to 3.03e-7
per metre over 1 000 seeded pairs per area (limit 1e-6). "Wide area": 50 km east of
Bangkok's anchor the planar distance exceeds the geodesic by 3.091 cm per km (limit 3.2);
on the meridian 250 km north below 1e-9 m per km. "Round trip": at most 3.3e-13° (limit
1e-9). Speed on 1 million points near Tokyo: forward 1.8 s, inverse 3.0 s.

## Areas (tasks 4.1 to 4.3)

The five area files and Kobe's local one hold `anchor` (the box's centre as their comment
names it) and `size_m = [10000, 10000]` ("Test areas"). pytest: "Defaults from the box",
"Anchor outside the box" (also an anchor of one number, a size of 0 and one over 50 km,
each naming the area and the field), "Unknown area", "Inverted box". The 50 km check of a
box now measures it in the transverse Mercator of its centre.

## Bake (tasks 5.1 to 5.6)

pytest: "Edge of 2.5 km" (three pieces, new vertices at thirds in degrees), "Short edges
untouched", "Densified before projecting" (a forest polygon with a 3 km edge, its new
vertices projected exactly where the degrees put them), lines kept apart when densified;
"Building on the edge", "Line leaving the area", "Extent past the fetched box" (a building
whose box centre is 2 m west of the box is kept whole when the extent reaches 6 m past,
dropped when it does not), every layer's counts adding up; "Blocks of a 10 km area"
(`block_min` [−3, −3], `blocks_x` 6, a building centred at (−4 999, 4 999) m in column −3,
row 2, index 30) and the row group order along the Morton curve from the first block; the
span and height tests on `norm` and our span lengths; "Area of Tokyo" and "Area inside its
box" on synthetic bakes (anchor, size, extent, header system, notice line; 0 m reach for a
1 km area in a 1.05 km box, 70 to 90 m for 1.2 km), and "Stats agree with the report".
Water areas and wall lengths are summed with `math.fsum`. The layer tests place their
shapes in metres from a corner through `tests/area_fixture.py`, an area projection anchored
at the box's south-west corner; boxes in those tests are now built corner by corner,
because a box straight in degrees is turned slightly in the projection (meridian
convergence), and the moat drawn in two halves is built from shared vertices.

## Formats (tasks 6.1 to 6.4, 7.1)

Both readers check `system`, `extent_m`, `block_min` and `blocks_x` and refuse a file
without them naming the field. Every golden city and terrain file was written again;
`handmade.city.parquet` holds negative coordinates (both buildings south-west of the
origin, in the block of column −1, row −1) and `full.terrain.parquet` a grid from point
(−2, −1) with narrower first blocks. The dumps were checked line by line against the old
ones: only the header lines of the place changed, plus the moved vertices of the handmade
city and the four blocks of the full terrain, whose minimum, maximum and sum I reckoned
from the grid by hand before taking the dump. Both readers give identical dumps of every
golden file. pytest: "Header read", "Conversion to degrees", "Extent of a test area"
(below, on the real bake), "Vertex at the anchor", "Vertex south-west of the anchor",
"Point on the central meridian", "Same system twice", "Grid over a 10 km box", "Last block
narrower" (columns −3 to 2, 200 and 201 points), "Files of one area", "Files of two areas",
and the damaged-file and conformance tests. The coordinate scenarios are in `tests/test_anchor_system.py`: a tree at the anchor
is stored as (0, 0), one 120.0 m west and 35.5 m south as (−1200, −355), one 1 000 m up the
meridian (`geographiclib`) as (0, 10000); 200 stored points go back to degrees through the
header's system within 1e-6°; two area files with one anchor give equal `system` objects;
and on the real bake Tokyo's city and terrain files share `system` and `extent_m` while
Osaka's terrain file names another system.

## Terrain (tasks 7.2 to 7.5)

pytest (`tests/test_terrain_grid.py`): "Point at the anchor" (the grid point at (0, 0) is
sampled at the anchor within 1e-12°: the inverse series returns it within 3e-13°, about
30 nm, not bit for bit), "Pixel position checked" (our Web Mercator against `math` within
1e-6 pixel at zoom 17 on 2 000 seeded points of Tokyo's area), the existing sampling tests, and "Area larger than its
fetch" (an area widened to 4 km after the fetch: exit with an error naming the area,
`citybake fetch-terrain` and `--force`, nothing written). The fetch's finest level is
checked for cover at every point (all levels for GSI); Mapterhorn's coarser zooms, fetched
only under absent tiles, are not. "No library function in the bake path" passes on
`citybake`, `citybake_cli.areas`, `bake`, `terrain_bake` and `terrain_fetch`, and fails on
six planted calls naming the module and line.

## Viewer (tasks 8.1 to 8.3)

`node --test`: "Camera at the anchor", "Same place as the bake" (Tokyo's box corners from
the Python projection; the JavaScript copy agrees to about 1e-9 m), "Terrain of another
area" (naming `system`; a reordered `system` object and another `box` still belong), "File
baked before the anchored system" (naming `system`), the drape on a grid that starts at
negative indices; 173 tests pass.

## Inspection, views and the measurement tool (tasks 9.1 to 9.3)

`citybake inspect --all` ran (32 s); "Castle walls found" and "Forest area of the mountain
area" pass. `tools/find_views.py` measures in the area's projection and takes the
overview's distance from `size_m` (17 678 m for every area); every landmark id stayed the
same, and `tests/test_views.py` passes. The format bench's tests pass on the new header.

## New bake (tasks 10.1, 10.2)

44 files moved to `data/baked-before/24-anchor-projection/`: the city and terrain files of
the five test areas and Kobe with their reports, notices and id files, and also the city
files of the local areas `bay-coast` and `danang`, which the new readers would refuse; both
were baked again from their fetched box (`bay-coast` is 78.7 km wide and its area file is
refused by the 50 km check, so it was baked without `--areas-dir`, as before). City bake
with `--ids` 2 min 1 s for the five areas, Kobe 11.8 s; terrain 2 min 1 s and 26.5 s.

Per area, change 23's files → this change's: city file bytes, bake seconds, row groups;
terrain file bytes, terrain bake seconds, points without data; how far the area reaches
past its fetched box (m, from the report):

| Area | City file | Bake (s) | Row groups | Terrain file | Terrain bake (s) | Points without data | Past the box |
|---|---|---|---|---|---|---|---|
| bangkok | 4 404 675 → 4 596 444 (+4.4 %) | 18.576 → 22.018 | 240 → 301 | 1 223 000 → 1 241 461 (+1.5 %) | 6.784 → 21.129 | 0 → 0 | 4.33 |
| tokyo | 5 751 951 → 5 937 009 (+3.2 %) | 30.818 → 37.052 | 251 → 313 | 2 021 368 → 2 035 577 (+0.7 %) | 9.636 → 23.059 | 118 145 → 117 988 | 6.06 |
| osaka | 6 346 711 → 6 482 229 (+2.1 %) | 28.274 → 34.527 | 262 → 302 | 1 358 860 → 1 365 020 (+0.5 %) | 7.939 → 22.473 | 882 → 780 | 0.0 |
| kamikochi | 300 234 → 331 041 (+10.3 %) | 0.545 → 1.666 | 89 → 101 | 3 921 392 → 3 928 583 (+0.2 %) | 8.105 → 21.712 | 0 → 0 | 6.28 |
| boston | 3 361 436 → 3 563 996 (+6.0 %) | 19.542 → 23.99 | 215 → 283 | 1 743 182 → 1 752 133 (+0.5 %) | 7.422 → 21.588 | 0 → 0 | 3.19 |
| kobe | 2 083 810 → 2 214 457 (+6.3 %) | 8.241 → 11.202 | 206 → 253 | 2 862 024 → 2 858 401 (-0.1 %) | 8.03 → 22.172 | 539 704 → 539 071 | 1.16 |

The city files grow by 2.1 to 10.3 %, in line with the design's emulation (1.8 to 10.1 %)
from the extra row groups of six block columns. The bake takes 20 to 30 % longer and the
terrain bake about three times as long: its 4 million points go through the inverse
projection and our Web Mercator (about 12 s of the 22). The reach past the box agrees with
the design's computation (0, 1.2, 3.2, 4.3, 6.0, 6.3 m). Every terrain bake passed its cover
check. Tokyo's header gives `extent_m` [−5000, −5000, 5000, 5000] and the anchor 139.753,
35.685 ("Extent of a test area", "Area of Tokyo"). The conformance check passes on every
file in `data/baked/`.

## Windows and Linux (tasks 11.1 to 11.4)

11.1 and 11.3 are postponed, not done: the owner decided on 2026-11-25 (`AGENTS.md`, "The
same bytes on every system") that no change installs WSL or Linux for this check; WSL is
not installed on this machine. "Baked on Windows and on Linux", "Terrain baked on Windows
and on Linux", "Water areas on two systems" and the Linux half of "Pinned bits" are
therefore untested. 11.2: `tools/compare_bakes.py` with its pytest tests (equal folders
with other run figures, one byte different, a report different beyond the run, a city file
named by its first differing dump line). 11.4: the check and the command are in
`docs/ARCHITECTURE.md` (Testing) and `AGENTS.md`.

## Pictures (tasks 12.1, 12.2)

`node viewer/tools/shoot.mjs --all --run 24/plain --compare data/screens/accepted/20/plain`,
`--all --terrain --run 24/terrain --compare data/screens/accepted/20` and `--all --markings
--run 24/markings --compare data/screens/accepted/20/markings`: 41 views each, every one
ready, not blank, the repeat shot identical, no console error. Change 20 was applied
first, so the comparisons are with its sets and over the whole picture, as its rules say.
Every view differs from its accepted image, as expected: every vertex moved. The old plane
was off from the transverse Mercator at the area corners by 1.1 m (Bangkok), 3.2 m
(Tokyo), 3.0 m (Osaka), 3.2 m (Kamikōchi) and 4.0 m (Boston), relative to the anchor
(computed); the named views' targets were recomputed in the new system; the template trees
stand on a grid counted from the anchor instead of the box's corner; and the overviews aim
at the anchor. Every picture was looked at on contact sheets against the general checks
and the areas' items: buildings, bridges, decks, ramps, tunnels, water, parks, forest and
markings are in place, nothing is missing at the areas' edges, and each overview shows
its area centred with the ground over the whole extent ("Ground under the whole area").
No view needed a change. The three sets are kept as `data/screens/accepted/24/` (terrain),
`accepted/24/plain/` and `accepted/24/markings/`, one image per view.

Columns: time to ready in ms and pixels different from change 20's accepted image, each
plain / terrain / markings.

| View | Ready (ms) | Different pixels | Judged |
|---|---|---|---|
| bangkok-overview | 1722 / 3921 / 1861 | 190706 / 231738 / 192211 | area centred under the camera; ground over the extent; nothing missing |
| bangkok-river-bridges | 1637 / 3817 / 1784 | 106161 / 319022 / 108792 | as change 20 apart from the shift; checks pass |
| bangkok-rama8-bridge | 1643 / 3881 / 1721 | 128208 / 340302 / 129815 | as change 20 apart from the shift; checks pass |
| bangkok-elevated-rail | 1652 / 3780 / 1779 | 109484 / 234465 / 113584 | as change 20 apart from the shift; checks pass |
| bangkok-markings | 1630 / 3821 / 1747 | 69934 / 156786 / 72354 | as change 20 apart from the shift; checks pass |
| bangkok-expressway | 1630 / 3822 / 1734 | 114569 / 388549 / 119229 | as change 20 apart from the shift; checks pass |
| bangkok-canals | 1622 / 3842 / 1712 | 125430 / 311747 / 129675 | as change 20 apart from the shift; checks pass |
| bangkok-old-town | 1607 / 3843 / 1747 | 126340 / 350638 / 130077 | as change 20 apart from the shift; checks pass |
| tokyo-overview | 1801 / 3905 / 2015 | 265985 / 296635 / 266807 | area centred under the camera; ground over the extent; nothing missing |
| tokyo-palace-moats | 1778 / 3939 / 1954 | 175292 / 666620 / 184697 | as change 20 apart from the shift; checks pass |
| tokyo-tokyo-station | 1772 / 3947 / 1965 | 92205 / 331176 / 94847 | as change 20 apart from the shift; checks pass |
| tokyo-shuto-expressway | 1834 / 3872 / 2002 | 139165 / 291827 / 155257 | as change 20 apart from the shift; checks pass |
| tokyo-marunouchi-towers | 1771 / 3956 / 1972 | 135532 / 445672 / 138931 | as change 20 apart from the shift; checks pass |
| tokyo-chidorigafuchi-portal | 1755 / 4039 / 1991 | 133809 / 808940 / 137223 | as change 20 apart from the shift; checks pass |
| tokyo-hama-rikyu-expressway | 1746 / 4014 / 1977 | 79951 / 449950 / 83874 | as change 20 apart from the shift; checks pass |
| tokyo-palace-walls | 1835 / 3959 / 1953 | 160944 / 1269435 / 163479 | as change 20 apart from the shift; checks pass |
| tokyo-aoyama | 1844 / 3966 / 1986 | 222723 / 618609 / 230969 | as change 20 apart from the shift; checks pass |
| tokyo-dense-houses | 1841 / 4048 / 1954 | 96429 / 321859 / 97850 | as change 20 apart from the shift; checks pass |
| tokyo-markings | 1881 / 3885 / 1953 | 70542 / 163152 / 84777 | as change 20 apart from the shift; checks pass |
| osaka-overview | 1964 / 3639 / 2185 | 276376 / 295868 / 277424 | area centred under the camera; ground over the extent; nothing missing |
| osaka-nakanoshima | 1913 / 3614 / 2126 | 214750 / 357489 / 224482 | as change 20 apart from the shift; checks pass |
| osaka-castle-moats | 1949 / 3590 / 2172 | 203395 / 708728 / 218847 | as change 20 apart from the shift; checks pass |
| osaka-dotonbori | 1913 / 3665 / 2148 | 198298 / 380484 / 207695 | as change 20 apart from the shift; checks pass |
| osaka-castle-walls | 1953 / 3578 / 2205 | 193601 / 976098 / 195963 | as change 20 apart from the shift; checks pass |
| osaka-minatomachi | 1921 / 3638 / 2172 | 136578 / 210039 / 141258 | as change 20 apart from the shift; checks pass |
| osaka-yodogawa-portal | 1922 / 3671 / 2150 | 135545 / 391707 / 148053 | as change 20 apart from the shift; checks pass |
| osaka-nakanoshima-line | 1964 / 3624 / 2197 | 157012 / 493162 / 165822 | as change 20 apart from the shift; checks pass |
| osaka-west-waterfront | 1921 / 3562 / 2221 | 495953 / 610386 / 507076 | as change 20 apart from the shift; checks pass |
| osaka-markings | 1928 / 3648 / 2193 | 159746 / 316392 / 163724 | as change 20 apart from the shift; checks pass |
| kamikochi-overview | 402 / 1896 / 408 | 121525 / 332238 / 121581 | area centred under the camera; ground over the extent; nothing missing |
| kamikochi-kappa-bridge | 402 / 1862 / 395 | 298812 / 1375151 / 298820 | as change 20 apart from the shift; checks pass |
| kamikochi-taisho-pond | 403 / 1864 / 394 | 344950 / 1379175 / 347596 | as change 20 apart from the shift; checks pass |
| kamikochi-forest-trails | 389 / 1858 / 398 | 320482 / 1328331 / 320509 | as change 20 apart from the shift; checks pass |
| kamikochi-streams | 385 / 1852 / 403 | 345096 / 1247425 / 345103 | as change 20 apart from the shift; checks pass |
| kamikochi-slope-road | 404 / 1861 / 402 | 316689 / 1339365 / 319243 | as change 20 apart from the shift; checks pass |
| boston-overview | 1878 / 4268 / 2250 | 212437 / 247382 / 215370 | area centred under the camera; ground over the extent; nothing missing |
| boston-financial-district | 1898 / 4323 / 2256 | 83402 / 269067 / 101834 | as change 20 apart from the shift; checks pass |
| boston-boston-common | 1893 / 4263 / 2259 | 87185 / 210944 / 98451 | as change 20 apart from the shift; checks pass |
| boston-charles-river | 1924 / 4281 / 2345 | 101488 / 234630 / 117190 | as change 20 apart from the shift; checks pass |
| boston-back-bay | 1932 / 4248 / 2264 | 146468 / 227283 / 170102 | as change 20 apart from the shift; checks pass |
| boston-markings | 1879 / 4180 / 2240 | 242083 / 378801 / 258426 | as change 20 apart from the shift; checks pass |

## Checks (task 13.1)

- `ruff format --check`: 338 files already formatted, exit 0.
- `ruff check`: all checks passed, exit 0.
- `pyright`: 0 errors, 0 warnings, exit 0 (after typing fixes in `pipeline.py`,
  `inspect_data.py` and `citymap/schema.py`).
- `pytest`: 754 passed, exit 0.
- `node --test "viewer/**/*.test.mjs"`: 173 tests, 173 passed, exit 0.

## Not tested (task 13.2)

- Linux, and so the same bytes on a second system: postponed by the owner (above).
- Systems other than this Windows machine; CPUs other than this machine's.
- GEOS on another system (simplify, intersection, union, repair are not ours).
- Areas wider than 50 km, which are still refused (`bay-coast` was baked without its area
  file, as before).
- Areas far from the equator beyond Boston's latitude, in real data.
- Features lying wholly in the strip of up to 6.3 m past a fetched box (not fetched).
- Local areas other than Kobe with their own anchor (`bay-coast` and `danang` were baked
  with the anchor and size their box gives).
- Anchors at the poles (the general formula for M0 is used there).
- The interactive page in a visible window; only the screenshot mode and the in-app
  browser's hidden pane.
