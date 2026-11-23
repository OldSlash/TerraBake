# M0: the raw data of the five test areas

What the fetched Overture data holds, measured, and which documented facts about it hold.
Every number below was measured on 2026-11-23 from Overture release **2026-11-18.0**
(schema 2.0.0), fetched with `citybake fetch --all` and counted with
`citybake inspect --all` (tool 0.1.0), on the development machine: Windows 11, Intel Core
Ultra 9 275HX (24 threads), 31 GB of memory, Python 3.14.4, pyarrow 26.0.1, DuckDB
2.0.1, Shapely 2.2.0, on a Wi-Fi connection in Bangkok. The raw files and the five
`inspection.json` files stay in `data/raw/`, outside git.

Counts are over everything fetched: a feature is fetched when its bounding box overlaps
the area's box, so features that cross the box edge are counted whole. Areas are in km²,
clipped to the box, on a local plane with the WGS84 radii at the box centre.

## 1. Areas and fetch

| Area | Box (west, south, east, north) | Size |
|---|---|---|
| Bangkok, centre | 100.4738, 13.6998, 100.5662, 13.7902 | 10.0 × 10.0 km |
| Tokyo, around the Imperial Palace | 139.6978, 35.6399, 139.8082, 35.7301 | 10.0 × 10.0 km |
| Osaka, centre | 135.4504, 34.6409, 135.5596, 34.7311 | 10.0 × 10.0 km |
| Kamikōchi and the Hotaka range | 137.5844, 36.2149, 137.6956, 36.3051 | 10.0 × 10.0 km |
| Boston, centre | -71.1307, 42.31, -71.0093, 42.4 | 10.0 × 10.0 km |

Each box is 5 km to each side of the planned centre. Before the fetch, the landmarks of
each area's visual checklist were looked up with the search of openstreetmap.org: all lie
inside their box, so no box was moved. The landmarks and their positions are listed in
the area files under `areas/`. Khlong Saen Saep is the one landmark the search placed
outside, at its far eastern end; its western stretch through Pratunam lies inside the box.

The fetch read the five areas in one run: **145 s and 1.65 GiB** (the compressed size of
the row groups fetched plus the file footers), of which buildings 46 s and 561 MiB,
segments 21 s and 438 MiB. Only row groups whose bounding-box statistics overlap a box
are fetched: for segments 57 of 16 384 row groups.

| Rows fetched | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| building | 192 640 | 224 624 | 278 721 | 62 | 74 649 |
| building_part | 1 141 | 2 151 | 824 | 0 | 3 004 |
| segment | 43 025 | 72 171 | 67 242 | 386 | 54 997 |
| connector | 63 151 | 105 913 | 81 341 | 406 | 81 648 |
| water | 1 478 | 792 | 658 | 133 | 244 |
| place | 108 030 | 177 709 | 88 190 | 175 | 51 872 |
| land | 14 048 | 8 418 | 8 232 | 706 | 13 447 |
| land_cover | 36 | 48 | 97 | 114 | 178 |
| land_use | 6 842 | 6 216 | 5 199 | 0 | 6 313 |
| MiB on disk | 73.7 | 131.8 | 122.3 | 27.7 | 71.6 |

The design assumed about 100 000 buildings per area and the plan two to three times that
for Tokyo and Osaka. Measured: Tokyo 224 624, Osaka 278 721.

## 2. Buildings

| | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| with `height` | 514 (0.3 %) | 26 877 (12.0 %) | 147 493 (52.9 %) | 0 | 69 872 (93.6 %) |
| with floors only | 17 146 (8.9 %) | 11 727 (5.2 %) | 16 345 (5.9 %) | 13 (21.0 %) | 142 (0.2 %) |
| with neither | 174 980 (90.8 %) | 186 020 (82.8 %) | 114 883 (41.2 %) | 49 (79.0 %) | 4 635 (6.2 %) |
| MultiPolygon | 12 | 11 | 12 | 0 | 7 |
| with holes | 141 (0.1 %) | 406 (0.2 %) | 391 (0.1 %) | 0 | 153 (0.2 %) |
| `has_parts` | 296 (0.2 %) | 724 (0.3 %) | 268 (0.1 %) | 0 | 524 (0.7 %) |
| `is_underground` | 1 | 1 | 0 | 0 | 2 |
| `min_height` above 0 | 4 | 45 | 0 | 0 | 11 |
| vertices per building, median / mean / 95th percentile | 5 / 5.6 / 9 | 5 / 6.1 / 11 | 5 / 6.0 / 10 | 5 / 9.2 / 27 | 5 / 7.4 / 14 |

Every building is a Polygon or a MultiPolygon. Vertex counts include the closing vertex,
so the median building is a quadrilateral.

By data source, the first entry of `sources`:

| | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| OpenStreetMap | 103 294 (53.6 %) | 220 031 (98.0 %) | 271 737 (97.5 %) | 55 | 71 242 (95.4 %) |
| Google Open Buildings | 73 317 (38.1 %) | 0 | 0 | 0 | 0 |
| Microsoft ML Buildings | 16 029 (8.3 %) | 1 511 (0.7 %) | 2 547 (0.9 %) | 7 | 777 (1.0 %) |
| doi:10.5281/zenodo.8174931 | 0 | 3 082 (1.4 %) | 4 437 (1.6 %) | 0 | 0 |
| Esri Community Maps | 0 | 0 | 0 | 0 | 2 630 (3.5 %) |

In Boston many buildings carry more than one source entry: Esri Community Maps 33 777
times and USGS Lidar 23 858 times in all entries, the latter under the licence
`LicenseRef-Public-Domain-US`. The dataset name `doi:10.5281/zenodo.8174931` is the East
Asian building set of Shi et al. under CC BY 4.0.

Roof shape is set on few buildings: 0.04 % in Bangkok, 0.4 % in Tokyo, 0.2 % in Osaka,
8.4 % in Boston (6 262 buildings: flat 3 212, gabled 2 160, saltbox 352, hipped 231).

## 3. Segments

| Subtype / class | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| road / motorway | 215 | 339 | 300 | 0 | 408 |
| road / trunk, primary, secondary, tertiary | 5 509 | 12 065 | 12 360 | 9 | 6 295 |
| road / residential, service, unclassified, living street | 26 320 | 27 315 | 34 317 | 21 | 15 415 |
| road / footway, path, pedestrian, steps, cycleway, track, bridleway | 9 800 | 31 689 | 19 553 | 352 | 30 737 |
| road / `unknown` | 885 | 4 | 1 | 0 | 1 304 |
| rail / all classes | 236 | 742 | 704 | 0 | 803 |
| water (ferry routes) | 60 | 17 | 7 | 4 | 35 |

Rail classes: standard gauge, subway, light rail, monorail, tram, funicular and
`unknown`. Kamikōchi has paths (146), footways (107) and tracks (97), almost no roads.

Where bridge and tunnel flags sit:

| Segments with the flag | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| road, `is_bridge` in `road_flags` | 2 013 | 2 253 | 1 995 | 44 | 1 120 |
| road, `is_tunnel` in `road_flags` | 529 | 3 836 | 610 | 3 | 507 |
| rail, `is_bridge` in `rail_flags` | 101 | 250 | 272 | 0 | 77 |
| rail, `is_tunnel` in `rail_flags` | 30 | 339 | 189 | 0 | 154 |
| rail, any flag in `road_flags` | 0 | 0 | 0 | 0 | 0 |

`road_flags` also carries `is_link`, `is_covered`, `is_indoor`, `is_under_construction`
and `is_abandoned`; `rail_flags` carries `is_covered`, `is_passenger`, `is_freight`,
`is_disused`, `is_abandoned` and `is_under_construction`.

Rules along a segment, with a range (`between`) and for the whole segment:

| Rules | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| `road_flags`: range / whole | 1 996 / 1 786 | 2 311 / 6 019 | 1 735 / 1 806 | 52 / 6 | 1 681 / 1 430 |
| `rail_flags`: range / whole | 108 / 98 | 1 516 / 400 | 824 / 301 | 0 / 0 | 358 / 298 |
| `level_rules`: range / whole | 1 472 / 1 119 | 3 175 / 5 154 | 1 881 / 1 677 | 48 / 6 | 1 275 / 953 |
| `width_rules`: range / whole | 23 / 620 | 60 / 719 | 359 / 439 | 0 / 0 | 964 / 13 833 |
| segments with more than one flag rule | 235 | 422 | 344 | 5 | 358 |
| segments with a width | 636 (1.5 %) | 769 (1.1 %) | 598 (0.9 %) | 0 | 14 417 (26.2 %) |
| width, median / maximum (m) | 3.0 / 13.0 | 4.0 / 24.25 | 2.5 / 40.0 | – | 12.2 / 61.0 |

Level values range from -7 (Tokyo) to 5; Tokyo has 1 725 rules below -1, its stacked
underground lines.

**The range measure.** For up to 2000 segments per area with connectors inside them, the
stated position of each connector (`at`) was compared with its position measured three
ways along the segment's own vertices:

| Difference from `at` | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| connectors compared (all on a vertex) | 4 955 | 4 394 | 4 022 | 154 | 4 172 |
| geodesic length (WGS84): largest | 5.3e-10 | 5.6e-10 | 5.9e-10 | 5.0e-10 | 6.0e-10 |
| length on the local plane: largest | 4.0e-5 | 1.2e-4 | 1.1e-4 | 3.6e-5 | 1.3e-4 |
| the same in metres: largest | 0.25 | 2.28 | 0.76 | 0.08 | 0.06 |
| length in degrees: median / largest | 1.7e-4 / 5.5e-3 | 1.1e-3 / 4.9e-2 | 5.5e-4 / 4.7e-2 | 5.4e-3 / 3.7e-2 | 1.4e-3 / 7.3e-2 |

The stated fractions are the geodesic ones to within rounding. Measured in degrees they
are off by up to 7 %; on the local plane by at most 2.3 m on these segments.

## 4. Water

| Subtype / geometry | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| polygons (Polygon and MultiPolygon), all subtypes but physical | 865 | 442 | 553 | 13 | 131 |
| lines: river | 39 | 133 | 63 | 15 | 62 |
| lines: stream | 1 | 95 | 3 | 102 | 22 |
| lines: canal | 565 | 88 | 29 | 0 | 16 |
| points | 5 | 19 | 6 | 0 | 2 |
| physical (bay, sea, shoal, waterfall): polygons / points | 0 / 3 | 2 / 13 | 2 / 2 | 1 / 2 | 3 / 5 |
| ocean polygons | 0 | 1 | 1 | 0 | 2 |
| moats (canal / moat) | 12 | 22 | 5 | 0 | 1 |

Area of `physical` water and how much of it lies over other water: Tokyo 2.42 km², all of
it over other water; Boston 14.34 km², 14.09 of it over other water. Bangkok's 565 canal
lines are its khlongs. Kamikōchi's streams arrive as lines only.

## 5. Land, land cover, land use

| km² inside the box | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| forest in `land` (classes forest and wood) | 1.28 | 2.95 | 0.52 | 96.77 | 0.41 |
| forest in `land_cover`, finest level | 2.18 | 4.70 | 1.18 | 88.01 | 7.74 |
| forest in both | 0.19 | 1.47 | 0.20 | 86.19 | 0.30 |
| park (`land_use`, subtype park) | 2.54 | 5.82 | 5.24 | 0 | 5.56 |
| grass (`land_use` and `land`, subtype grass) | 0.23 | 0.04 | 0.12 | 0.17 | 0.03 |
| park or grass over forest in `land` | 0.35 | 0.84 | 0.41 | 0.16 | 0.09 |
| park or grass over forest in `land_cover` | 0.50 | 1.84 | 0.80 | 0.06 | 1.62 |

`land_cover` holds every area at two levels side by side: `min_zoom` 0 to `max_zoom` 7
and `min_zoom` 8 to `max_zoom` 15. The finer one is 8–15. At the coarse level Kamikōchi's
forest covers the whole box (100.0 km²); at 8–15 it covers 88.0 km², with barren, shrub,
moss and snow as further classes. The coarse level of the cities shows no forest at all
(0.0 km²) except in Boston (3.5 km²).

Single trees in `land` (subtype tree): 13 033 points in Bangkok, 6 998 in Tokyo, 6 496 in
Osaka, 12 808 in Boston, none in Kamikōchi; tree rows as lines 19 to 490 per city.
`land` also holds 588 cliffs, 24 peaks and 35 scree features in Kamikōchi.

`land_use` has no feature at all in the Kamikōchi box. In the cities the green subtypes
are park (park 118 to 715 features, dog park, village green), managed grass (899 to
2 294) and horticulture (garden 368 to 2 071).

## 6. Places

Points of interest per top-level category: food and drink leads in the four cities (31 440
Bangkok, 68 319 Tokyo, 37 376 Osaka, 5 856 Boston), then services and business, and
shopping. The places come from Meta, Foursquare, Microsoft, AllThePlaces, Uberall,
BrightQuery and others; their licences in the data are CDLA-Permissive-2.0, Apache-2.0
and CC0-1.0. They are fetched and counted only.

## 7. The documented facts, checked

| Fact as documented | Result | Measured |
|---|---|---|
| Bridge and tunnel flags of roads are in `road_flags`, of rail in `rail_flags` | **Confirmed** | Rail bridges in `rail_flags`: 101, 250, 272, 77; rail segments with any flag in `road_flags`: 0 in every area |
| A flag rule has a plural `values`, a level rule a singular `value`, a missing `between` means the whole segment | **Confirmed** | Schema of the release files; whole-segment rules are common (Tokyo: 6 019 of 8 330 road flag rules) |
| Rules overlap, so a segment is cut at the union of all boundaries | **Confirmed** | 235 to 422 segments per city carry more than one flag rule |
| `between` is a fraction of the WGS84 geodetic length, not of the degree length | **Confirmed** (on connector positions, which use the same measure) | Largest difference from geodesic 6e-10; from degree length up to 7.3e-2 |
| `level` is a drawing order, not an elevation | **Consistent**, not provable from data | Small integers -7 to 5, the lowest under Tokyo's stations |
| A segment with `subtype = water` has no class and no flags | **Confirmed** | 4 to 60 per area, all without class, flags or levels |
| A missing class arrives as `unknown` | **Corrected** | A ferry's missing class arrives as null; `unknown` is a class value of its own for roads (885 in Bangkok) and rail |
| `is_link` is deprecated in favour of the `link` subclass | **Corrected** | There is no `is_link` column; `is_link` is a value in `road_flags`, set on exactly the segments with subclass `link` (727, 625, 319, 511) |
| Water is Point, LineString, Polygon and MultiPolygon | **Confirmed** | All four occur; rivers, streams and canals arrive as lines |
| `physical` water overlaps the real water polygons | **Confirmed** | Tokyo 2.42 of 2.42 km² and Boston 14.09 of 14.34 km² lie over other water |
| The ocean arrives as many small polygons with seams | **Not seen in these boxes** | 1 ocean polygon in Tokyo and Osaka, 2 in Boston; the seams belong to tiles outside these boxes or to other areas |
| A building is a Polygon or a MultiPolygon | **Confirmed** | MultiPolygons 0 to 12 per area |
| `has_parts` marks buildings described by separate parts | **Confirmed** | 0.1 % to 0.7 % of buildings; 824 to 3 004 parts per city |
| No `theme` or `type` column; geometry is WKB in a byte column; `bbox` fields are 64-bit floats | **Confirmed** | Columns of the release files; GeoParquet metadata version 1.1.0; `bbox` DOUBLE |
| DuckDB 1.5+ reads the geometry as GEOMETRY without the spatial extension; `ST_AsWKB` gives the bytes | **Confirmed** | DuckDB 2.0.1, spatial extension never loaded |
| Ids of water and building parts are not stable between releases | **Not checked** | Needs two releases |
| All layers of a city come from one release | **Followed** | One release per fetch, recorded in every manifest |
| Forest exists in `land` and in `land_cover`; take the finest `land_cover` level | **Confirmed** | Two levels, 0–7 and 8–15; overlap 86.2 of 88.0 km² in Kamikōchi |
| `land` holds single trees, peaks, ridges and cliffs | **Confirmed** | 6 496 to 13 033 trees per city; 588 cliffs and 24 peaks in Kamikōchi |
| `sources[].license` is often empty | **Corrected** | Not one empty licence in any type of any area in this release |
| `land_cover` owes its own credit, ESA WorldCover under CC BY 4.0 | **Confirmed** | Dataset `ESA WorldCover`, licence `CC-BY-4.0` on every land cover feature |
| The current release is the `latest` field of the STAC catalogue | **Confirmed** | `2026-11-18.0` |
| The East Asian building set has no heights | **Consistent** | Tokyo: 12.0 % of buildings with `height`, Bangkok 0.3 %, Osaka 52.9 % |

## 8. What surprised

- **DuckDB's remote reads.** Reading the nested segment columns over the network took
  DuckDB 413 s for six row groups, pyarrow 21 s. The fetch now reads with pyarrow and
  writes the area files with DuckDB; the architecture document gives the numbers.
- **Osaka has heights for half its buildings**, Tokyo for an eighth; the plan expected
  both to be nearly without.
- **Boston carries widths on a quarter of its segments.**
- **Licence fields are filled.** The attribution can still not rely on them: the wording of
  each credit comes from Overture's attribution page.
- **No land use at all in Kamikōchi**, so parks and grass are absent there; forest is
  present from both sources.

## 9. Decisions for the owner

Each has a default, which the following changes use until the owner says otherwise.

1. **The area boxes.** Default: keep all five as they are; every landmark lies inside.
2. **The forest source.** Default: `land_cover`, the finest level (8–15), as planned:
   present everywhere and close to `land` where both exist (Kamikōchi: 88.0 against
   96.8 km², 86.2 in common). In the cities it also marks tree cover that mappers did not
   draw as forest (Boston 7.7 against 0.4 km²).
3. **Single trees as a layer.** Default: not in this phase. The cities hold 6 496 to
   13 033 mapped trees each, mostly street trees, and the mountain area none; the template
   forest does not need them. The bake counts them as dropped; a later version can add
   them as a point layer.
4. **Plan changes the facts force.** Two, both already in the work: the fetch reads with
   pyarrow (section 8), and span boundaries are placed by geodesic length (section 3: on
   the local plane they would be off by up to 2.3 m on long segments).

## 10. Not checked

- A second release: the stability of ids, and whether this release is typical.
- The ocean's seams, which these boxes do not show.
- The meaning of `level` beyond its values.
- Linux; any connection other than this one.

## 11. Infrastructure, one-way roads and indoor flags

Added on 2026-11-23. The five areas were fetched again in one run with a tenth type,
`infrastructure` (theme `base`), and JSON copies of the segments' `connectors` and
`access_restrictions` and of the land use `source_tags`, then inspected again
(`citybake fetch --all --force`, `citybake inspect --all`, tool 0.1.0, same machine as
above). The release was still **2026-11-18.0**, and every type other than the new one
kept the row counts of section 1.

The run took **187 s and 1.75 GiB** for all ten types; the new type 9.6 s and 106 MiB.
Raw data on disk per area is now 79.7 (Bangkok), 145.6 (Tokyo), 134.1 (Osaka), 27.7
(Kamikōchi) and 82.7 MiB (Boston).

**Infrastructure.** Every feature names OpenStreetMap as its source, under `ODbL-1.0`.
Lengths are inside the box on the local plane; polygon walls count with their outline.

| | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| infrastructure rows | 22 364 | 70 769 | 60 880 | 159 | 56 473 |
| walls: count / km | 3 112 / 363.2 | 537 / 28.1 | 680 / 34.5 | 0 | 432 / 25.4 |
| walls with a height: count / median m | 4 / 2.5 | 107 / 2.0 | 21 / 2.0 | – | 114 / 1.0 |
| retaining walls: count / km | 0 | 352 / 22.3 | 388 / 29.0 | 0 | 245 / 24.5 |
| retaining walls with a height: count / median m | – | 27 / 1.0 | 12 / 0.5 | – | 8 / 1.75 |
| city walls: count / km | 9 / 3.3 | 15 / 1.3 | 0 | 0 | 0 |
| moat polygons (water class moat) | 12 | 22 | 5 | 0 | 1 |
| retaining walls within 5 m of a moat, km | 0 | 3.40 | 4.73 | 0 | 0 |
| city walls within 5 m of a moat, km | 0 | 0.92 | 0 | 0 | 0 |
| walls within 5 m of a moat, km | 0.67 | 0.00 | 0.00 | 0 | 0.07 |
| fences / hedges | 448 / 268 | 964 / 1 029 | 2 019 / 883 | 2 / 0 | 1 229 / 90 |
| parking polygons / km² | 820 / 1.25 | 4 412 / 1.52 | 7 548 / 2.81 | 1 / 0.00 | 2 101 / 3.78 |
| bridge outlines / km² | 146 / 0.80 | 317 / 0.45 | 417 / 0.48 | 0 | 206 / 0.31 |

The castle walls of Tokyo's palace and of Osaka Castle are mapped mostly as retaining
walls; none of them carries a height. Bangkok's walls are mostly the walls of compounds.

**Land use tagged as a castle** (`historic=castle` in `source_tags`): in Tokyo the palace
grounds (0.79 km² inside the box) and the Akasaka imperial grounds (0.50 km²), both of
subtype residential; in Bangkok a palace garden (0.08 km²) and a royal residence area
(0.02 km²); none in Osaka, Kamikōchi or Boston.

**One-way roads.** A road is counted as one-way when one of its access restrictions
denies access heading backward with no condition of mode, vehicle, time, use,
recognition or range.

| | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| one-way road segments / all road segments | 7 037 / 42 729 | 18 322 / 71 412 | 15 878 / 66 531 | 0 / 382 | 8 668 / 54 159 |
| one-way motorway segments / all motorway | 213 / 215 | 336 / 339 | 295 / 300 | – | 407 / 408 |

**Indoor and covered flags** (from `road_flags` for roads, `rail_flags` for rail;
segments without a bridge or tunnel flag, then with one):

| | Bangkok | Tokyo | Osaka | Kamikōchi | Boston |
|---|---:|---:|---:|---:|---:|
| roads with `is_indoor` | 8 / 6 | 1 260 / 1 457 | 21 / 0 | 0 | 278 / 182 |
| roads with `is_covered` | 278 / 98 | 230 / 410 | 446 / 73 | 0 | 393 / 98 |
| rail with `is_covered` | 0 / 8 | 0 / 54 | 0 / 9 | 0 | 32 / 36 |

Not checked here: whether the ids of infrastructure features are stable between
releases; which side of a retaining wall is higher (the direction of its line).
