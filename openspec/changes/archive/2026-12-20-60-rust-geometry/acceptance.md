# Acceptance

## 1.1 Branch

| Check | Result |
| --- | --- |
| Branch | `change/60-rust-geometry` from `feature/python-to-rust` |
| `git log -1` | `dbe224a`, the merge of `change/58-remove-python` |
| `git status` | only `openspec/changes/60-rust-geometry/` untracked |

## 2.1 The crates, read and probed

Fetch: `geo` 0.33.1 was in the local registry, its dependencies were not (an offline
resolution stopped at `float_next_after`); the owner allowed one fetch from crates.io. One
build without `--offline` or `--locked` added them.

| Check | Result |
| --- | --- |
| Packages added to `Cargo.lock` | 20: `approx` 0.5.1, `float_next_after` 2.0.0, `geo` 0.33.1, `geo-types` 0.7.21, `hash32` 0.3.1, `heapless` 0.8.0, `i_float` 1.16.0, `i_key_sort` 0.10.3, `i_overlay` 4.5.2, `i_shape` 1.18.0, `i_tree` 0.18.0, `rand` 0.10.5, `rand_core` 0.10.1, `rand_pcg` 0.10.3, `robust` 1.2.0, `rstar` 0.12.2, `sif-itree` 0.4.1, `stable_deref_trait` 1.2.1, `thiserror` 2.0.21, `thiserror-impl` 2.0.21 |
| `git diff Cargo.lock` | 185 lines added, 0 removed: no locked version changed |
| `i_overlay` versions in the build | one, 4.5.2, the one `geo` 0.33.1 asks for (`>=4.5.1, <4.6.0`); declared `~4.5.1` beside `geo = "=0.33.1"` |
| Features | both with default features off: no `rayon` in `i_overlay`, no `earcut` or `spade` in `geo` |

Read (sources in the registry):

| Item | What it says |
| --- | --- |
| `i_overlay::core::overlay::Overlay` | integer contours (`IntPoint`, `i32`), subject and clip, `overlay(OverlayRule, FillRule)`; output shells counter-clockwise, holes clockwise, contours not closed |
| Fill rules | `EvenOdd`, `NonZero`, `Positive`, `Negative`, applied to subject and clip apart |
| Range | crossings computed in `i64` and a 128-bit product (`split/cross_solver.rs`), valid for every coordinate below 2^30 in magnitude; the bake's coordinates are below 2^29 |
| Snapping | a crossing is rounded to the nearest unit and snapped to an edge end within a radius of 1 unit (squared distance 1, doubled each loop at the default precision) |
| `IntOverlayOptions::ogc()` | OGC-valid output, the options `geo`'s `BooleanOps` use |
| `geo` `Relate` | DE-9IM matrix, `IntersectionMatrix::matches("T********")`; `PreparedGeometry` caches one side |
| `geo` `Covers` | by `Relate` for polygons |
| `geo` `Buffer` | `BufferStyle` with `LineJoin::Round(angle)` and `LineCap::Round(angle)`, angle in radians a step: 8 segments a quarter is π/16 |
| `geo` `Simplify` | Douglas–Peucker, the farthest point kept when farther than the tolerance (ties: the last); `SimplifyIdx` gives the kept indices; a polygon ring keeps at least 4 coordinates and may come out invalid |
| `geo` `Validation` | checks ring self-intersection by testing every pair of edges, and lets a ring touching itself at a vertex or a spike pass |

Probed by `devkit/tests/geometry.rs` (`cargo test --release -p citybake-devkit --test
geometry`: 6 of 6 passed):

| Probe | Result |
| --- | --- |
| Bowtie ring, twice its area | non-zero 100, even-odd 100, positive 50 (one lobe) |
| Two overlapping squares of 10 offset by 5, twice the area | non-zero 350 (union), even-odd 300 (overlap left out) |
| Bowtie minus a hole as the clip, non-zero | both lobes kept, the hole cut: twice the area 96 |
| Bowtie and a square as one subject, non-zero | 150: the clockwise lobe cancels the square's turn, so shells of a repair are filled one by one before their union |
| Output orientation | every shell counter-clockwise, every hole clockwise |
| Square of ±(2^29 − 1) with a quarter, union | exact area, no overflow |
| Triangle with edges crossing a quarter at points between units | area within 8 units times the edge of the exact one; every coordinate within ±(2^29 − 1) |
| Two squares sharing an edge, union | one ring of 4 points: the collinear points merged |
| Two squares touching at a corner, union | two polygons |
| Ring with a spike and a repeated point | same output as the plain square |
| `Relate` `T********` with a square | a polygon on its edge: no; a sliver over it: yes; a polygon holding it: yes; a line through its interior: yes; a line along its edge: no |
| `Covers` | a polygon covers a box on its edge, not one that sticks out |
| `Buffer` of a 10 m square by 5 m, π/16 a step | one polygon, area within 0.5 m² of 100 + 200 + the 32-gon of radius 5; 36 to 40 points |
| `Buffer` of a line of 10 m | area within 0.5 m² of 100 + the 32-gon |
| `SimplifyIdx` of a line, tolerance 1 | indices 0, 1, 2, 4 |
| `Simplify` of a thin polygon, tolerance 1 | at least 4 coordinates kept |

## 2.2 Tile test, area and world predicates

`grid.rs`: a tile counts when an edge of the part rounded to units enters the open square
or the square's centre lies inside the part by parity, in integers; the strip cut keeps the
outline's points (a ring that crosses each meridian at most twice is cut edge by edge, any
other by an overlay). `areas.rs`: validity and area of the outline on `planar`. `world.rs`:
the cells by the edges that meet each widened box and the centres inside, the excluded
countries' cover by the edges that enter the open box, the bare-land test by an overlay of
the land and the mask cut to the box.

| Check | Command | Result |
| --- | --- | --- |
| Outline and world cases | `CITYBAKE_CASE=outline-sliver,outline-line,world-forward,world-reverse,world-joint cargo test --release -p citybake-devkit --test bake_cases` | 5 of 5 equal to their recorded files: `outline-sliver` strip 8 alone, `outline-line` tile `9/-39_5207`, the three worlds the same six tiles |
| Outline of 1 000 km across strips 8, 9, 10 | `--test numbers outline_across_strips` | 8 964, 80 530 and 8 964 tiles, as recorded |
| Outline that meets no tile | `--test stops point_without_tile` | the stop as recorded |

## 2.3 Clipping, repair, union and difference on the unit grid, simplification

`geometry.rs`: a polygon's part in a tile is its clipped shell filled under the non-zero
rule less its clipped holes, one integer overlay; a feature's parts and then a kind's
features are merged by integer unions; Douglas–Peucker of rings through `SimplifyIdx`.
`raw.rs`: shapes read from well-known binary by `planar`; an invalid polygon of an area
layer repaired as shells under the non-zero rule less holes; a simplified building or
infrastructure polygon left invalid is repaired as a buffer of zero distance would, keeping
the loop that turns the shell's way. `join.rs`: pieces merged by an integer union. The
check that every written polygon is valid with an area is now part of `bake_cases`
(`polygons_valid`).

| Run | Result |
| --- | --- |
| Every case, first run (`--test bake_cases`) | all 46 bake; 22 differ; `bowtie` lost its building (dropped as invalid): the simplified bowtie, repaired under the non-zero rule, gave two loops, a split building part, so the building fell back to its outline, which is invalid |
| Fix | the simplified polygon repaired as a buffer of zero distance repairs it (`planar::repair_turned`): the loop turning the shell's way is kept, as GEOS's simplifier kept it; `bowtie` writes its 2 buildings again |
| Every case, second run | all 46 bake; 22 differ from their recorded files (below); the 24 that do not differ pass the polygon check |

The cases whose outputs change, with the first file that differs:

| Case | First file that differs |
| --- | --- |
| `point-500`, `point-1000`, `point-2000` | `joined/synthetic.city.parquet` |
| `grid` | `grid/139/20_3952.city.parquet` |
| `graph-infrastructure` | `synthetic.city.parquet` |
| `infra` | `infra/report.json`: `sizes.bytes_per_km2` 7791.7 → 7791.6 |
| `bowtie` | `bowtie/report.json`: `sizes.bytes_per_building` 460 → 458 |
| `join-equal-distance`, `join-part-without-area` | `fold.city.parquet` |
| `terrain-join` | `joined.city.parquet` |
| `terrain-city` | `grid/139/228_39503.city.parquet` |
| `world-forward`, `world-joint`, `world-reverse` | `grid/135/-19_3874.city.parquet` |
| `extras-base`, `extras-all`, `extras-street_names`, `extras-places`, `extras-roof_shape`, `extras-facade_material`, `extras-num_floors` | `demo/report.json`: `sizes.bytes_per_km2` 10247.8 → 10247.5 |
| `situations` | `s-layers.city.parquet` |

The polygon check of these 22 cases runs when they are recorded again (3.1), since a case
that differs stops before its checks. It ran there: every case passes it (every polygon
written in the 46 cases' city files valid, every ring with an area).

## 2.4 Deck crossings

`network.rs`: two edges meet where `geo::line_intersection` puts them; edges along one line
at the end of their shared stretch that comes first along the deck.

| Check | Result |
| --- | --- |
| `CITYBAKE_CASE=along,hump,light,lowbridge,parts,stretch,links,loop,situations --test bake_cases` | 8 of 9 equal to their recorded files: `along` (the road drawn on a railway) 7.5 m at an end of the shared stretch, `hump` 7.5 m at the top |
| `situations`, every file against its recorded hash | 277 of 289 equal; the 12 that differ are those of `s-layers` and `s-tiles`, their area layers alone (sizes of green, land use and water areas, from 2.3); no segment file and no segment figure differs |

## 2.5 Report figures and optional fields

`figures.rs` (the inspection): shapes from hexadecimal well-known binary, repairs, cuts to
the box, unions and intersections by floating-point overlays, line lengths cut by
`BooleanOps::clip`, the 5 m buffer with round joins and caps of π/16 a step. `report.rs`:
forest over park or grass by one integer intersection of the two kinds' rings on the unit
grid. `extras.rs`: place points from well-known binary.

| Check | Result |
| --- | --- |
| `--test network inspect` | passed |
| `citybake inspect kamikochi` against the inspection file an earlier build on GEOS left (kept and put back) | every geometry figure equal: water and physical water, forest, the land cover levels and their overlap, park and grass, the box, barriers' lengths in the box, walls along moats (5 m buffer), parking, bridge outlines, castles; differing only in the tool's name, the order of tied query counts and the connector measures at 1e-10, none of them geometry of this change |
| The bake reports of all 46 cases, before and after (recorded again in 3.1) | they differ only in `sizes`: the bytes of the changed files and the bytes and vertices of the layers whose polygons the overlays changed (buildings in `bowtie`; water, green and land use areas elsewhere); no count, drop reason, polygon figure (`kept_unsimplified`, `dropped_invalid`, `kinds_unmerged`, `repaired_before_merge`, `forest_over_park_or_grass_km2`), area figure or segment figure changes |

## 2.6 GEOS removed

Removed: the `geos` crate (`Cargo.toml`; `Cargo.lock` loses `geos` 11.3.1 and `geos-sys`
2.0.10), the Shapely wheel download of `tools/get-native-deps.ps1`, the GEOS path and import
library of `tools/native-env.ps1`, the GEOS files, their licence folder and the reader
package's GEOS guard of `tools/package-native.ps1`, GEOS in `licences.toml` and
`THIRD-PARTY-NOTICES.md`. The staging script found no licence file in the published
tarballs of `geo`, `i_overlay`, `i_key_sort` and `rstar` and stopped; it now takes `geo`'s
from `geo-types` (same repository), `i_key_sort`'s MIT text from `i_float` (same author and
organisation), and the Apache-2.0 text for `i_overlay` and `rstar` (both offered under MIT
or Apache-2.0).

| Check | Result |
| --- | --- |
| `Cargo.lock` against the base | `geos`, `geos-sys` removed; the 20 packages of 2.1 added; no locked version changed |
| `tools/package-native.ps1` into a fresh `dist/citybake` | staged; no file named `geos*`; library files: `arrow.dll`, `parquet.dll`, `duckdb.dll`, `citybake_native.dll`, `msvcp140-0fa7eb79….dll`, `msvcp140_atomic_wait-aa4e4b3f….dll` |
| `dumpbin /dependents` of `citybake.exe` and `citybake_native.dll` | DuckDB (`duckdb.dll`), Arrow (`arrow.dll`), Parquet (`parquet.dll`), the Microsoft runtime (`MSVCP140`, `VCRUNTIME140`, `VCRUNTIME140_1`, `api-ms-win-crt-*`) and Windows (`kernel32`, `ntdll`, `secur32`, `crypt32`, `ws2_32`, `bcryptprimitives`, `Normaliz`, `api-ms-win-core-synch`); nothing else |
| `client/Cargo.lock` (the desktop client's own lock) | not updated: Cargo cannot resolve it offline here, since it locks `tao` 0.38.0, which the local registry lacks; it still names `geos` and lacks `geo` |

## 3.1 Expected outputs recorded again

`CITYBAKE_RECORD=1 cargo test --release -p citybake-devkit --test bake_cases`: all 46 cases
bake and pass their checks (the polygon check included); 22 files of `testdata/expected/`
change, the 22 cases of 2.3. Their reports change only in `sizes` (2.5).

| Case | Files changed | Why |
| --- | --- | --- |
| `point-500`, `point-1000`, `point-2000` | 9, 8, 6 city files | the join merges the water (and in `point-500` the green) pieces of the tiles' shared borders by an integer union, which leaves out the collinear points where the pieces met: water 8 → 4 vertices, green 6 → 4 |
| `terrain-join` | 1 city file | the same join: water 8 → 4 vertices |
| `join-equal-distance`, `join-part-without-area` | 2 city files each | the same join: green 6 → 4 vertices |
| `grid` | 6 city files | the tiles' green and land use pieces from the integer overlay: one collinear point fewer each (6 → 5) |
| `graph-infrastructure` | 7 city files | water areas from the integer overlay: 8 → 4 vertices |
| `situations` | 12 city files (`s-layers`, `s-tiles`) | the area layers alone (green 28 → 24, land use 156 → 152, water 56 → 50 and 69 → 64 vertices in `s-layers`; green 12 → 10 and water 15 → 11 in `s-tiles`); no segment file changes |
| `world-forward`, `world-joint`, `world-reverse` | 1 city file each | the area pieces of one tile come out of the integer overlay with their rings started at other points, the same vertices |
| `terrain-city`, `infra` | 21 and 6 city files | the same: water and green areas with the same vertex counts in another order |
| `extras-base` | 4 city files | the demo area's polygon rows (the same vertex counts, another order) |
| `extras-all`, `extras-facade_material`, `extras-num_floors`, `extras-places`, `extras-roof_shape`, `extras-street_names` | 4 city files and 4 extras files each | the city files as in `extras-base`; an extras file names its city file's row groups in its header, so it follows them |
| `bowtie` | 1 city file | the building whose outline crosses itself keeps one loop, repaired as a buffer of zero distance would repair the simplified polygon: its bytes 460 → 458 a building |

## 3.2 Documents

| Document | What changed |
| --- | --- |
| `docs/native.md` | the downloads and the environment without GEOS, the six DLLs, the four crates without a licence file, repair and union on `geo` and `i_overlay`, deck crossings by `line_intersection`, the simplified building's repair, the tile test in integers, the strip cut, the polygon check of `bake_cases`, the `geometry` test |
| `docs/geometry.md` | decode, repair (non-zero shells less holes; what valid means), simplification (`SimplifyIdx`, the repair as a buffer of zero distance), ring validation |
| `docs/tiles.md` | the cut point without the GEOS comparison; the areas' clip, holes and merge on the integer overlay, collinear vertices left out |
| `docs/join.md` | the join's union on the unit grid |
| `docs/bake-layers.md` | the water layer's repair and merge, the segments' index |
| `docs/ARCHITECTURE.md`, `docs/packages.md` | the native crate's dependencies, the `planar` module, the licence rule with no exception |
| `docs/configuration.md`, `docs/data-layout.md`, `docs/fetch.md`, `docs/reports.md` | the install, the polygon check of an area file, the inspection's measures, reproducibility |
| `AGENTS.md` | no copyleft dependency, with no exception |

The reports under `docs/reports/` name GEOS as part of the setups they measured and stay
as they are.

## 4.1 The five test areas baked again

Baked as the bakes before this change (the final bakes of change 57; change 58 changed no
map file): point, grid and grid48 (the fetches of change 48 split by provider), with their
terrain and joins; compared per area, mode and layer (the kinds summed) on the tiles whose
city files differ, decoded with `citybake dump`; the features that appear or vanish by id
over all the area's files. Every tile differs. No line or point layer changes: segments,
water lines, walls, trees and the point layers keep their features, vertices and lengths.
The rows are every layer that changes (area in m²).

| Area | Mode | Tiles differ | Layer | Features | Vertices | Area change | Appear | Vanish |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| bangkok | point | 100 of 100 | buildings | 191791 → 191791 | 867494 → 869042 | 155.4 (0.000 %) | 0 | 0 |
| bangkok | point | 100 of 100 | green_areas | 1503 → 1503 | 9786 → 9819 | 1244.3 (0.019 %) | 0 | 0 |
| bangkok | point | 100 of 100 | land_use | 5978 → 6015 | 43977 → 43775 | 821.7 (0.001 %) | 34 | 0 |
| bangkok | point | 100 of 100 | water_areas | 940 → 942 | 13010 → 13014 | -287.4 (-0.005 %) | 0 | 0 |
| bangkok | grid | 121 of 121 | buildings | 230292 → 230292 | 1038120 → 1039835 | 232.5 (0.001 %) | 0 | 0 |
| bangkok | grid | 121 of 121 | green_areas | 1638 → 1638 | 10746 → 10763 | 1750.1 (0.023 %) | 0 | 0 |
| bangkok | grid | 121 of 121 | land_use | 6584 → 6624 | 48923 → 48615 | 363.2 (0.000 %) | 33 | 0 |
| bangkok | grid | 121 of 121 | water_areas | 1031 → 1032 | 14209 → 14184 | 78.5 (0.001 %) | 0 | 0 |
| bangkok | grid48 | 121 of 121 | (all four layers) | as grid | as grid | as grid | as grid | as grid |
| bangkok | grid48 joined | 1 of 1 | buildings | 230292 → 230292 | 1038120 → 1039835 | 232.5 (0.001 %) | 0 | 0 |
| bangkok | grid48 joined | 1 of 1 | green_areas | 1424 → 1424 | 10306 → 10316 | 1750.1 (0.023 %) | 0 | 0 |
| bangkok | grid48 joined | 1 of 1 | land_use | 5458 → 5497 | 45722 → 46152 | 375.7 (0.000 %) | 38 | 0 |
| bangkok | grid48 joined | 1 of 1 | water_areas | 880 → 879 | 13886 → 13840 | 72.0 (0.001 %) | 1 | 2 |
| boston | point | 100 of 100 | buildings | 73287 → 73287 | 426160 → 428102 | 205.6 (0.001 %) | 0 | 0 |
| boston | point | 100 of 100 | green_areas | 3314 → 3313 | 23215 → 23361 | 949.0 (0.006 %) | 0 | 0 |
| boston | point | 100 of 100 | land_use | 6265 → 6265 | 48331 → 48345 | 1719.4 (0.004 %) | 0 | 0 |
| boston | point | 100 of 100 | water_areas | 204 → 204 | 5427 → 5417 | 72.6 (0.000 %) | 0 | 0 |
| boston | grid | 121 of 121 | buildings | 87484 → 87484 | 506370 → 508420 | 204.5 (0.001 %) | 0 | 0 |
| boston | grid | 121 of 121 | green_areas | 3517 → 3517 | 25837 → 26052 | 994.8 (0.005 %) | 1 | 0 |
| boston | grid | 121 of 121 | land_use | 7148 → 7150 | 57912 → 57982 | 4140.6 (0.009 %) | 1 | 0 |
| boston | grid | 121 of 121 | water_areas | 256 → 256 | 6870 → 6867 | 76.9 (0.000 %) | 0 | 0 |
| boston | grid48 | 121 of 121 | (all four layers) | as grid | as grid | as grid | as grid | as grid |
| boston | grid48 joined | 1 of 1 | buildings | 87484 → 87484 | 506370 → 508420 | 204.5 (0.001 %) | 0 | 0 |
| boston | grid48 joined | 1 of 1 | green_areas | 3103 → 3103 | 24971 → 25189 | 994.8 (0.005 %) | 1 | 0 |
| boston | grid48 joined | 1 of 1 | land_use | 6110 → 6112 | 55510 → 55765 | 4140.6 (0.009 %) | 1 | 0 |
| boston | grid48 joined | 1 of 1 | water_areas | 143 → 143 | 6590 → 6592 | 76.9 (0.000 %) | 0 | 0 |
| kamikochi | point | 100 of 100 | buildings | 62 → 62 | 491 → 496 | 0.9 (0.003 %) | 0 | 0 |
| kamikochi | point | 100 of 100 | green_areas | 162 → 162 | 2004 → 2004 | -23.9 (-0.000 %) | 0 | 0 |
| kamikochi | point | 100 of 100 | land_use | 171 → 171 | 2437 → 2427 | -42.0 (-0.000 %) | 0 | 0 |
| kamikochi | point | 100 of 100 | water_areas | 14 → 14 | 241 → 241 | -4.4 (-0.004 %) | 0 | 0 |
| kamikochi | point joined | 1 of 1 | buildings | 62 → 62 | 491 → 496 | 0.9 (0.003 %) | 0 | 0 |
| kamikochi | point joined | 1 of 1 | green_areas | 28 → 28 | 1594 → 1560 | -23.9 (-0.000 %) | 0 | 0 |
| kamikochi | point joined | 1 of 1 | land_use | 53 → 53 | 2147 → 2146 | -42.0 (-0.000 %) | 0 | 0 |
| kamikochi | point joined | 1 of 1 | water_areas | 10 → 10 | 233 → 233 | -4.4 (-0.004 %) | 0 | 0 |
| kamikochi | grid | 121 of 121 | buildings | 75 → 75 | 577 → 582 | 1.6 (0.005 %) | 0 | 0 |
| kamikochi | grid | 121 of 121 | green_areas | 191 → 191 | 2338 → 2335 | -206.3 (-0.000 %) | 0 | 0 |
| kamikochi | grid | 121 of 121 | land_use | 178 → 178 | 2624 → 2609 | -125.3 (-0.001 %) | 0 | 0 |
| kamikochi | grid | 121 of 121 | water_areas | 15 → 15 | 262 → 264 | -0.3 (-0.000 %) | 0 | 0 |
| kamikochi | grid48 | 242 of 242 | (all four layers) | twice grid | twice grid | twice grid | 0 | 0 |
| kamikochi | grid48 joined | 1 of 1 | buildings | 75 → 75 | 577 → 582 | 1.6 (0.005 %) | 0 | 0 |
| kamikochi | grid48 joined | 1 of 1 | green_areas | 28 → 28 | 1826 → 1783 | -206.3 (-0.000 %) | 0 | 0 |
| kamikochi | grid48 joined | 1 of 1 | land_use | 60 → 60 | 2322 → 2323 | -125.3 (-0.001 %) | 0 | 0 |
| kamikochi | grid48 joined | 1 of 1 | water_areas | 14 → 14 | 260 → 262 | -0.3 (-0.000 %) | 0 | 0 |
| osaka | point | 100 of 100 | buildings | 274233 → 274233 | 1355304 → 1357711 | 279.0 (0.001 %) | 0 | 0 |
| osaka | point | 100 of 100 | green_areas | 2179 → 2179 | 13669 → 13595 | 458.3 (0.007 %) | 0 | 0 |
| osaka | point | 100 of 100 | land_use | 11762 → 11762 | 61290 → 61276 | -968.7 (-0.006 %) | 0 | 0 |
| osaka | point | 100 of 100 | water_areas | 571 → 571 | 5949 → 5931 | 56.8 (0.001 %) | 0 | 0 |
| osaka | grid | 121 of 121 | buildings | 336916 → 336916 | 1649237 → 1652216 | 230.9 (0.001 %) | 0 | 0 |
| osaka | grid | 121 of 121 | green_areas | 2348 → 2348 | 14643 → 14603 | 180.4 (0.002 %) | 0 | 0 |
| osaka | grid | 121 of 121 | land_use | 14354 → 14356 | 74142 → 74066 | -1808.1 (-0.009 %) | 2 | 0 |
| osaka | grid | 121 of 121 | water_areas | 652 → 652 | 7146 → 7121 | 75.1 (0.001 %) | 0 | 0 |
| osaka | grid48 | 242 of 242 | (all four layers) | twice grid | twice grid | twice grid | 2 | 0 |
| osaka | grid48 joined | 1 of 1 | buildings | 336916 → 336916 | 1649237 → 1652216 | 230.9 (0.001 %) | 0 | 0 |
| osaka | grid48 joined | 1 of 1 | green_areas | 2125 → 2125 | 14171 → 14131 | 180.4 (0.002 %) | 0 | 0 |
| osaka | grid48 joined | 1 of 1 | land_use | 13523 → 13525 | 72391 → 72309 | -1809.5 (-0.009 %) | 2 | 0 |
| osaka | grid48 joined | 1 of 1 | water_areas | 528 → 528 | 6852 → 6835 | 75.1 (0.001 %) | 0 | 0 |
| tokyo | point | 100 of 100 | buildings | 221782 → 221782 | 1106289 → 1108808 | 332.0 (0.001 %) | 0 | 0 |
| tokyo | point | 100 of 100 | green_areas | 1802 → 1804 | 12018 → 11938 | -1331.5 (-0.012 %) | 2 | 0 |
| tokyo | point | 100 of 100 | land_use | 9036 → 9039 | 57388 → 57941 | -1100.2 (-0.006 %) | 3 | 0 |
| tokyo | point | 100 of 100 | water_areas | 515 → 517 | 8435 → 8443 | -192.6 (-0.003 %) | 0 | 0 |
| tokyo | grid | 121 of 121 | buildings | 272604 → 272604 | 1380029 → 1383039 | 406.9 (0.001 %) | 0 | 0 |
| tokyo | grid | 121 of 121 | green_areas | 2151 → 2151 | 14433 → 14401 | 10.2 (0.000 %) | 0 | 0 |
| tokyo | grid | 121 of 121 | land_use | 10655 → 10660 | 66327 → 66997 | -1231.9 (-0.006 %) | 4 | 0 |
| tokyo | grid | 121 of 121 | water_areas | 583 → 586 | 10320 → 10046 | -202.2 (-0.002 %) | 1 | 0 |
| tokyo | grid48 | 242 of 242 | (all four layers) | twice grid | twice grid | twice grid | as grid | 0 |
| tokyo | grid48 joined | 1 of 1 | buildings | 272604 → 272604 | 1380029 → 1383039 | 406.9 (0.001 %) | 0 | 0 |
| tokyo | grid48 joined | 1 of 1 | green_areas | 1898 → 1898 | 13877 → 13852 | 10.2 (0.000 %) | 0 | 0 |
| tokyo | grid48 joined | 1 of 1 | land_use | 9858 → 9862 | 64611 → 65307 | -1231.9 (-0.006 %) | 4 | 0 |
| tokyo | grid48 joined | 1 of 1 | water_areas | 457 → 458 | 9999 → 9738 | -202.4 (-0.002 %) | 2 | 0 |

"As grid": the same numbers as the grid row (Bangkok and Boston take one provider). "Twice
grid": both providers' folders hold the same tiles, so every number is twice the grid row's.

What the kinds show, and why:

- Buildings: +0.1 to +0.2 % vertices in every area, the same count and area within 0.005 %;
  most likely because `geo`'s Douglas–Peucker always keeps a ring's first vertex, which
  GEOS's simplifier of rings could drop (read, not measured building by building).
- Area layers: vertices fall where merged pieces met along straight edges (a land use
  polygon over a whole Bangkok tile: 51 → 4 vertices) and rise or fall a little where a tile
  simplifies a ring from another first vertex; areas move by 0.000 to 0.023 % a layer.
- More land use, green and water polygons (Bangkok land use +37 in point mode, +22 holes):
  the integer union cuts a polygon where its parts meet at a point or across a neck under a
  unit wide, where GEOS kept one polygon; the parts keep the area (in Bangkok's tile 2_-4,
  which gains 8 land use polygons, a polygon of 4 075.7 m² before matches two of 3 244.7 and
  829.7 m² after). The features that appear are those parts, under their own id; a
  feature vanishes only in Bangkok's grid48 joined water (2 ids), merged there under another
  id.
- The largest change of one kind: one Tokyo land use polygon of kind 22, 4 → 3 vertices and
  +21.5 m² (+92 %): a ring of about 23 m² simplified with the 2 m tolerance from another
  first vertex.

The bakes' times (this machine; the bakes before ran beside a `cargo test` of change 57,
so their times are high, and the terrain steps, which this change does not touch, are 12
to 38 % faster too):

| Step | Before s | After s |
| --- | --- | --- |
| point bake | 28.8 | 15.4 |
| point terrain | 63.9 | 45.2 |
| point join kamikochi | 4.3 | 3.4 |
| grid bake | 25.1 | 17.9 |
| grid terrain (stops at Boston's terrain fetch, before and after) | 17.2 | 15.2 |
| grid48 bake (Bangkok, Boston) | 24.7 | 17.7 |
| grid48 terrain (Bangkok, Boston) | 25.5 | 21.1 |
| grid48 bake (Kamikōchi, Osaka, Tokyo) | 16.4 | 10.6 |
| grid48 terrain (Kamikōchi, Osaka, Tokyo) | 53.9 | 33.4 |
| grid48 joins: Bangkok, Boston, Kamikōchi, Osaka, Tokyo | 13.0, 9.7, 5.4, 16.3, 14.4 | 10.5, 7.7, 4.0, 13.1, 11.5 |

`data/baked/`: the five areas' old files and folders (40) moved to
`data/baked-before/60-rust-geometry/`; the new point sets put in their place and joined
(Bangkok, Boston, Osaka and Tokyo in 36 s; Kamikōchi's joined files from the bake).

## 4.2 Seams

`citybake-dev seams` on every grid folder of 4.1:

| Grid folder | Strips | Tiles | Borders checked | Open | Failing | Cut ends checked | Anchors equal |
| --- | --- | --- | --- | --- | --- | --- | --- |
| grid | 5 | 605 | 1100 | 220 | 0 | 53 678 | 7 973 of 7 973 |
| grid48, one provider | 5 | 605 | 1100 | 220 | 0 | 53 678 | 7 973 of 7 973 |
| grid48, GSI | 3 | 363 | 660 | 132 | 0 | 28 970 | 5 580 of 5 580 |

## 4.3 The views

Served by the staged program (`dist/citybake/citybake.exe serve --port 8000`,
`/viewer/index.html` answered 200); `node viewer/tools/shoot.mjs --all --run 60-after` on
the new joined files of `data/baked/` (the first start, from Git Bash, failed before the
browser's DevTools were ready; started from PowerShell it ran): 52 views, 0 failed, no
page or console error, every repeat shot identical, every shot showing the new joined city
file of its area (`citySha256` equal to the file in `data/baked/`). Every PNG opened and
judged against the general checks (G1 to G15) and the area's items; layers: all, plain (no
terrain, markings or tile set). Nothing the change moved shows: no line or gap where water
or green pieces were merged, holes open (moat islands, pond islands), no flat layer
flickering, the merged polygons with fewer vertices drawing the same shapes.

| Area | View | Area items seen | Checks failed | Verdict | Screenshot, SHA-256 (first 12) |
| --- | --- | --- | --- | --- | --- |
| bangkok | overview | river curve through the box, dense centre, Lumphini Park green, nothing outside the box | none | pass | `bangkok-overview.png` 43e1f144e276 |
| bangkok | river-bridges | Memorial and Phra Pok Klao bridges raised over the river; river one surface | none | pass | `bangkok-river-bridges.png` b5ac139c17b8 |
| bangkok | rama8-bridge | Rama VIII as one raised deck bank to bank; river without seam | none | pass | `bangkok-rama8-bridge.png` e203aac752d9 |
| bangkok | elevated-rail | BTS deck above Sukhumvit Road on piers | none | pass | `bangkok-elevated-rail.png` fbb9f31fc5ab |
| bangkok | markings | close view of the elevated rail at Asok; roads and decks continuous | none | pass | `bangkok-markings.png` 180e8ff68d88 |
| bangkok | expressway | expressway lanes stacked; Benjakitti ponds with their islands open | none | pass | `bangkok-expressway.png` 969340ac754a |
| bangkok | canals | Khlong Saen Saep continuous; park pond as water | none | pass | `bangkok-canals.png` 49f6a93970c9 |
| bangkok | viaduct-edge | viaduct on piers to the box edge, clean edge | none | pass | `bangkok-viaduct-edge.png` b509c3fa34f9 |
| bangkok | old-town | low dense Rattanakosin buildings, Sanam Luang green, river continuous | none | pass | `bangkok-old-town.png` 77fa26ecc262 |
| bangkok | seam-river | river across the tile corner without line or gap; parks whole | none | pass | `bangkok-seam-river.png` 2280e7ef33f0 |
| tokyo | overview | palace grounds green ringed by moats | none | pass | `tokyo-overview.png` c86af9a041eb |
| tokyo | palace-moats | moats as water with islands and inner edges open, grounds green | none | pass | `tokyo-palace-moats.png` d93b29e5d80b |
| tokyo | tokyo-station | rail hub, underground lines not drawn; moats behind continuous | none | pass | `tokyo-tokyo-station.png` d62d28f55392 |
| tokyo | shuto-expressway | expressway raised over river and streets, carriageways apart | none | pass | `tokyo-shuto-expressway.png` 705b1bcf2ec4 |
| tokyo | marunouchi-towers | towers of varied height among lower blocks | none | pass | `tokyo-marunouchi-towers.png` f36b7809bfa4 |
| tokyo | chidorigafuchi-portal | deck into trench and dark portal at the moat; forest and moat whole | none | pass | `tokyo-chidorigafuchi-portal.png` 54b213337e48 |
| tokyo | hama-rikyu-expressway | route along Hama-rikyu between deck and trench; garden ponds open | none | pass | `tokyo-hama-rikyu-expressway.png` a7939ad09b09 |
| tokyo | palace-walls | walls along the moats at the water edge, East Gardens green | none | pass | `tokyo-palace-walls.png` 1931f4ec5dfd |
| tokyo | aoyama | Aoyama Cemetery in its own colour, schools and parks around | none | pass | `tokyo-aoyama.png` c3a9741b8285 |
| tokyo | dense-houses | small houses kept apart; river water continuous | none | pass | `tokyo-dense-houses.png` 0d63ccd08fde |
| tokyo | markings | Sukiyabashi area at about 250 m; roads continuous | none | pass | `tokyo-markings.png` 79d2f349918d |
| tokyo | viaduct-edge | rail viaduct on piers by the towers; box edge clean | none | pass | `tokyo-viaduct-edge.png` 84d2ec88e81f |
| tokyo | seam-expressway | Inner Circular Route across the tile corner, river under it continuous | none | pass | `tokyo-seam-expressway.png` 814bd8924652 |
| osaka | overview | two rivers and the island between them, castle moats | none | pass | `osaka-overview.png` dbd56e242207 |
| osaka | nakanoshima | Nakanoshima an island between two rivers, bridges over water | none | pass | `osaka-nakanoshima.png` af52a671847b |
| osaka | castle-moats | moats around the keep grounds as an island, park green | none | pass | `osaka-castle-moats.png` 52420bf510f6 |
| osaka | dotonbori | canal with its bridges among dense blocks | none | pass | `osaka-dotonbori.png` 401164782634 |
| osaka | castle-walls | keep grounds with moats on several sides, forest and lawns | none | pass | `osaka-castle-walls.png` cbbd4da5e33b |
| osaka | minatomachi | Hanshin decks coming down toward their tunnel | none | pass | `osaka-minatomachi.png` 13602941d614 |
| osaka | yodogawa-portal | Yodogawa-Sagan Line ramps by the river, decks on piers | none | pass | `osaka-yodogawa-portal.png` 851f2124f870 |
| osaka | nakanoshima-line | Nakanoshima park islands green, bridges and decks over water | none | pass | `osaka-nakanoshima-line.png` 68d6cd9c1455 |
| osaka | west-waterfront | water edge toward the port clean, no seam; land use in colour | none | pass | `osaka-west-waterfront.png` 20fc5165ac0d |
| osaka | markings | Dotonbori River close view; bridges as bodies | none | pass | `osaka-markings.png` 463c9f8bfa0f |
| osaka | viaduct-edge | viaduct on piers to the box edge, clean edge | none | pass | `osaka-viaduct-edge.png` f0c318a61836 |
| osaka | seam-river | Dojima River across the tile corner without line or gap | none | pass | `osaka-seam-river.png` f8bbbceba897 |
| kamikochi | overview | forest over most of the box, the valley and river, almost no buildings | none | pass | `kamikochi-overview.png` 14de80c4c3ba |
| kamikochi | kappa-bridge | Kappa Bridge over the Azusa, river as water, trails as ribbons | none | pass | `kamikochi-kappa-bridge.png` 867ed9a9c50f |
| kamikochi | taisho-pond | Taisho Pond as one water polygon | none | pass | `kamikochi-taisho-pond.png` 15ada6680f7d |
| kamikochi | forest-trails | trails as thin ribbons, trees on both sides, none on the trail | none | pass | `kamikochi-forest-trails.png` d8a8d97a708e |
| kamikochi | streams | streams as water lines | none | pass | `kamikochi-streams.png` 2e83779513cd |
| kamikochi | slope-road | road into its tunnel portal, river beside it | none | pass | `kamikochi-slope-road.png` 72c03776bb68 |
| kamikochi | seam-switchback | switchback trail across the tile corner continuous | none | pass | `kamikochi-seam-switchback.png` 2a9d17c161b5 |
| kamikochi | slope-corner | pond and road across the tile corner, forest whole | none | pass | `kamikochi-slope-corner.png` 8d499987ef6e |
| boston | overview | Charles River, the Common, the towers of the centre; harbour water whole | none | pass | `boston-overview.png` ca460fac31cb |
| boston | financial-district | towers of varied measured height; Common and its pond | none | pass | `boston-financial-district.png` 72b41477f9ba |
| boston | boston-common | Common and Public Garden green, the pond as water with its island | none | pass | `boston-boston-common.png` b08b7de0a359 |
| boston | charles-river | river with its bridges over the water, esplanade green | none | pass | `boston-charles-river.png` 76da78f69d81 |
| boston | back-bay | rows of attached houses with gaps and courtyards | none | pass | `boston-back-bay.png` 812bcb479735 |
| boston | markings | Commonwealth Avenue mall close view, rows apart | none | pass | `boston-markings.png` 365827aa4af2 |
| boston | seam-river | Charles River across the tile corner without line or gap | none | pass | `boston-seam-river.png` b8c7d7c513a6 |
| boston | seam-harbour | Fort Point Channel water whole at the tile corner, piers on piles | none | pass | `boston-seam-harbour.png` b4231ccdd857 |
| boston | hill-corner | Common and Public Garden at the tile corner, pond island open | none | pass | `boston-hill-corner.png` 65aad076fc26 |

Views not taken: every view with terrain (`--terrain`), with markings (`--markings`), in the
height-source colouring, on the tile sets (`--set`, `--tiles`), and the pixel comparison
with earlier accepted images (`--compare`); the local areas (Kobe, the 100 km Bangkok set).

## 5.1 Checks

| Check | First run | After the fixes |
| --- | --- | --- |
| `cargo fmt --all --check` | exit 0 | exit 0 |
| `cargo clippy --workspace --locked --release --all-targets -- -D warnings` | exit 101: `manual_is_multiple_of` in `native/planar.rs`; then 2 × `cloned_ref_to_slice_refs` in `devkit/tests/geometry.rs` | exit 0 |
| `cargo test --workspace --locked --release` | exit 0 | exit 0: 18 test binaries, 0 failed (`bake_cases` 1, `conformance` 4, `expected` 1, `fixtures` 2, `geometry` 6, `licences` 2, `network` 5, `numbers` 12, `process` 1, `runs` 5, `stops` 13, `tools` 18; the baker's own 40, 1 ignored as before); 84 s |
| `node --test "viewer/**/*.test.mjs"` | exit 0: 478 of 478 | not run again: nothing of the viewer changed |
| `node --test native/tests/verification.test.mjs native/tests/observations.test.mjs` | exit 0: 2 of 2 | exit 0: 2 of 2 |

The licence test accepts the new crates (all MIT, Apache-2.0 or both).

## 5.2 What was not tested

- The world planner's choice of cells from boxes and countries (`world plan --box`,
  `--country`, the default plan of the whole world): no test plans by them (the world cases
  and tests plan from tile and point lists), and they were not compared with the GEOS
  build on Natural Earth's outlines; the GeoJSON reader, the land and mask cells and the
  bare-land overlay run untested.
- The desktop client: `client/Cargo.lock` still names `geos` and lacks `geo`, since Cargo
  cannot resolve it offline here (it locks `tao` 0.38.0, which the local registry lacks);
  the client, `tools/package-desktop.ps1` and the reader's package (`-Reader`) were not
  built or staged.
- Linux, postponed by the project's rules: the same bytes on another system, the
  floating-point overlays' scale included.
- The inspection's figures on Bangkok, Boston, Osaka and Tokyo (Kamikōchi alone was compared
  with an earlier inspection file).
- The views with terrain, with markings, in the height-source colouring and on the tile
  sets; the pixel comparison with earlier accepted images (4.3).
- Validity of the polygons written for the five test areas: checked on the 46 cases of the
  test suite only.
- The staged package was made before the last clippy fix (`% 2 == 0` written as
  `is_multiple_of(2)`, the same result); the native Node tests ran on
  `target/release/citybake.exe`, not on the staged copy.
- Timing against the bakes before on a quiet machine: the bakes before ran beside a test
  run.

