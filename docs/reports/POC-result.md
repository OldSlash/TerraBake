# Proof of concept: result

The end of the first phase of 3DMap: a bake from Overture Maps data into one city file per
area, read back by two independent readers and drawn by a minimal viewer. This report
gives what was built, the numbers measured on a clean run, what went wrong, the licence
position, what a version 1 must do, and a recommendation on three decisions that are the
owner's: a rewrite in Rust, the scope of v1, and when Linux support starts.

## The run

- Machine: Windows 11, Intel Core Ultra 9 275HX, NVIDIA GeForce RTX 5090 Laptop GPU;
  Python 3.14.4, Node 24.14, Microsoft Edge 158.0.4370.33 without a window for the
  screenshots (viewport 1600 × 1000 at scale 1, WebGL through ANGLE on Direct3D 11).
- Data: Overture release 2026-11-18.0 (schema 2.0.0), five boxes of about 10 × 10 km
  (`areas/*.toml`): central Bangkok, Tokyo around the Imperial Palace, Osaka, Kamikōchi
  and the Hotaka range, Boston.
- Settings: `bake.toml` as committed (unit 0.1 m, block 2 km, zstd level 19, forest from
  land cover at its finer level, no single-tree layer, tree spacing 20 m).
- Every number below is measured on this machine, from an output of the tools that
  anyone can produce again from the same release: the bake report that `citybake bake`
  writes next to each city file (`<area>.report.json`), the record `shots.json` that
  `node viewer/tools/shoot.mjs` writes with its screenshots, and a `cProfile` run of
  `citybake bake tokyo`. Being map data or made from it, these outputs stay out of git;
  `docs/ARCHITECTURE.md` describes the commands and what they write.

## What the file holds

| Layer | Code | What |
|---|---:|---|
| `buildings` | 1 | footprints with holes, height and lower height in dm, height source, group, parts flag |
| `segments` | 2 | roads and rail, whole, with spans for bridge, tunnel, drawing order and width |
| `water_areas` | 3 | water polygons merged into one seamless set, islands kept |
| `water_lines` | 4 | rivers, streams, canals, drains and ditches given as lines, with their kind |
| `green_areas` | 5 | park, grass and forest, each merged on its own |
| `trees` | 6 | trees mapped one by one (off in this run) |

Template trees are not stored: every reader places them in forest by an integer rule.
The format is specified in `openspec/specs/city-file-format/spec.md`.

## Numbers per area

**File size by layer** (bytes stored, from `sizes` of each report; the header is the
file's metadata with the row group table):

| Area | File bytes | buildings | segments | water_areas | water_lines | green_areas | Header |
|---|---:|---:|---:|---:|---:|---:|---:|
| Bangkok | 3 746 253 | 2 686 492 | 684 558 | 73 810 | 45 744 | 67 470 | 188 179 |
| Tokyo | 4 984 996 | 3 566 424 | 1 056 447 | 59 034 | 34 687 | 78 689 | 189 715 |
| Osaka | 5 608 179 | 4 376 816 | 870 069 | 52 908 | 24 800 | 82 980 | 200 606 |
| Kamikōchi | 229 629 | 17 964 | 57 703 | 8 649 | 29 733 | 15 846 | 99 734 |
| Boston | 2 688 530 | 1 462 812 | 885 308 | 40 972 | 21 556 | 118 932 | 158 950 |

**Features and bytes per feature** (from `layers` and `sizes`):

| Area | Buildings | Segments | Water areas / lines | Green | Bytes per building | per building vertex | per line vertex | per km² |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| Bangkok | 191 673 | 42 952 | 806 / 605 | 1 311 | 14.0 | 3.10 | 4.96 | 37 482 |
| Tokyo | 221 811 | 72 138 | 392 / 316 | 1 592 | 16.1 | 3.22 | 4.85 | 49 843 |
| Osaka | 274 575 | 67 229 | 463 / 95 | 1 975 | 15.9 | 3.23 | 4.77 | 56 009 |
| Kamikōchi | 62 | 381 | 10 / 117 | 28 | 289.7 | 36.59 | 8.17 | 2 296 |
| Boston | 73 265 | 54 954 | 112 / 103 | 2 873 | 20.0 | 3.43 | 5.05 | 26 888 |

Kamikōchi's figures per feature are dominated by the fixed cost of the Parquet footer and
the header (99 734 of 229 629 bytes).

**Bake time per step and memory** (seconds from `steps_seconds`, the main steps only;
memory is the peak of Python's `tracemalloc` and of Arrow's allocator, not the resident
size):

| Area | Total s | read | spans | clip | merge | simplify | round | clean | validate | encode | Memory MiB (tracemalloc / Arrow) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| Bangkok | 11.4 | 0.42 | 1.25 | 1.16 | 0.23 | 0.45 | 0.64 | 0.39 | 0.85 | 3.04 | 322 / 82 |
| Tokyo | 16.6 | 0.57 | 2.15 | 2.12 | 0.19 | 0.63 | 0.83 | 0.96 | 1.04 | 4.02 | 427 / 101 |
| Osaka | 17.5 | 0.66 | 1.68 | 1.84 | 0.20 | 0.67 | 0.97 | 0.83 | 1.24 | 4.83 | 509 / 125 |
| Kamikōchi | 0.3 | 0.05 | 0.09 | 0.03 | 0.00 | 0.00 | 0.00 | 0.00 | 0.00 | 0.08 | 46 / 19 |
| Boston | 10.5 | 0.38 | 1.63 | 1.53 | 0.36 | 0.29 | 0.62 | 0.68 | 0.39 | 1.92 | 222 / 55 |

The largest step is encoding at zstd level 19 (Tokyo 4.0 of 16.6 s). "spans" includes
reading the segments' rules and placing their boundaries, and the check of every fifth
segment's boundaries against `geographiclib`; "clip" includes clipping every layer.

**Viewer at the overview** (every layer, from `shots.json` of the final run; the frame
rate was sampled six times a second apart in the same headless browser):

| Area | Ready ms | Draw calls | Triangles | Geometry MiB | Frame rate |
|---|---:|---:|---:|---:|---:|
| Bangkok | 1 539 | 71 | 2 562 450 | 69.7 | 120 |
| Tokyo | 1 676 | 75 | 3 437 253 | 90.5 | 120 |
| Osaka | 1 763 | 76 | 3 834 177 | 107.0 | 120 |
| Kamikōchi | 385 | 34 | 7 439 447 | 13.9 | 120 |
| Boston | 1 713 | 67 | 1 802 084 | 40.4 | 120 |

120 frames per second is the headless browser's cap, not a measured limit; this machine's
GPU is fast, and a window on a weaker GPU was not measured. Kamikōchi's triangles are
mostly its 218 205 template trees.

**Python's share.** Under `cProfile`, 80 % of the Tokyo bake's time (15.0 of 18.8 s) is
spent in Python-level functions, the rest in C and C++ libraries called from them; by
file, the most in the segment layer (5.0 s: rules read one segment at a time), then
`geographiclib` (1.6 s, the placement check), the geometry steps (1.6 s) and the span
code (1.0 s). The profiler's own cost per Python call inflates this share. Change 03
measured, on the format candidates alone, 15 to 20 % (writing) and 59 to 72 % (reading)
in Python for the container of its own. The profile was taken over the whole bake, not
step by step.

## The pictures

Pictures are not kept in the repository. On the final run every named view of every area
was looked at and passed. To see them, bake the areas and open a view in the viewer, or
serve the repository and take one screenshot per named view:

```powershell
.\target\release\citybake.exe bake --all
node viewer/tools/shoot.mjs --all
```

The tool writes the PNG files to `data/screens/<run>/`, each with the file's credit line
and hash at the bottom.

## What went wrong, and what is left

Found and fixed during the phase:

- pyarrow 26 aborted the process, and hyparquet did not finish, on some damaged files.
  Both readers now check the Parquet footer themselves first (the Python reader also
  rebuilds it); randomized damage gives a value or the format's error.
- DuckDB's remote reads of the nested segment columns took 413 s against pyarrow's 21 s;
  the fetch reads with pyarrow.
- A named view aimed a long rail segment at its bounding-box centre, 2.4 km off the line;
  lines are aimed at their point nearest to a reference point.
- Short bridges were drawn as peaks; decks are flat and the ramps lie on the roads
  leading onto them.
- One geodesic problem per edge made the Tokyo bake 34 s; edges are measured with the
  ellipsoid's radii (equal to within 1e-6 of the length), `geographiclib` checks them.
- The final clean run showed every file written at zstd level 8, not 19: the green
  settings had reused a variable name and overwritten the level. Fixed with a test; the
  files shrank by 5 % (Kamikōchi) to 16 %, the pictures did not change above the credit
  strip.

Known issues for the owner:

- Bangkok's `expressway` view does not frame a place where decks stack; Tokyo's
  `shuto-expressway` shows stacking.
- The private palace grounds in Tokyo are residential land use in the data; they show
  green because land cover forest covers them.
- `has_parts` buildings are drawn as one block as tall as their tallest part.
- Land cover forest comes from a 10 m raster: its edges are blocky at close range.
- The city file format changed during the phase without a version change (layer names,
  list columns, new layers); nothing was published, so no older reader exists.

## Licence position

- **Baked files** are databases derived from ODbL data and are themselves under ODbL 1.0.
  Each file carries its credit line, built from the sources of its own features, and a
  notice file goes next to it. Shipping a baked file means: the ODbL notice, the credit,
  and the offer of the file itself (or the means to make it) to anyone who gets it.
- **In a game**, the open question is where the database ends: a city file shipped with
  a game is a derived database under ODbL; whether pictures and play made from it are
  produced works (credit only) or the whole game is a derived database is not settled by
  the licence's text and needs legal advice before shipping. The land cover forest also
  owes CC BY 4.0 credit to ESA WorldCover; TomTom's segment data comes under ODbL through
  Overture.
- **The tool** is MIT. Everything it depends on is under licences that oblige nothing but
  notices, except GEOS (LGPL-2.1) inside Shapely: whoever hands the tool on with GEOS
  must pass on the LGPL text, say that GEOS is used, and let the receiver replace it.
  `THIRD-PARTY-NOTICES.md` lists every package and what is owed.

## What v1 must do

1. **Partial loading**: read only the blocks in view, by the row group table that every
   file already has.
2. **Levels of detail**: coarser forms of buildings and lines for distance; the header
   has room for them.
3. **Picking**: from a point on screen back to the feature and its Overture id (the
   bake already writes the id table on request).
4. **The road graph**: connectors and segment ends as data, for routing and for lining
   up ribbons at junctions.
5. **Building parts**: draw `building_part` features instead of the parent where they
   exist.
6. **Terrain**: an elevation model under the mountain area; Overture has none.
7. **Better heights**: most buildings in Asia use the fallback height; floors and class
   rules per region.
8. **Places**: names and points of interest.
9. **Linux support**, with the same checks as on Windows.
10. A format version policy and a published format spec, before any file leaves the
    project.

## Recommendations

- **Rust rewrite: not now.** The bake takes 0.3 to 17.5 s per area of 100 km² on this
  machine, and most of the remaining time is in clear places: zstd at level 19 (up to
  4.8 s), per-segment rule reading in Python, and the geodesic check. These can be cut in
  Python first (vectorised rule parsing, a lower level for drafts). A Rust rewrite pays
  when areas grow to whole cities or regions and the bake must run on a player's machine;
  it should then be compared with this version on the same five areas, as planned.
- **v1: partial loading, picking and building parts first.** They decide whether the
  format serves a game; terrain and the road graph are larger and can follow. Freeze the
  format with a version number once partial loading works.
- **Linux: start with v1.** The code uses nothing Windows-only, but nothing has run on
  Linux; adding it now, while the code is small, costs a CI-like check run on one
  machine, and it guards the game's later builds.

## What was not tested

- Linux, and any machine but this one; browsers other than Edge 158; a windowed browser
  for the screenshots; frame rates on weaker GPUs.
- Releases other than 2026-11-18.0, and areas other than the five.
- Tree placement in a reader other than the viewer and the Python test implementation.
- The forest sources not chosen and the `trees` layer on real data (unit tests only).
- The `has_parts` drawing, partial loading and every v1 item above.
