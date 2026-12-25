# Acceptance

Measured on this machine: Windows 11, 24 processors, release build, headless Edge, pictures of
1600 x 1000. The maps are the joined files of 10 x 10 km in `data/baked/`, the viewer that of `main`.
Other work ran on the machine most of the time: times are upper bounds. MB = 10^6 bytes.

"Differ" for a picture means a channel off by more than 16 of 255; "as they are" means `&asis=1` in both
pictures, so that nothing is drawn otherwise for being far away.

## 1.2 The crate, the writer, the program

| Check | Result |
|---|---|
| Dependencies | those of the reader at the reader's versions, no other crate |
| The file read back by its byte layout, with nothing of the crate that wrote it | 8 of 8 tests |
| The program: terrain found beside the city file, notices, options, exit codes, no file after a refusal | 3 of 3 tests |
| Khronos validator, npm `gltf-validator` 2.0.0-dev.3.10, SHA-512 as the registry states it | 0 errors, 0 warnings, 0 infos, 0 hints on the twenty files of 2.5; the same on ten files with template trees, made before the roads lay level |

## 1.3 A GLB in the viewer

| Check | Result |
|---|---|
| Loader | `three-0.187.0.tgz`, its SHA-512 that of the record beside the viewer's three.js; three files taken unchanged, 170 549 bytes, MIT |
| A page with a city file | asks for neither `glb.js` nor the loader's files, also three seconds after it is ready |
| A page with a GLB | asks for those four files |
| A GLB cut off at 20 of 48 MB | "the GLB cannot be read: it is cut off, 20000000 of its 48304816 bytes are there"; nothing is drawn |

What the viewer gained:

| | Bytes | gzipped | Loaded |
|---|---:|---:|---|
| `glb.js` | 14 482 | 5 616 | with a GLB only |
| the loader's three files | 170 549 | 38 462 | with a GLB only |
| `main.js`, `source.js`, `params.js`, `scene.js`, `drape.js` | +1 377 | | always; mostly `&asis=1` and comments |

The picture was not taken of the ground plane alone but of the finished export (5.3).

## 2.1 Two ways to cut outlines, on the outlines of the files

A is the crate `earcut` 0.4.12, B the code without a new crate. Sums over the five areas, one thread, the best
of three runs. "Flat": triangles under half a square millimetre. No triangle of either way lies outside its
outline, and the largest difference in area is 1.5e-14 of the outline's.

| Layer | Outlines | Corners | Failed, A and B | Flat, A | Flat, B | Triangles, A | Triangles, B | Time, A | Time, B |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| buildings | 761 205 | 3 764 159 | 0 | 186 | 0 | 2 244 080 | 2 244 081 | 260 ms | 347 ms |
| green_areas | 7 778 | 58 061 | 7 | 3 | 0 | 42 599 | 42 599 | 4 ms | 6 ms |
| land_use | 30 006 | 206 806 | 9 | 12 | 0 | 148 393 | 148 398 | 16 ms | 25 ms |
| water_areas | 1 785 | 32 012 | 0 | 1 | 0 | 29 550 | 29 550 | 5 ms | 9 ms |

- The slowest outline (2 790 corners) takes 1.3 ms with A and 3.5 ms with B.
- The 16 failures are the same outlines in both ways: a hole crosses the outer ring in the file. The export
  loses none of them, since these layers go through the cut of the ground, which resolves the crossing.
- 10 of 10 tests: squares, a corner that goes in, courts, several holes, repeated points, outlines and holes that
  touch themselves and each other, outlines without area, one that crosses itself, 12 002 corners with 2 000 holes.

## 2.2 Buildings

Tests on the 19 golden files, flat and on a made-up slope, 4 of 4: every corner read back out of the GLB lies
within 1 mm of its place in the city file, in both forms, and no corner is over; walls face outward and roofs
up; their areas and the volume they close in are the file's.

Beside the shapes the viewer builds, read from the GLB; every house of the file is drawn:

| Area | Houses | Corners, flat | On terrain | Without their like, flat | On terrain | Farthest |
|---|---:|---:|---:|---:|---:|---:|
| Bangkok | 191 791 | 2 440 761 | 2 597 018 | 0 | 0 | 0.28 mm |
| Tokyo | 221 782 | 3 306 439 | 3 324 601 | 0 | 70 | 0.28 mm |
| Osaka | 274 233 | 4 052 036 | 4 070 448 | 0 | 188 | 0.28 mm |
| Kamikochi | 62 | 1 485 | 1 488 | 0 | 0 | 0.22 mm |
| Boston | 73 287 | 1 264 384 | 1 282 146 | 0 | 40 | 0.28 mm |

- The 298 corners without their like differ by one step of 255 in one channel of the colour, in the cases looked
  at: roofs whose blue is exactly one half before it is rounded.
- Boston has 16 triangles less than the viewer: two houses whose foot is at their top have no walls.
- Pictures with the houses alone, two views an area, flat and on terrain: at most 0.140 % differ in sixteen of
  the twenty. The other four (Boston financial-district, flat and on terrain; both views of Kamikochi on terrain; at most
  4.817 %) show the ground that lies bare once the other layers are hidden, not the houses.

## 2.3 The one ground surface

The height the ground is drawn at and the terrain file's own height equal the viewer's bit for bit at 200 000
places an area; the shade of slopes is at most 1.8e-15 off.

What shows on top at 64 million places a map, against the viewer's drawing order:

| Area | Differ, flat | Differ, on terrain | Covered twice | Uncovered places, flat, on terrain | Cut in, flat | On terrain |
|---|---:|---:|---:|---:|---:|---:|
| Bangkok | 0.0048 % | 0.0060 % | 0 | 1, 1 | 0.15 s | 0.57 s |
| Tokyo | 0.0361 % | 0.0324 % | 0 | 3, 6 | 0.24 s | 0.76 s |
| Osaka | 0.0211 % | 0.0198 % | 0 | 2, 6 | 0.17 s | 0.54 s |
| Kamikochi | 0.0001 % | 0.0002 % | 0 | 0, 0 | 0.01 s | 0.11 s |
| Boston | 0.0208 % | 0.0201 % | 0 | 10, 10 | 0.17 s | 0.70 s |

Most of what differs is by plan: where a trench's floor comes up over the ground, the ground goes on under it
(3.1). The rest are ribbons of one rank that lie over one another in another order (steps and footways, tram and
rail) and edges to a millimetre. The uncovered places lie on the rims of openings.

Every edge of a triangle is the edge of exactly one other triangle, taken the other way round, in all ten maps,
flat and on terrain, over the borders of the squares too: no gap, no overlap, no corner on another's edge. The
only open edges are the map's border and the rims of the trenches.

Tests: 9 of the cut (a road across a park, a lake with islands, edges on, beside and over a square's border,
outlines that cross themselves, level roads over a slope and over one another, 150 outlines at random; the pieces
add up to the ground and none overlaps), 4 of the heights, and 2 against the viewer's modules on seven golden
files, 2.25 million places, none different.

## 2.4 The choice between the two ways

The cut of the ground makes its own triangles and calls neither way, so the outlines of its pieces were traced
out of them for the comparison: 312 432 pieces flat, 312 727 on terrain. Both ways fill every one, with a
difference in area of at most 1.9e-12.

| | A | B |
|---|---:|---:|
| All pieces, flat | 800 ms | 1 033 ms |
| All pieces, on terrain | 2 088 ms | 3 235 ms |
| Triangles without area, flat and on terrain | 18 599 | 713 |
| `terrabake_glb.dll` with this way alone | 7 759 872 bytes | 7 744 512 bytes |
| Crates added | 1 | 0 |
| Processor time of an export on terrain, one thread, the least of three: Osaka | 4.31 s | 4.16 s |
| Bangkok | 3.05 s | 2.98 s |
| Tokyo | 3.67 s | 3.67 s |

In an export only the houses call the function: about 0.1 s for the area with the most houses in either way. The
pictures with the houses of A and of B are alike to 0.001 %.

**Chosen by the rule of decision 10: B.** Both hold the requirement on filled outlines, and B does not make an
export a tenth slower. The manifest and the lock file do not name `earcut`.

## 2.5 Sizes, times, memory

With the mapped trees, without the template trees; gzip at level 9; in brackets the size against the source
files. The time is the median of three runs of the program with 24 threads, files read and written included, the
memory the peak of the working set.

| Area | | Source files | 32 bits | gzipped | `--small`, 16 bits | gzipped | Time | Memory |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Tokyo | on terrain | 8.0 MB | 178.0 MB (22 x) | 100.3 MB | 142.3 MB (18 x) | 83.5 MB | 2.77 s | 712 MB |
| | flat | 6.0 MB | 95.7 MB (16 x) | 41.3 MB | 76.5 MB (13 x) | 37.6 MB | 1.20 s | 356 MB |
| Osaka | on terrain | 7.9 MB | 169.5 MB (22 x) | 87.9 MB | 136.2 MB (17 x) | 75.1 MB | 1.98 s | 580 MB |
| | flat | 6.5 MB | 108.4 MB (17 x) | 45.5 MB | 87.1 MB (13 x) | 41.9 MB | 1.10 s | 392 MB |
| Bangkok | on terrain | 5.9 MB | 139.2 MB (24 x) | 78.7 MB | 111.6 MB (19 x) | 65.5 MB | 1.65 s | 572 MB |
| | flat | 4.6 MB | 71.4 MB (15 x) | 30.7 MB | 57.4 MB (12 x) | 27.9 MB | 0.86 s | 279 MB |
| Boston | on terrain | 5.4 MB | 106.2 MB (20 x) | 64.4 MB | 84.8 MB (16 x) | 52.4 MB | 1.65 s | 598 MB |
| | flat | 3.6 MB | 44.5 MB (12 x) | 20.3 MB | 35.5 MB (10 x) | 18.2 MB | 0.63 s | 197 MB |
| Kamikochi | on terrain | 4.3 MB | 15.0 MB (3 x) | 9.4 MB | 12.4 MB (3 x) | 8.1 MB | 0.44 s | 136 MB |
| | flat | 0.4 MB | 1.4 MB (4 x) | 0.8 MB | 1.1 MB (3 x) | 0.6 MB | 0.05 s | 17 MB |

- `--small` takes the same time and memory but for Osaka on terrain (2.65 s).
- One thread in place of 24: Tokyo on terrain 9.6 s, measured before the roads lay level.
- Where the bytes are, Tokyo on terrain: buildings 70.5 MB, roads and rail 57.0, bare ground 34.6, land use 8.0,
  green 4.6, water 2.0, walls 0.3, the JSON part 1.0.
- Level roads with their upright faces (decision 3) made the files on terrain larger: Tokyo from 147.0 MB, Osaka
  from 155.4, Bangkok from 117.4, Boston from 84.5, Kamikochi from 11.9.
- `--small` holds whole numbers of 5 cm in the plane and of 1 cm in height (2 cm in Kamikochi on terrain). The
  city file's corners stay exact in the plane; corners of cut pieces and of ribbons move by up to 2.5 cm.
- Pictures of the 52 named views from the `--small` files, as they are: flat all within 0.5 %; on terrain 47, the
  others 0.737, 0.729, 0.700, 0.568 and 0.531 %. Judged by the share alone. The 32-bit form is in 5.3.

**The default is the 32-bit form.** `--small` saves 20 % of the bytes (17 % in Kamikochi on terrain) and 8 to
19 % of the gzipped ones, but a program must know `KHR_mesh_quantization` to open it at all, and the file is made
for programs that know nothing of the project.

## 3.1 Decks, ramps, parapets, piers, trenches, portals

Every triangle over 10 cm2 beside the one the viewer builds for the same line: the same colour, every corner
within 3 mm.

| Area | Triangles, flat | Without their like: viewer, library | Triangles, on terrain | Without their like: viewer, library | Piers, flat, on terrain |
|---|---:|---:|---:|---:|---:|
| Bangkok | 165 270 | 0, 24 | 168 302 | 0, 24 | 10 164, 10 543 |
| Tokyo | 222 388 | 2, 164 | 221 060 | 2, 164 | 11 940, 11 774 |
| Osaka | 247 455 | 0, 16 | 243 799 | 0, 16 | 18 160, 17 703 |
| Kamikochi | 1 782 | 0, 0 | 1 790 | 0, 0 | 27, 28 |
| Boston | 103 058 | 0, 172 | 104 290 | 0, 172 | 3 656, 3 810 |

- The library's own triangles are walls at 94 ends of trenches (Bangkok 6, Boston 43, Osaka 4, Tokyo 41) that the
  viewer leaves open and paints over; in a file the sky would show. The viewer's two are slivers 3 mm wide.
- Left out by plan: the top and the foot of a pier, which lie in the deck and on the ground.
- Ribbons on the ground: flat the same area to 2 m2 an area; on terrain all 2 114 548 triangles of the level roads
  lie where the viewer's do, within 3 mm.
- The viewer opens the ground over the whole of a trench. The library leaves it closed where the trench's floor
  comes up over it, since the sky showed there: Tokyo opens 251 739 m2 of 287 880, Boston 392 340 of 409 369,
  Osaka 130 630 of 149 481, Bangkok 54 568 of 54 599, Kamikochi all 1 756.
- 14 of 14 tests, made-up lines and golden files, 202 triangles beside the viewer's, the farthest corner 0.06 mm off.

Pictures: 17 views with viaducts, bridges and trenches, roads and the ground's layers alone, each looked at. Flat
all are within 0.139 %. On terrain 15 are within 0.363 %; two are over: Tokyo chidorigafuchi-portal 0.627 % and
Boston financial-district 0.579 % (0.439 % with every layer, 5.3). In both a road lies in a cut (5.3 says why).

Open:

- Where two trenches of unlike depth touch and the rim of one lies under the floor of the other, a sliver of sky
  shows: 42 pixels in Osaka yodogawa-portal, about 23 in Tokyo chidorigafuchi-portal.
- Decks in one plane, a walk on a bridge's roadway, flicker into one another as they do in the plain look.

## 3.2 Walls, cliffs, structures, trees

Every triangle has its like in the viewer's mesh and the other way round, in the same colour, flat and on terrain,
the farthest corner 0.33 mm off:

| Area | Walls | Lines | Towers | Template trees | Mapped trees in the file |
|---|---:|---:|---:|---:|---:|
| Bangkok | 64 804 | 100 | 170 | 3 803 | 13 032 |
| Tokyo | 20 466 | 388 | 320 | 7 904 | 6 996 |
| Osaka | 23 236 | 184 | 890 | 2 002 | 6 495 |
| Kamikochi | 0 | 8 | 0 | 218 228 | 0 |
| Boston | 17 878 | 1 388 | 1 250 | 11 462 | 12 807 |

Walls, lines and towers in triangles, trees in trees. The template trees are compared one by one in their order: the
same number, places and sizes. Cliff bands and flat structures have the viewer's areas to 7.1e-6.

- **The infrastructure layer is in none of the baked files**, since it is off by default. For lines, towers and
  flat structures the five areas were baked once more with it from the fetch that was there.
- Pictures of the 52 views as they are: flat all within 0.5 % with walls and cliffs (worst 0.227 %), with the
  infrastructure (0.204 %) and with the template trees; on terrain with the template trees 49, the same three over
  as in 5.3, worst 0.594 %. Five places near most towers: at most 0.014 % flat and 0.688 % on terrain, there edges
  of roads and decks on slopes.
- The plain look never draws the mapped trees, so there is nothing to compare them with. One picture of the GLB
  was looked at: they stand on the ground in their rows along the avenue.

## 3.3 Names, counts, place, credits

| Check | Result |
|---|---|
| Features drawn and those left out by reason = the rows of every layer, five golden files | equal, and the nodes say the same |
| `asset.copyright` = the credit lines of both headers | equal |
| The origin in degrees against the bake's own corner numbers | within 1e-11 degrees |

Left out in the five areas: roads and rail in a tunnel (Bangkok 111, Tokyo 3 360, Osaka 379, Boston 293) and
indoors or covered (172, 1 362, 198, 460), and all road points and terrain points, which the plain look does not
draw. Everything else is drawn.

## 3.4 The tables held to the viewer's

A test reads 255 rules from the viewer's modules (widths, heights, spacings, colours, the drawing order, kinds and
classes) and names each that differs: equal in 0.24 s. With the forest of a copy of the viewer changed from
`[126, 170, 112]` to `[126, 171, 112]` it fails and names that colour.

## 4.1 The C interface and the C# wrapper

6 of 6 tests: the same bytes as the library's own function; a cancel in the middle and at the end; a terrain of
another area, a city file and a terrain file cut in half, a terrain file in place of the city file, an unknown flag,
a panic; a result beyond the limit, with the limit set to 1 000 bytes in place of 4 GiB; a refused start; one
notification after the end. The header compiles alone as C and as C++ without a warning.

A C# program with `terrabake_glb.dll` alone, Tokyo with its terrain:

| Step | Result |
|---|---|
| City and terrain into a GLB and two notices, by the lines of `glb/README.md` | 177 985 492 bytes, 3.22 s with the reading and writing |
| Again with one thread, the caller's array wiped after the start | the same bytes |
| Terrain of Bangkok; the city file cut in half | refused with the library's message |
| Cancelled 0.32 s after the start | no result, ended 0.06 s later |
| Application domain unloaded while an export runs | 0.03 s, and an export after it gives the same bytes |

## 4.2 Threads

One and eight threads give the same SHA-256 for Osaka and Boston on terrain, and the same bytes on golden files,
flat in both forms and on terrain.

## 4.3 The package

`tools/package-native.ps1 -Glb` stages the library (7 845 376 bytes), the program (7 692 288), the header, the wrapper,
`README.md`, `LICENSE`, `DATA-LICENSE.md`, `THIRD-PARTY-NOTICES.md` and the licence texts of 58 crates, 16 155 672 bytes
in all. In a folder outside the repository with nothing but Windows on the `PATH` both command lines of `README.md`
and the C# program run, and program and library give Tokyo on terrain with the same SHA-256. The licence check with
`glb/Cargo.toml` in it passes, 2 of 2; no copyleft.

## 5.1 Views, camera and switches

| Check | Result |
|---|---|
| Named views, `&cam=`, the area's overview by itself, keys and mouse | as with a city file |
| Switches, `&layers=`, `&hide=`, `&trees=` | one for each layer that holds anything |
| A layer of the ground switched off | painted as bare ground, since nothing lies under it |
| Other looks | not offered |
| A GLB of another origin | drawn as it is, seen whole, without views and switches |
| Boston's overview on terrain | open in 1.0 s; the page draws all trees in one call: no frame over 8.3 ms, where a call for each took 15.1 ms |

Opened by hand on terrain, a view whose middle lies on a road or over a trench finds the ground's height beside
it: in 11 of the 52 views 1 mm to 0.3 m off, which moves the picture by up to about half a pixel. The comparing
tool sets both cameras alike.

## 5.2 The comparing tool

`viewer/tools/compare-glb.mjs`, 6 of 6 tests on pictures made in memory. The box of the counters is left out.

## 5.3 Every named view from both files

The share of the pixels that differ, in per cent; the limit of the spec is 0.5. "As seen" is what people get: from
afar the viewer widens and pales what is thinner than 1.5 pixels and leaves out houses under 10 m, which a file
cannot. The last column is the city file against itself with and without that. "m a pixel" is at the middle of the
picture. Without template trees and without the mapped trees.

| 52 views each | Flat, as they are | On terrain, as they are | Flat, as seen | On terrain, as seen |
|---|---:|---:|---:|---:|
| within 0.5 % | 52 | 49 | 37 | 32 |
| worst | 0.236 | 0.615 | 1.804 | 3.117 |
| under 1 m a pixel (39 views), within | 39 | 36 | 34 | 31 |

As the files are, 101 of 104 pictures hold the limit; as seen, 69 of 104.

| Area | View | m a pixel | Flat, as they are | Flat, as seen | On terrain, as they are | On terrain, as seen | City file alone, flat, on terrain |
|---|---|---:|---:|---:|---:|---:|---:|
| Bangkok | overview | 14.65 | 0.236 | 1.804 over | 0.240 | 2.385 over | 5.414, 5.950 |
| Bangkok | river-bridges | 0.75 | 0.022 | 0.101 | 0.070 | 0.160 | 0.081, 0.091 |
| Bangkok | rama8-bridge | 0.91 | 0.019 | 0.291 | 0.052 | 0.336 | 0.268, 0.285 |
| Bangkok | elevated-rail | 0.58 | 0.028 | 0.132 | 0.082 | 0.193 | 0.114, 0.123 |
| Bangkok | markings | 0.21 | 0.013 | 0.028 | 0.260 | 0.276 | 0.016, 0.017 |
| Bangkok | expressway | 0.75 | 0.047 | 0.612 over | 0.165 | 0.731 over | 0.581, 0.591 |
| Bangkok | canals | 0.75 | 0.010 | 0.231 | 0.160 | 0.392 | 0.227, 0.240 |
| Bangkok | viaduct-edge | 0.50 | 0.001 | 0.001 | 0.099 | 0.099 | 0.000, 0.000 |
| Bangkok | old-town | 1.16 | 0.039 | 0.425 | 0.072 | 0.510 over | 0.392, 0.449 |
| Bangkok | seam-river | 0.50 | 0.018 | 0.045 | 0.141 | 0.170 | 0.029, 0.031 |
| Tokyo | overview | 14.65 | 0.172 | 1.589 over | 0.204 | 2.822 over | 6.152, 7.056 |
| Tokyo | palace-moats | 2.15 | 0.051 | 1.314 over | 0.283 | 1.513 over | 1.284, 1.283 |
| Tokyo | tokyo-station | 0.75 | 0.108 | 0.781 over | 0.222 | 0.836 over | 0.708, 0.669 |
| Tokyo | shuto-expressway | 0.66 | 0.037 | 0.253 | 0.134 | 0.357 | 0.225, 0.238 |
| Tokyo | marunouchi-towers | 0.99 | 0.076 | 0.871 over | 0.232 | 0.961 over | 0.807, 0.782 |
| Tokyo | chidorigafuchi-portal | 0.35 | 0.015 | 0.103 | 0.615 over | 0.682 over | 0.089, 0.073 |
| Tokyo | hama-rikyu-expressway | 0.43 | 0.018 | 0.247 | 0.186 | 0.367 | 0.226, 0.199 |
| Tokyo | palace-walls | 0.54 | 0.019 | 0.361 | 0.584 over | 0.857 over | 0.348, 0.296 |
| Tokyo | aoyama | 1.08 | 0.033 | 0.420 | 0.294 | 0.639 over | 0.391, 0.374 |
| Tokyo | dense-houses | 0.37 | 0.039 | 0.081 | 0.127 | 0.166 | 0.044, 0.040 |
| Tokyo | markings | 0.21 | 0.004 | 0.004 | 0.028 | 0.028 | 0.000, 0.000 |
| Tokyo | viaduct-edge | 0.50 | 0.020 | 0.025 | 0.179 | 0.183 | 0.006, 0.004 |
| Tokyo | seam-expressway | 0.50 | 0.012 | 0.028 | 0.040 | 0.059 | 0.017, 0.020 |
| Osaka | overview | 14.65 | 0.155 | 1.481 over | 0.168 | 3.117 over | 7.390, 8.624 |
| Osaka | nakanoshima | 1.82 | 0.032 | 0.866 over | 0.088 | 0.951 over | 0.846, 0.893 |
| Osaka | castle-moats | 1.33 | 0.041 | 1.629 over | 0.359 | 1.871 over | 1.607, 1.604 |
| Osaka | dotonbori | 0.75 | 0.015 | 0.127 | 0.022 | 0.142 | 0.120, 0.127 |
| Osaka | castle-walls | 0.62 | 0.027 | 0.727 over | 0.573 over | 1.172 over | 0.704, 0.645 |
| Osaka | minatomachi | 0.43 | 0.002 | 0.014 | 0.017 | 0.030 | 0.012, 0.015 |
| Osaka | yodogawa-portal | 0.43 | 0.019 | 0.034 | 0.100 | 0.120 | 0.016, 0.019 |
| Osaka | nakanoshima-line | 0.35 | 0.004 | 0.072 | 0.312 | 0.368 | 0.067, 0.056 |
| Osaka | west-waterfront | 1.49 | 0.085 | 1.014 over | 0.106 | 1.087 over | 1.006, 1.060 |
| Osaka | markings | 0.21 | 0.002 | 0.002 | 0.231 | 0.231 | 0.000, 0.000 |
| Osaka | viaduct-edge | 0.50 | 0.001 | 0.001 | 0.008 | 0.008 | 0.000, 0.000 |
| Osaka | seam-river | 0.50 | 0.012 | 0.153 | 0.077 | 0.225 | 0.137, 0.147 |
| Kamikochi | overview | 14.65 | 0.002 | 0.244 | 0.073 | 0.328 | 0.245, 0.258 |
| Kamikochi | kappa-bridge | 0.50 | 0.003 | 0.125 | 0.242 | 0.332 | 0.119, 0.099 |
| Kamikochi | taisho-pond | 0.91 | 0.003 | 0.213 | 0.162 | 0.346 | 0.208, 0.203 |
| Kamikochi | forest-trails | 0.75 | 0.001 | 0.079 | 0.199 | 0.265 | 0.077, 0.074 |
| Kamikochi | streams | 0.99 | 0.001 | 0.173 | 0.074 | 0.194 | 0.170, 0.137 |
| Kamikochi | slope-road | 0.25 | 0.001 | 0.001 | 0.196 | 0.196 | 0.000, 0.000 |
| Kamikochi | seam-switchback | 0.50 | 0.000 | 0.023 | 0.070 | 0.085 | 0.022, 0.021 |
| Kamikochi | slope-corner | 0.41 | 0.001 | 0.018 | 0.145 | 0.147 | 0.016, 0.003 |
| Boston | overview | 14.65 | 0.103 | 1.395 over | 0.123 | 1.560 over | 4.298, 4.359 |
| Boston | financial-district | 0.99 | 0.130 | 1.126 over | 0.439 | 1.395 over | 1.048, 1.014 |
| Boston | boston-common | 1.24 | 0.118 | 0.839 over | 0.276 | 0.928 over | 0.723, 0.689 |
| Boston | charles-river | 1.16 | 0.107 | 0.611 over | 0.249 | 0.753 over | 0.514, 0.531 |
| Boston | back-bay | 0.75 | 0.069 | 0.396 | 0.269 | 0.556 over | 0.344, 0.312 |
| Boston | markings | 0.21 | 0.032 | 0.033 | 0.087 | 0.088 | 0.000, 0.000 |
| Boston | seam-river | 0.50 | 0.011 | 0.089 | 0.176 | 0.241 | 0.076, 0.068 |
| Boston | seam-harbour | 0.50 | 0.016 | 0.048 | 0.143 | 0.181 | 0.032, 0.038 |
| Boston | hill-corner | 0.41 | 0.024 | 0.064 | 0.407 | 0.445 | 0.041, 0.047 |

- The three over the limit as they are, Tokyo chidorigafuchi-portal and palace-walls and Osaka castle-walls on
  terrain, have one cause. Where a road lies in a cut of the terrain, up to 4 to 6 m under the ground as drawn, the
  viewer pulls the road and the faces of its banks toward the eye and paints them over the ground in front of them.
  With a depth buffer the near bank hides them; no geometry shows both. The same is the largest patch of Osaka
  markings, Osaka nakanoshima-line and Boston financial-district.
- Bangkok markings: a roof no higher than the road beside it. The viewer lays the roof over the road, the file shows
  the higher of the two.
- The overviews: single pixels all over the city, where edges fall otherwise on the points of a pixel.
- The sky shows through in 49 pixels of the 52 pictures on terrain and in 2 of those flat, nearly all of them the
  slivers named in 3.1.
- Looked at: the 20 pictures over 0.2 % one by one, all 104 on one sheet.

### With the joints of the roads

The export joins roads as the viewer does (5.8). The 104 views again, as they are, without template trees:

- Flat: 52 of 52 within 0.5 %.
- On terrain: 49 of 52. Over it are Tokyo chidorigafuchi-portal 0.609 %, Tokyo palace-walls 0.584 % and Osaka castle-walls
  0.572 %, where a road lies in a cut and its near bank hides it in the GLB, as before.
- Five of the 104 and four forks near by were looked at, the others judged by their share.

## 5.4 With three.js alone

A page with three.js 0.187.0, its loader and the file's own materials, one sky light and one sun, nothing of the
viewer. The overview and one near view of the five areas, on terrain and flat, 20 pictures, each looked at: every
layer is there in its colours, with no stripes in water, green or roads and no holes.

| Area, on terrain | Opened in | Draw calls, overview | Near view |
|---|---:|---:|---:|
| Bangkok | 0.7 s | 14 397 | river-bridges 1 574 |
| Tokyo | 5.6 s | 8 448 | chidorigafuchi-portal 1 017 |
| Osaka | 2.5 s | 7 864 | castle-walls 1 263 |
| Kamikochi | 0.1 s | 317 | taisho-pond 87 |
| Boston | 1.0 s | 14 062 | boston-common 4 626 |

Each mapped tree is a node that shares one mesh, about 90 bytes, and such a program draws each by itself. Without them
Boston takes 1 256 calls. With `--trees` Kamikochi holds 218 228 of them.

## 5.5 GLBs in the list, 5.6 files of this computer, 5.7 the three looks

In the window of the desktop client and in Edge, on the final code, by presses and by files dropped as a browser reports
them; nothing on the console:

| What | Result |
|---|---|
| The list with five areas and their GLBs | a link `GLB` on each of the five cards |
| `GLB` on Tokyo's card pressed; model, plain, natural | drawn on its terrain in each |
| Terrain switched off and on | drawn flat, and on it again |
| Kamikochi's GLB dropped onto that map; its model look | drawn |
| Boston's city file and terrain file dropped together | drawn on the terrain |
| Osaka's GLB chosen by the button of the list | drawn |
| A terrain file alone dropped onto a map (Edge) | told that it needs its city file; the map stays |
| `&shapes=1` and `All looks →` (Edge) | the shapes, then the map from the same place |
| A GLB drawn light, as on a telephone (Edge) | drawn, model look too |

Tokyo's first picture in the client, three rounds by turns: city file 1.75, 1.78, 1.71 s before the client read parts of a
file and 1.75, 1.75, 1.74 s after; the GLB 3.23, 3.29, 3.20 s and 1.80, 1.76, 1.81 s. Of its 186 MB 9 are read.

What the two files in it add: Tokyo 8.0 MB (4.5 %), Osaka 7.9 (4.6 %), Bangkok 5.9 (4.2 %), Boston 5.4 (5.0 %), Kamikochi 4.3 (28.6 %).
The Khronos validator says of Tokyo's, Boston's and Kamikochi's: 0 errors, 0 warnings, 2 infos, that no part of the scene uses them.

## 5.8 The joints

Against the viewer's own modules, five areas flat and on terrain and twelve made-up towns:

| What | Counted in the five areas | Result |
|---|---|---|
| Meeting points, who goes on, square ends, the room of roads | 218 951 points, 548 031 members | equal to the last bit |
| Joined at first, then kept | on terrain 211 759 and 210 024; flat 212 086 and 211 217 | the same points |
| Cuts, off the ground and on it in three looks | on terrain 6 813 and 183 861; flat 9 026 and 185 060 | within 1e-7 m |
| Triangles of the ribbons | 2 201 768 on terrain, 977 357 flat | within 0.34 mm |
| Triangles of the bodies | 411 978 on terrain, 417 925 flat | within 0.34 mm |
| Piers | 43 815 on terrain, 43 828 flat | within 1 mm |

- The golden files hold no meeting point, so the made-up towns are what the tests keep.
- The export closes the ends of trenches with a wall where nothing goes on, 392 triangles, as before.
- Tokyo, shapes only, middle of seven: on terrain 2.07 → 2.17 s, flat 0.98 → 1.09 s.

## 6.1 Documents

Every command of `docs/glb.md` ran as written, and so did the commands the other documents gained: the test on real
maps (Boston and Kamikochi, 25 s) and the comparing tool. Two neighbouring tiles of Tokyo with their terrain became
two GLB files whose `origin_m` are 500, 500 and 1 500, 500.

## 6.2 Checks

| Check | Result |
|---|---|
| `cargo fmt --check`, clippy with `-D warnings`, the tests of `glb/` by its own manifest | exit 0; 76 tests pass, one more needs real maps and ran by itself |
| `node --test "viewer/**/*.test.mjs"` on the changed viewer | exit 0; 691 tests pass |
| On the branch with everything in its place: `cargo fmt --check`, clippy with `-D warnings` and the tests of the workspace, the same three for `glb/` by its own manifest, `node --test "viewer/**/*.test.mjs"` | all exit 0 |

With the joints, the three looks and the parts of a file: the tests of `glb/`, 840 of the viewer's and those of the workspace pass,
`cargo fmt` and clippy find nothing.

## Decisions

- The ground is cut by code of its own on whole millimetres and not with `i_overlay` (design, 3).
- On terrain a road lies level across with upright faces beside it, as in the plain look (design, 3).
- Outlines are cut by the project's own code, B (2.4).
- 32 bits is the default form, `--small` an option (2.5). `--small` counts in halves of the file's unit: with whole
  units 8 of the 52 views on terrain were over the limit, with halves 5.
- Colours are the viewer's numbers unchanged: its bytes stand for linear light, as a GLB's do.
- A primitive holds at most 65 535 vertices, so that its indices take 16 bits.
- Mapped trees stay nodes that share one mesh. One mesh per square would take 420 bytes a tree in place of about 90
  (computed), with at most 36 draw calls an area.
- `ground` and `template_trees` are the two layers without a like in the city file.
- The program names the notices `<area>.glb.NOTICE.txt` and `<area>.glb.terrain.NOTICE.txt`, since `<area>.NOTICE.txt`
  beside a baked file is the bake's own, and adds that notice's text to its own.
- `&asis=1` was added to the viewer, so that the files can be compared and not its drawing from afar.

## Not tested

- Programs and engines other than three.js, among them Blender, Unity, Godot and Unreal.
- Tiles of the world's grid; areas above 10 x 10 km; terrain whose spacing does not divide the 20 m of the drawn
  ground.
- A real result above 4 GiB: only with the limit lowered.
- Linux, postponed by the project's rules, and so the same bytes on another system.
- The infrastructure layer on terrain in the 52 views; there its meshes and the five places near towers were compared.
- Walls cut at the edge of a real tile: one golden tile and a made-up line only.
- `--small` as seen, with template trees, and by eye.
- The release archive `terrabake-glb-Windows-x64.zip`: the package it holds was staged and run, the archive not made.
- A telephone or tablet, a graphics card of another maker, a browser but Edge, the memory a page with a GLB takes.
- Cut tiles of a set with joints; the peak of the memory of an area with joints but by the table in the document.
- Files dropped by hand: the browser was told of them by its debugging port.
