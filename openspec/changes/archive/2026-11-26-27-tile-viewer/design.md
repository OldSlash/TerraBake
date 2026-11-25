# Design

## Context

See proposal.md for why. What exists, read in the code at `935f1da` and in the planned
changes this one builds on:

- `viewer/main.js` reads one city file with `viewer/reader.js` into layers of the reader's
  form (`featureCount`, `block`, `kind`, `partOffsets`, `vertexOffsets`, `x`, `y` as
  integer units in `Float64Array`s, `roles`, `columns`) and hands each layer to a pure
  builder: `mesh.js` (buildings, one mesh per block of the file, `featuresByBlock`),
  `segments.js`, `water.js`, `green.js`, `landuse.js` (by kind code, then index),
  `walls.js`, `markings.js`. Every builder turns units into metres as `x * unit`. Template
  trees are placed by `placeTrees` on cells counted from the layer's (0, 0) and kept clear
  of the ribbons, water, buildings and open land use of the same file.
- At a part's ends: `segments.js` puts a portal where a trench reaches the part's first or
  last vertex below the ground (`before`/`after` are true there); `walls.js` closes an open
  line with two end faces; ribbons end square (the miter of an end vertex is perpendicular
  to its edge). `markings.js` starts `dashes` at 0 at every marked stretch and measures
  along each offset line.
- three.js 0.187 sorts opaque meshes by render order, material, the depth of their
  bounding sphere's centre, then id (`painterSortStable` and the sort in
  `viewer/vendor/three/three.module.js`), and draws with the depth function "less or
  equal" by default (`viewer/vendor/three/three.core.js`): of two equal depths the later
  wins.
- `viewer/folders.js` lists folders and `.city.parquet` files; `viewer/tools/shoot.mjs`
  shoots the `file` of each area in `viewer/views.json` and compares above the credit
  strip, whose top it reads from the page.
- Change 23 counts the tree grid of `?treestep=` from the file's coordinate origin; change
  24 makes that origin the area's anchor, gives `system` and `extent_m`, and converts the
  camera with `viewer/projection.js`. Change 25 gives tile files (one block, the header's
  `tile` object, no `area`), the piece columns `line_key` (a BigInt in `reader.js`),
  `piece_start_dm`, `cut_start` and `cut_end`, spans of one vertex at a code-2 cut, and
  border edges recognised by their coordinates. Change 26 gives
  `data/baked/<area>/index.json` (common fields, a `city` part listing each tile with its
  file, bytes, SHA-256 and credit line), strip folders `data/baked/grid/<strip>/`, the
  join rule of `tile-join`, and the joined file with `tile_grid`. Where this design names
  a field or function of 23 to 26 it means theirs, whatever their final names (task 1.2).
  Change 28 comes after this one and drapes sets on terrain tiles with the scene
  translation and the joined cut lines described here.

## Goals / Non-Goals

**Goals:**
- A set loaded whole is drawn from the same buffers, in the same order, as its joined
  file, so that any difference in their pictures is a seam fault.
- Nothing drawn at a cut: the picture of a tile border is the picture of no border.
- A bound on the tiles held, and so on memory and draw calls, for a set of any size.
- Every new rule a pure function tested under Node, like the viewer's other rules.

**Non-Goals:**
- Loading tiles one by one inside a window, levels of detail, terrain, two strips at once.
- Any speed target; times and frame rates are recorded.

## Decisions

### A set is opened by its index's link in `?file=`

`?file=…/index.json` opens a set; a name ending in `.city.parquet` opens a file as today.
Read: `params.js`, `folders.js` and `main.js` key the back link (`folderOf`), the folder
list's links (`mapAddress`) and the terrain file on `?file=`, and every choice of the list
is an address. Alternative considered: a parameter `?set=`; rejected because every one of
those places would need a second case, and a set and a file are both "the map shown".
A dropped `index.json` is refused: its tiles have no base link to be fetched from.

### Tiles from the index's links, checked against the index

Each tile's link is the index's `file` for it resolved against the index's link, in the
link's form (`new URL(file, index)` for the fetch; the folder list's rule for what is
shown). All chosen tiles are requested at once; the browser keeps six connections per host
and `python -m http.server` answers in threads (read: `test()` in the standard library's
`http.server` uses `ThreadingHTTPServer`, HTTP/1.0). Each tile's bytes and SHA-256
(`crypto.subtle.digest`, already used for the file's hash in `main.js`) must equal the
index's, and its `tile` object, `system` and `unit_m` the index's; the join of change 26
refuses a tile whose SHA-256 differs from its index in the same way. The cost of reading
many small files, measured on 2026-11-25 on the owner's machine (Node 24.14, `readCity` of
`viewer/reader.js` at `935f1da`, 100 reads each): 0.39 ms for the 4.3 KB golden
`buildings.city.parquet`, 0.76 ms for the 9.3 KB `full.city.parquet`; Tokyo's whole
5.65 MB file 876 ms once. So 100 tiles add about 0.1 s of parsing over one file (an
estimate), plus the requests; the time to the ready mark is measured per area (task 7.3).

### One scene origin, applied when the buffers are filled

The merged layers hold every coordinate less the scene origin (X₀, Y₀), exact integers in
`Float64Array`s, and every builder keeps `x * unit`; the GPU never sees the system's large
numbers and no mesh has a transform of its own. (X₀, Y₀) is the tile corner
N·⌊(i₀ + i₁ + 1) / 2⌋, N·⌊(j₀ + j₁ + 1) / 2⌋ over the loaded tiles, the same rule over a
joined file's `extent_m` and `tile_grid`, and (0, 0) for a file without a tile grid, so
Tokyo's set, its joined file and today's files all get the anchor and keep their scene
positions. Computed (float32 has 24 significant bits): within 8 km of the origin a step is
2⁻¹¹ m, about 0.5 mm; at Tokyo's latitude a strip's y is about 3.95 × 10⁶ m, where a step
is 0.25 m, so drawing a strip without a scene origin would move vertices by up to 0.12 m.
Since the subtraction is exact and the scaling is the same operation on the same integer,
a point two tiles share gets the same float32 in both. Alternatives considered: a
`position` per tile mesh (rejected: a shared point would pass through two float32 model
matrices, and change 28 needs border points bit-identical); absolute coordinates (rejected
for strips, by the figure above). The tree grid and the 2 km squares of buildings are
counted from the system's origin, so they take (X₀, Y₀) back in. With terrain on a single
file, `drape.js` builds the ground and looks up heights with the same origin, so a joined
file whose origin is not (0, 0) still lies on its terrain; a set gets terrain only in
change 28, which uses this translation for its ground meshes.

### Layers merged per name, in the reader's form

The loaded tiles' layers are concatenated into one layer per name, with the reader's
fields, the pieces of cut lines joined (next decision), every layer put in one order (see
"One order of drawing"), and two arrays per part, the cut codes at its first and last
vertex. The builders then run unchanged over one layer each, so a set takes the draw calls
of one file. Measured in changes 13 and 19 (`openspec/changes/archive/2026-11-23-13-view-bridges-and-tunnels/acceptance.md`,
`openspec/changes/archive/2026-11-24-19-road-markings/acceptance.md`): one 10 km area
draws its overview in 27 (Kamikōchi) to 47 (Osaka) calls, ready after 0.4 to 2.0 s, with
14.6 to 116.8 MB of geometry. Alternative considered: meshes per tile, kept for loading
and dropping tiles one by one; rejected because a set of 100 tiles would take about ten
draws per tile for its layers (an estimate from the meshes `main.js` builds), about 1 000,
and because the draw order would then follow the tiles, not the joined file.

### Pieces of a cut line joined as the join of change 26 joins them

Per layer, rows with a `line_key` are grouped by key and ordered by `piece_start_dm`; a
piece that ends on a cut (code 1 or 2) and the next that starts on one at the same vertex
are joined: code 1 drops the shared point, code 2 keeps it once; spans are moved by the
vertex offset, spans of one vertex at the joint dropped and equal spans meeting there
merged; heights are concatenated, an empty list standing for zeros while any piece has
heights. A piece ending at its own end (code 0) and the next starting at its own start
become two parts of one row; any other break starts a new row, like the joined file's
two rows of a line that leaves the set. This is the rule of `tile-join` ("Line pieces
joined", "Parts rebuilt"), written again in `viewer/tiles.js` because the viewer imports
nothing from `src/`; `node viewer/tools/dump.mjs --merged` prints what the viewer draws,
and `tests/test_viewer_sets.py` (real data) compares every baked set's lines, buildings
and points with its joined file's, so the two implementations cannot drift unseen.
Alternative considered: each piece drawn on its own with joints taken from its neighbour;
rejected because a code-1 cut point is rounded to the unit grid, up to half a unit's
diagonal (0.071 m at 0.1 m, computed) off the edge, so the set's roads would bend at each
of Tokyo's about 69 cuts per km² (the proposal) and differ from the joined file's, and a
code-2 joint needs the neighbour's edge for its miter anyway. Change 28 joins the same
chain for its bases and level roads.

### A cut end that is left is not an end

After joining, a code 1 or 2 remains only at a part's end whose neighbour is not loaded
or lies outside a joined file. The builders read the part's codes: `segments.js` puts a
portal there only when a span of that vertex alone of kind tunnel says a tunnel begins or
ends exactly there (change 25: such a span means it lies in the neighbouring tile when no
longer tunnel span reaches the vertex); `walls.js` draws no end face at a cut end, and a
closed ring cut into pieces is closed again by joining; ribbons, decks, trenches and walls
keep their square ends. Read: `segments.js` takes `before` and `after` as true at a part's
ends, which is right for a line's own end next to a tunnel mapped as another line and
wrong at a cut. Piers keep their rule (from each deck stretch's first vertex): a set and
its joined file start a deck stretch at the same border point, so they agree; a window's
edge may shift piers on a deck that goes on beyond it (a risk below). Without terrain
nothing like an abutment is drawn at any end; anchors at cut ends on terrain are change
28's.

### Dashes counted along the line, from `piece_start_dm`

The dash pattern (5 m dash, 5 m gap) is laid along the line's own vertices: a marked
stretch starts at the distance of its first vertex from the line's first vertex, parts in
order, plus `piece_start_dm` / 10 m when the line begins at a cut end; every offset line
takes its dash ends at the same fractions of the same edges. Read: `markings.js` restarts
`dashes` at every stretch and measures along each offset line, whose length differs at
bends; change 26 measures `piece_start_dm` as the position along the line before
simplification and rounding, in decimetres. A set loaded whole and its joined file begin
each line at the same place with the same distance, so their dashes agree exactly; a line
cut at a window's edge starts its count at that position, while the same line loaded
whole has counted along its simplified vertices to there, so the two differ by how much
simplification shortened the line before the window's edge (a few decimetres to metres on
a winding road, an estimate). Alternative
considered: restarting per stretch and taking the phase from the neighbouring piece;
rejected because the neighbour is not always loaded, and `piece_start_dm` exists for this.
This changes the dashes of every stretch that does not start at its line's first vertex,
also in single files (task 7.2 records it).

### Polygons drawn as pieces

Water, green and land use are drawn piece by piece. Read: water is one colour,
green is park and grass in one colour and forest in another, each its own mesh, and land
use is drawn by kind; within one kind no two pieces overlap (change 25 merges per kind in
a tile, tiles do not overlap, change 26 joins per kind). The pieces cover what the joined
polygon covers, share their border points bit for bit, and the joined polygon keeps every
vertex on a former border (`tile-join`), so every sample of the picture is covered by one
triangle of the same colour either way. The triangles differ in number, so the counters
differ; the comparison leaves out the counters box (see the screenshots decision). No
layer of the viewer draws a polygon's outline today; the requirement keeps a later one off
border edges. Alternative considered: merging the pieces in the viewer; rejected: the
viewer has no geometry library, and a union of its own would not be GEOS's.

### Template trees over the merged layers

`placeTrees` gets the scene origin and counts cells from the system's origin, so `?treestep=`
gives one grid across tiles and the same trees as the joined file. A candidate on a border
is kept once: read, the even-odd test in `green.js` counts an edge when it spans the
point's y (`>` at both ends) and the point lies strictly left of it, so a point on a
piece's west or south border is inside and on its east or north border outside, the
ownership of change 25. Clearances are built from the merged ribbons, water, buildings and
open land use, so a neighbour's road or overhanging building keeps trees off. Trees are
sorted by their cell (j, then i) before they become instances. Alternative considered:
trees per tile with clearances from a margin of neighbouring tiles; rejected because the
merged layers already hold every neighbour that is loaded.

### One order of drawing

Every merged layer is sorted by its features' content: the vertices in order, then the
parts, the kind and the layer's columns; land use keeps its order by kind, within a kind by
that order. Measured on 2026-11-25 on the owner's machine (Node 24.14, the files baked on
2026-11-24): sorting every layer by its vertices took 30 ms (Boston, 156 025 features) to
82 ms (Osaka, 370 161), against 362 to 876 ms to read the files. Read why it matters: ground
ribbons are stably sorted by level and class rank, and ranks are shared by classes of
other colours (rank 7, footway and steps, in every test area; rank 17, the rail classes,
with four to seven colours per area; rank 4 in Bangkok, counted with `segmentStyle` on the
same files), so where two such ribbons overlap the feature order picks the colour; bodies
and buildings with equal depths go to the later under "less or equal". Alternative
considered: putting a set's features into its joined file's order (blocks of
`[format] block_m` along the Morton curve, ties by Overture id); rejected because the
viewer has no ids and would follow the bake's sort rule. This changes the drawing of ties
in single files too (task 7.2 records it).

### Buildings in 2 km squares by the centre of their box

`mesh.js` groups buildings by the 2 000 m square of the system's origin that holds the
centre of their box (half the sum of the extremes, rounded down, in units), not by the
file's block. Read: a tile file has one block (change 25), so grouping by block would give
one mesh per tile, 400 at 500 m; a joined file's blocks are squares of `[format] block_m`
(2 000 m) from the origin by the same centre, with features wider or taller than a block in
block −1 (`src/citybake/blocks.py`), and no building comes near that: the largest side is
887 m (Kobe; measured on 2026-11-25 on the city files of 2026-11-24 read with
`citymap.read_city`). So a joined file keeps its building meshes, and a set gets the same
ones; three.js then sorts them by the same bounding spheres. Alternatives considered: one
mesh per tile (rejected, above); one mesh for all buildings (rejected: close views would
lose frustum culling).

### Whole sets and windows

A set no wider and no taller than `?window=` (10 000 m) is loaded whole; every test area is
10 km. A larger one is loaded in a window: the tiles whose centres lie within half the
window of the camera's target on both axes, at most 11 × 11 = 121 tiles of 1 km
(computed), merged and drawn as a whole set. When the target moves more than a quarter of
the window from where the window was chosen, the tiles of the new window are fetched
(those already held are kept), the merged layers and meshes are built anew with the new
window's scene origin, the camera is moved by the change of origin, and the old meshes
are disposed of only then; the tiles outside are dropped. Memory is thus that of one
10 km area: 14.6 to 116.8 MB of geometry in the test areas (changes 13 and 19, above), and
the parsed tiles of one window, about two during a move. A new window takes about one
area's time to the ready mark, 0.4 to 2.0 s (an estimate from change 19's record);
measured on the Bangkok set (task 7.5). Alternatives considered: streaming single tiles
with meshes per tile (rejected for now: draw calls and draw order, above); a bound in bytes
from the index (rejected: geometry per file byte ranges from about 19 times in Osaka to
about 49 times in Kamikōchi, whose trees come from forest polygons; an estimate from change
13's geometry and the sizes of the files baked on 2026-11-24).

### Credit and identity of a set

The credit is built from the loaded tiles' header attribution lines, split at `"; "`:
the first credit (Overture with its release) once, then the others merged so that each
tile's order is kept, ties in the order the index lists the tiles. Read: `attribution_line`
in `src/citybake/pipeline.py` joins Overture's credit and the datasets' credits with
`"; "` in the order of `src/citybake_cli/attribution.toml`, whose credits contain no
`"; "`; change 26 builds each tile's line from its own features. Alternative considered:
the credit lines of the index; the same text, but the headers are what was checked by
SHA-256. Change 26's index has no line for the whole set, which change 28 assumes for its
terrain credit; this change does not need one. The loaded file's identity is the index:
its link and SHA-256 in the page's state (`file`, `sha256`) and in the strip with the
number of loaded tiles, and `window.viewerState.tiles` with the tiles' i and j, whether the
set is loaded whole, the window and the scene origin.

### Tile borders with `?tiles=1`

One `LineSegments` mesh of the loaded tiles' borders, each shared border once, in a colour
no layer uses, drawn after the markings without writing depth, so that buildings, decks
and walls hide it where they stand and it lies over every flat layer: one draw call. Lines
one pixel wide keep their width at every distance; a ribbon in metres would vanish in the
overviews. For a joined file, the lines of its tile grid over `extent_m`. Change 28 lays
the same lines on the ground with terrain.

### Ground and camera of a set

The ground plane covers the rectangle of whole tiles holding the loaded tiles, which for a
set loaded whole is its joined file's `extent_m`. `?cam=` and named views go through the
index's `system` (`viewer/projection.js` of change 24), less the scene origin. A point set
takes the views of the area its folder is named after: read, a tile header holds no `area`
(change 25), change 26's index names none for a point set, and its path is
`data/baked/<area>/`. A strip holds tiles of several areas and has no area of its own, so
`?view=` is refused there. Without a camera, the target is the centre of the loaded tiles
at 1.4 times their diagonal, today's rule for a file without an overview (`main.js`).

### Sets in the folder list

For each subfolder of a listed folder the viewer reads that subfolder's listing; one that
lists `index.json` has the index read for its city part, tiles and bytes, and is listed as
a map named after the folder, after a city file of the same name. Read: `http.server`
lists every folder; asking every subfolder for an `index.json` instead would put a 404 for
each one that is not a set into the server's log and the browser's console. Requests: one
per subfolder and one per set. A strip folder is a set named after its strip.

### Terrain refused under a set

`?terrain` with a set fails the page and the terrain switch is not offered: drawing
terrain tiles is change 28's, which replaces this rule.

### Screenshots of sets

`shoot.mjs --set` opens each view with `?file=` set to the area's `set` in `views.json`
(written by `tools/find_views.py`, `/data/baked/<area>/index.json`), under the same PNG
names, so that `--compare` against a run of the joined files compares like with like;
`--tiles` adds `&tiles=1`. With `--set` the comparison leaves out the counters box, whose
rectangle the tool reads from the page as it reads the strip's top, because the counts of
triangles and geometry bytes differ by construction (above); `shots.json` records the
index, its SHA-256, the tiles loaded and the counters of every shot, so draw calls are
compared as numbers. Alternative considered: hiding the counters with `?still=1`; rejected:
the counters are part of every accepted picture today.

### Views on tile corners

`tools/find_views.py` gets, per corner view, a landmark as for the other views and a
reference point; in the area's projection (change 24) it takes the points where the
landmark's geometry crosses the lines x = k · 1 000 m or y = k · 1 000 m from the anchor
within 1.5 km of the reference, the one with the most other crossings within 250 m (ties:
nearest the reference), and aims the view at the tile corner nearest to it that four of
the area's tiles share, from 600 m at a tilt of 55°. The landmarks were looked up on
2026-11-25 in the raw files of release `2026-11-18.0` with DuckDB: `首都高速都心環状線`
(Tokyo, already a landmark of two views), `Charles River Basin` and `Fort Point Channel`
(Boston water), `แม่น้ำเจ้าพระยา` (English name Chao Phraya River, Bangkok water),
`堂島川` (Dojima River, Osaka water), and the trails `重太郎新道` and `Dakesawa Trail`
(Kamikōchi segments). Kobe is a local area: `views.json` holds the areas of `areas/`
(read: `tests/test_views.py` asserts exactly those), so Kobe's tile corners are looked at
by `?cam=` addresses near Omote-Rokko, Shin-Kobe and Kitano, as change 21 looked at its
slopes, with the corners computed by the same function. `views.json` also gets each area's
`set`.

### Pictures

The joined files are shot first (plain, with markings, in the height-source colouring,
with terrain) and compared with change 26's accepted images; every difference is looked
at and explained (ties now in one order, dashes along the line). Then the sets are shot
the same ways with `--set --compare` against those runs: no pixel may differ outside the
strip and the counters box. The corner views are also shot with `--set --tiles`. The
accepted images of this change are the joined files' (the sets' are equal to them).

## Risks / Trade-offs

- [The viewer's join and the bake's join drift apart] → `tests/test_viewer_sets.py`
  compares them on every baked set; the unit tests pin both codes, spans of one vertex,
  heights and parts.
- [A T-junction along a border (a border point on one side only) leaves a crack of a
  pixel] → the comparison with the joined file finds it; the record traces it to the two
  tiles and the bake's rule, and the owner decides.
- [A set takes longer to be ready than its joined file] → about 0.1 s of parsing for 100
  tiles (an estimate from the measurement above) plus requests; measured per area.
- [A new window pauses the picture] → the old picture stays until the new one is built;
  the time is measured on the Bangkok set.
- [Piers and dashes at a window's edge differ from the whole line] → piers on a deck that
  goes on past the edge may shift; dashes may shift by what simplification took from the
  line before the edge (change 26's distance rule); a set loaded whole and its joined file
  agree exactly.
- [Single files draw ties and dashes differently from before] → each difference against
  change 26's accepted images is explained in the record.
- [Change 26's index or set paths differ from what this design reads] → task 1.2
  reconciles; the decisions do not depend on the names.
- [A set copied under another folder name loses its named views] → `?cam=` still works;
  views are tied to the areas of this repository anyway.

## Migration Plan

No file changes: the sets and joined files of change 26 are drawn as they are. New
accepted images replace change 26's as the base of later comparisons. Rolling back is the
branch.
