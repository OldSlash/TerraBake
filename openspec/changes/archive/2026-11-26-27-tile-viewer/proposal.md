# Proposal: 27 tile viewer

## Why

After change 26 every bake writes a tile set: `data/baked/<area>/index.json` with one city
file per tile of 1 000 m, or a strip folder of the 1° grid, and a joined file only on
request. The viewer reads one file. Read in the code at `935f1da`:

- `viewer/main.js` loads the one file `?file=` names, or a dropped one; `viewer/params.js`
  derives the terrain file from a name ending in `.city.parquet`; `viewer/folders.js` lists
  a set folder as a folder, not as a map. A set cannot be opened at all.
- Drawn tile by tile, every cut would look like an end. A trench that reaches its part's
  end below the ground gets a portal (`segments.js`, "ends below the ground at the part's
  end"); an open wall line gets two end faces (`walls.js`); dashes start again at every
  marked stretch (`markings.js`, `dashes`); template trees are kept off the roads, water and
  buildings of the one file given (`main.js`), so a road or a building of the neighbouring
  tile would get trees on it.
- A cut point that falls inside an edge is rounded to the 0.1 m grid (change 25), up to
  half a unit's diagonal, about 0.07 m, off the edge. Drawn piece by piece, a set's road
  would differ from its joined file's road at every such cut: Tokyo has about 69 cuts of
  roads and rail per km² at 1 km tiles (measured on 2026-11-25 on the owner's machine on
  the city files baked on 2026-11-24, read with `citymap.read_city`, by assigning features
  to a 1 km grid by the centre of their box, without cutting).
- Where two surfaces tie, the picture depends on the order the features come in: ground
  ribbons are ordered by level and class rank, and ranks are shared by classes of other
  colours (footway and steps share rank 7 in every test area; the rail classes share rank
  17 with four to seven colours in each of the four cities; path and bridleway rank 4 in
  Bangkok; counted on the files of 2026-11-24 with `segmentStyle` of `viewer/segments.js`
  under Node 24.14 on 2026-11-25), and three.js draws
  equal depths with "less or equal" (`viewer/vendor/three/three.core.js`), so coplanar
  faces of buildings and decks go to whichever is drawn last. A set and its joined file
  hold the same features in a different order, so their pictures could differ for no
  reason in the data.
- A large set cannot be drawn at once. Bangkok's 100 × 100 km set has 10 000 tiles
  (change 26); central Bangkok's overview uploads 76.8 MB of geometry for 100 km² (change
  13's record, `openspec/changes/archive/2026-11-23-13-view-bridges-and-tunnels/acceptance.md`),
  so the whole set would need on the order of 7.7 GB (an estimate: 100 times that figure;
  the outer parts are less dense, and the layers added since change 13 add more).
- No named view looks at a place where tiles meet, so nothing shows by eye whether the
  seams hold.

The owner decided on 2026-11-25 that the viewer loads a tile set or a joined file, places
tiles by translation only, draws tile borders on request, builds the credit from the
loaded tiles, draws no cut end as an end, keeps template trees continuous across tiles,
lists tile sets in the folder list, and gets named views on tile corners in every area for
the seams.

Problems this solves:

- A tile set, the bake's normal output, cannot be looked at, and the folder list hides it.
- Cut ends would draw portals, wall end faces and restarted dashes at every tile border,
  and trees would stand on the neighbouring tile's roads and buildings.
- A set's picture could differ from its joined file's through rounded cut points and the
  order of features, so a seam fault could not be told from noise.
- A set of thousands of tiles has no bound on memory or draw calls in the viewer.
- No view and no picture checks the seams.

## What Changes

- **Tile sets in the viewer.** `?file=` naming an `index.json` opens a point set or a grid
  strip; every tile is read from the link the index gives, relative to the index's link,
  and checked against the index (bytes, SHA-256, the `tile` object, `system`, `unit_m`). A
  joined file and a single tile file open as any city file.
- **One translation, no vertex converted.** All tiles of a set share one system; their
  integer coordinates from the system's origin are drawn less one scene origin, a tile
  corner in the middle of the loaded tiles, the same for a set and its joined file.
- **Which tiles load.** A set no wider and no taller than `?window=` (10 000 m by default)
  is loaded whole, so every test area is. A larger set is loaded around the camera's
  target, the tiles whose centres lie within half the window, at most 121 tiles of 1 km,
  and loaded anew when the target moves on; the old tiles are dropped.
- **Merged per layer.** The loaded tiles' layers are merged into one layer each, so a set
  takes the draw calls of one file; buildings are drawn in one mesh per 2 km square by the
  centre of their box, for a set and for any file.
- **Cut lines drawn as one line.** The loaded pieces of a cut line are joined by key and
  distance as the join of change 26 joins them: a point the cut added dropped, a vertex on
  the border kept once, the spans the cut split merged. A cut end left over (a neighbour
  not loaded, a joined file's border) is not drawn as an end: no portal unless a span of
  that vertex alone says a tunnel begins there, no wall end face, the ribbon, deck, trench
  and wall ended square. Without terrain nothing like an abutment is drawn at any end;
  anchors on terrain are change 28's.
- **Dashes along the whole line.** Dashed lines are counted from the line's first vertex,
  parts in order, and a line that begins at a cut starts at its `piece_start_dm`, so dashes
  go on across tiles.
- **Polygons as pieces.** Water, green and land use are drawn as the tiles hold them; an
  edge on a tile border is never drawn as an outline, shore or wall.
- **Trees across tiles.** Template trees on the grid of `?treestep=` counted from the
  system's origin, tested once per candidate, kept clear of the ribbons, water, buildings
  and open land use of every loaded tile.
- **One order of drawing.** Every layer is drawn in an order of its features' own content,
  and trees in the order of their cells, whatever files they come from. A set loaded whole
  then gives the same picture as its joined file, pixel for pixel outside the credit strip
  and the counters box (the counters differ: pieces of polygons triangulate into more
  triangles).
- **Credit and identity of a set.** The credit is built from the attribution lines of the
  loaded tiles, each credit once; the page shows and records the index's SHA-256 and the
  tiles loaded.
- **`?tiles=1`** draws the borders of the loaded tiles as lines on the ground, one draw
  call; for a joined file, the lines of its tile grid.
- The ground plane covers the loaded tiles; the camera of `?cam=` and of named views goes
  through the set's system and the scene translation; a point set takes the named views of
  the area its folder is named after.
- **Folder list.** A subfolder holding an `index.json` with a city part is listed as a map,
  with its tile count and bytes; back from a set leads to the folder that holds it.
- `?terrain` with a tile set is refused with an error until change 28 draws terrain tiles.
- `node viewer/tools/dump.mjs --merged` prints a set or a file as the viewer draws it (cut
  lines joined, every layer in drawing order); a test on real data compares every baked
  set's lines, buildings and points with its joined file's.
- `viewer/tools/shoot.mjs` takes `--set` (each area's set instead of its file) and
  `--tiles`; `shots.json` records the set's index, its SHA-256 and the tiles loaded; with
  `--set`, `--compare` leaves out the counters box as well as the credit strip.
- `tools/find_views.py` writes a view on a tile corner for each test area: Tokyo's
  expressway, the Charles River and Fort Point Channel in Boston, the Chao Phraya in
  Bangkok, the Dojima River in Osaka, a switchback trail in Kamikōchi; `views.json` names
  each area's set.
- Visual acceptance: every view of every test area shot on its set and on its joined file
  and compared; the seams judged against new items; Kobe (a local area) and the 100 × 100
  km Bangkok set looked at by address, with draw calls, triangles, geometry and frame time
  recorded.
- `docs/ARCHITECTURE.md` (the viewer, screenshots) and `AGENTS.md` (the viewer's
  addresses, the screenshot options).

No format change, no bake change, no new bake: the viewer draws the sets and joined files
that change 26 leaves in `data/baked/`.

Out of scope:

- terrain under a tile set, ground meshes per tile, cut lines as one line on terrain and
  anchors at cut ends (change 28);
- levels of detail, several resolutions, loading tiles one by one as the camera moves
  inside a window;
- drawing two strips at once, or anything across a strip border;
- merging polygon pieces in the viewer;
- a new rule for piers (they stay measured from each deck stretch's first vertex);
- drawing the mapped trees of change 23;
- named views and screenshots of local areas (Kobe, the 100 km Bangkok set), which are
  looked at by address;
- any speed target: draw calls and frame times are measured and recorded, not judged;
- a rewrite in Rust.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `viewer`: tile sets loaded, checked, placed by one translation, merged per layer, loaded
  whole or around the camera; cut lines joined and cut ends not drawn as ends; dashes along
  the whole line; polygons across borders; buildings and trees across tiles; one order of
  drawing; credit and identity of a set; tile borders on request; ground and camera of a
  set; sets in the folder list and back from them; terrain refused under a set.
- `visual-acceptance`: views on tile corners, screenshots of sets, sets against their
  joined files, seam items, sets in the record.

## Impact

- Builds on changes 23 (`23-trees-from-data`: the grid of `?treestep=`), 24
  (`24-anchor-projection`: `system`, `extent_m`, `block_min`, `viewer/projection.js` for the
  camera), 25 (`25-tile-grid`: tile files, the header's `tile` object, `line_key`,
  `piece_start_dm`, `cut_start` and `cut_end`, spans of one vertex at a cut, border edges
  of polygons, the strip border rule) and 26 (`26-tile-bake`: set and strip folders,
  `index.json` with its common fields and `city` part, `citybake join`, the joined file's
  `tile_grid`; the viewer does not read the `.sources.parquet` side files), all written on
  2026-11-25 and not yet applied, and on change 22 (merged). This change is applied after
  26 is merged into `tile-map`. Its `viewer` delta modifies "Terrain only on request",
  "Entries of the folder list" and "Back from a map to the list", which no other change of
  the line modifies before it; the names it uses of 23 to 26 (fields, functions, the
  index's layout) are reconciled with those changes as applied (task 1.2).
- Change 28 (`28-terrain-tiles`) comes after this one and modifies some of the same viewer
  requirements: it rewrites "Terrain only on request" for terrain tiles, adds terrain to
  the set loading, the scene translation, the joined cut lines, the borders of `?tiles=1`
  and the folder list this change builds, and adds terrain to the screenshots of sets. It
  reconciles its deltas with this change when it is applied (its task 1.2).
- Change 20 (`20-no-credit-on-screen`), planned and not applied, is independent: if it is
  applied first, there is no credit strip, the credit of a set lives in the page's state
  only, and the comparisons of this change's pictures cover the whole picture except the
  counters box.
- Code: `viewer/main.js`, `viewer/params.js`, `viewer/folders.js`, `viewer/mesh.js`,
  `viewer/segments.js`, `viewer/markings.js`, `viewer/green.js`, `viewer/walls.js`,
  `viewer/drape.js` (the scene origin under a file's terrain), `viewer/index.html`, a new
  `viewer/tiles.js`; `viewer/tools/shoot.mjs`, `viewer/tools/dump.mjs`;
  `tools/find_views.py` and `viewer/views.json`. `viewer/reader.js` and
  `viewer/settings.json` stay as changes 25, 26 and 22 leave them.
- Tests: a new `viewer/tiles.test.mjs`; `viewer/segments.test.mjs`,
  `viewer/walls.test.mjs`, `viewer/markings.test.mjs`, `viewer/green.test.mjs`,
  `viewer/mesh.test.mjs`, `viewer/drape.test.mjs`, `viewer/folders.test.mjs`,
  `viewer/params.test.mjs`, `viewer/tools/shoot.test.mjs`; `tests/test_views.py`; a new
  `tests/test_viewer_sets.py` (real data).
- Pictures: the joined files' pictures change where ties were drawn in file order and,
  with markings, where dashes now go on along the line; each such difference is explained
  against change 26's accepted images. New accepted images in `data/screens/accepted/27/`.
- Time: a set loaded whole reads about 100 small files instead of one; measured per area
  against its joined file (time to the ready mark).
- Docs: `docs/ARCHITECTURE.md`, `AGENTS.md`.
- Dependencies: none new.
