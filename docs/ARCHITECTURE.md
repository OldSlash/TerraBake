# Architecture

How 3DMap is built. Every change that changes what is described here updates this file in
the same change. Status: the workspace skeleton, the fetch and the inspection of raw data,
the bake's geometric steps, the city file format with its two readers, the bake of the
building, segment, water and green layers, and the viewer with its screenshot tool: the
proof of concept is complete, and its result is in `docs/reports/POC-result.md`.

## Purpose and boundaries

3DMap bakes open map data of one area (about 10 × 10 km) into one small binary city file,
reads it back, and shows it as a 3D map. The data is Overture Maps. The goal of this phase
is a file that is baked from real data and reads back correctly; the viewer exists only to
look at the result.

Inside: fetching the raw data of an area, the bake rules, the city file format with its
writer and reader, and a minimal browser viewer.

Outside: a game or game engine, a renderer meant to last, building parts, a road graph,
partial loading and levels of detail. Those are candidates for a later version. Terrain is
not in the city file; since change 18 it is an optional file of its own beside it (see
"The terrain file").

## Requirements that shape it

- **Processing on the CPU.** Fetch and bake run from the command line; no GPU is needed.
  Only the browser that shows the result uses one.
- **Cross-platform code, Windows support for now.** The checks run on Windows. Nothing is
  tied to Windows: no shell scripts in the product, paths through `pathlib`, only libraries
  with prebuilt wheels for Windows and Linux.
- **Light and easy to change.** Few dependencies, all pinned. Work on whole arrays (NumPy,
  Shapely 2) rather than Python loops over vertices. Thresholds, tolerances and class lists
  live in configuration, not in code.
- **Usable alone or inside another project.** The format and the bake are libraries; the
  command line is a thin layer over them.
- **Reproducible.** The same raw files and settings give the same bytes on every run.
- **Licence duties from the first day.** Every baked file is treated as ODbL data, with a
  credit line built from its own sources (see [DATA-LICENSE.md](../DATA-LICENSE.md)).

## Overview

```text
Overture release ──fetch──▶ raw Parquet per area ──bake──▶ city file ──read──▶ viewer
   (S3, DuckDB)             data/raw/<area>/...            data/baked/       (browser)
```

1. **Fetch.** `citybake fetch` reads one Overture release for the boxes of the test areas
   and writes the raw Parquet files with a manifest.
2. **Bake.** `citybake bake` reads the raw files and the settings, runs the bake rules and
   writes the city file, a report and a notice file.
3. **City file.** One binary file per area, read back by the Python reader and by an
   independent reader in the viewer.
4. **View.** A static page draws the city file with three.js.

The fetch exists; the other steps arrive change by change.

## Components

One installable distribution, `citybake`, holds three packages under `src/`. They import
each other in one direction only, `citybake_cli` → `citybake` → `citymap`, which a test
checks by reading the imports of every module.

### `citymap`: the city file format

- Responsibility: the types of the format, the writer, the reader and the canonical dump.
- Inputs and outputs: arrays in memory to bytes, and back.
- Depends on: NumPy and pyarrow (Parquet).
- Must not depend on: `citybake`, `citybake_cli`, Shapely, DuckDB, the network.
- Modules: `schema` (names, layer codes, columns, limits, defaults), `types`
  (`LayerArrays`, `CityFile`, `RowGroupInfo`), `writer` (`city_bytes`, `write_city`),
  `footer` (the footer checked and rebuilt before pyarrow reads it), `reader`
  (`read_city`), `dump` (the canonical dump), `errors` (`CitymapError`, `CityFileError`),
  and `terrain` (the terrain file: constants, writer, reader and dump; it shares the
  footer checks and raises `CityFileError` for any damage).

### `citybake`: the bake rules

- Responsibility: projection, span placement, clipping, simplification, rounding,
  validation, chunk assignment and the bake report.
- Inputs and outputs: arrays in memory, out as arrays for `citymap`. No file or network
  access.
- Depends on: `citymap`, NumPy, Shapely, `geographiclib`.
- Must not depend on: `citybake_cli`, DuckDB, pyarrow.
- Modules: `ieeemath` (sine, cosine, arctangent, exponent, logarithm, the hyperbolic
  functions and their inverses, and the norm, from IEEE 754's five correctly rounded
  operations only), `projection` (the transverse Mercator of an area's anchor and the
  area's extent), `geometry` (decode, densify, project, clip, simplify, round, clean,
  validate, wind, as flat arrays), `blocks` (the block grid from the anchor, block of each
  feature, the whole-map block, Morton order), `terrain` (the terrain grid over an area,
  sampled from elevation tiles through the inverse projection), `settings` (the checked values of `bake.toml`),
  `timing` (step times), `pipeline` (the bake: layers, blocks, order, attribution,
  header), `spans` (rules along a segment as spans: boundary placement, clipping with
  spans), `layers/` (one module per layer: `buildings`, `segments`, `water_areas` and
  `water_lines`, the last two sharing their rules in `water`; `green_areas`; `trees`;
  `walls`; `land_use`),
  `errors`. A layer module may read several raw types (`RAW_TYPES` with
  `COLUMNS_BY_TYPE`; the command line concatenates them with a `raw_type` column). No
  layer is switched by the settings: `--layers` chooses the layers of a bake.

### `citybake_cli`: the command `citybake`

- Responsibility: arguments, configuration files, the fetch, reading raw Parquet, writing
  city files, reports and notices.
- Inputs: the command line, area and bake settings, raw Parquet files. Outputs: files in
  `data/`, messages and an exit code.
- Depends on: `citybake`, `citymap`, DuckDB, pyarrow, the standard library (`argparse`,
  `tomllib`, `urllib`); Shapely and `geographiclib` for the inspection's area and length
  figures.
- Must not depend on: anything that the libraries would need to import back.
- Now: `--version`, `--help`, `--debug` and these subcommands:
  - `citybake bake <area>... | --all [--layers L,...] [--ids] [--settings bake.toml]`:
    the area's newest fetch, checked against its manifest (every file's SHA-256, every
    column the layers read), through the bake into `data/baked/<area>.city.parquet`,
    `<area>.report.json`, `<area>.NOTICE.txt` and, with `--ids`, `<area>.ids.tsv` (the
    Overture id of every feature in file order).
  - `citybake stats <file>`: the size figures of a city file (the report's `sizes`).
  - `citybake dump <file>`: the canonical dump.
  - `citybake fetch <area>... | --all [--force] [--source DIR] [--catalog URL]`: reads the
    current release id from Overture's STAC catalogue (`latest`), then fetches ten types
    (building, building_part, segment, connector, water, place, land, land_cover,
    land_use, infrastructure) for the areas, with DuckDB, into
    `data/raw/<area>/<release>/`.
  - `citybake inspect <area>... | --all`: runs the inspection over the newest complete
    fetch of each area and writes `inspection.json` next to its manifest.
  - `citybake fetch-terrain <area>... | --all [--force] [--settings terrain.toml]
    [--fetch-settings fetch.toml]`: the elevation tiles over each area's box, from the
    first provider of `terrain.toml` whose boxes hold it, into
    `data/raw/<area>/terrain/<date>/` (see Terrain).
- Modules: `areas` (area files and box checks), `overture` (catalogue, bucket, the ten
  types), `fetch`, `inspect_data`, `commands` (the subcommand list), `main`,
  `terrain_settings` (`terrain.toml`), `terrain_fetch`, `pmtiles` (a reader of PMTiles
  version 3 for Mapterhorn's coverage index) and `terrain_bake`; the SQL of the fetch
  (one file per type) and of the inspection lives in `citybake_cli/sql/`.

### The viewer

A separate part in `viewer/` that imports nothing from `src/`, has no build step and no
package installation, and runs from any static web server (`python -m http.server` at
the repository root). Libraries are copied into `viewer/vendor/` with their licence and a
`source.json` (name, version, source, integrity, changes): hyparquet 1.33.1 (Parquet),
fzstd 0.1.1 (zstd) and three.js 0.187.0 (drawing, with its `MapControls`), all MIT.

- `reader.js`: the viewer's own reader, an ES module that runs unchanged in a browser
  and under Node, written from the format spec; `tools/dump.mjs` prints the canonical
  dump with it.
- `index.html` and `main.js`: the page. Without `?file=` it lists a folder of city files
  (`folders.js`): the folder link of `?dir=`, or `default_dir` of `settings.json`, shown
  in a field where another link can be typed (Enter sets `?dir=` to it as typed). The
  link is relative to the page or a full link to any server that lists the folder and
  lets other sites read it (`Access-Control-Allow-Origin`; a refusal and an unreachable
  server give the same error). The list holds an up link, the subfolders, and every map
  with its size (one `HEAD` request each) and a "with terrain" link when its terrain file
  lies beside it; every entry is a link to the page's own address for it (`?dir=…`,
  `?file=…`, `&terrain=1`), so the browser's back button and new tabs work. The page is
  marked `list` once the list is drawn; a file can still be dropped onto it. While a map
  is shown, the button "← Maps" in the top-left corner (the counters move to its right)
  and the Escape key load the list of the folder the `?file=` link points into, in the
  link's form, or the page without parameters for a dropped file; no view option is
  carried. With `?still=1` the button is not drawn and nothing moves, so screenshots do
  not change. The page loads the file named by `?file=` or dropped onto it, reads it with
  `reader.js`, and shows any read error on the page and in the console. It refuses a file without `system` and `extent_m`, draws a ground plane over the area's extent and the buildings, and lets the user
  pan, zoom and tilt with the mouse (`MapControls`) and fly with W, A, S, D (forward,
  left, back, right) and Q, E (down, up) at a speed that grows with the camera's height.
  The page draws no credit line, licence link or file hash, in any mode: the viewer and
  its screenshots stay on this machine, and the credit is in the file's header and its
  notice. The SHA-256 of the loaded city file is kept in `window.viewerState.sha256` for
  the tools. The box at the top shows the frame rate, draw calls, triangles and the bytes
  of geometry uploaded.
- `segments.js`: the road and rail geometry, pure functions tested under Node. Each
  segment is a strip along its line, as wide as its width span or its class's width in a
  table of the viewer (motorway 20 m down to path 1.5 m, rail 3 to 4 m), half that width
  where the segment is one-way (two carriageways are two one-way segments), with mitred
  joins (mitre limited to 2.5 half widths). Every vertex stands at the height the file
  gives it (`zs`), and each edge is drawn one of three ways. On the ground: a flat strip,
  all of them in one buffer whose triangles are sorted by level and then class rank, so
  that one draw keeps the order separate meshes had. Above the ground: a body with its
  top at the file's heights, sides, and for a bridge span an underside the deck thickness
  of the file's height settings below the top (1.5 m, 0.6 m for footways) and, on roads
  and footways, a parapet of 1 m on each edge (rail decks have none: the tracks of a
  viaduct are separate lines side by side); a raised road or rail stretch without a
  bridge span (a ramp) has sides down to the ground, while a raised footway, path,
  cycleway or steps stretch is always a thin deck, open below. Below the ground outside a tunnel span: a trench, its floor at the file's
  heights between two walls up to the ground, closed by a dark portal face where it
  meets a tunnel span or ends below the ground, with a strip at height 0 over it that
  opens the ground (see the drawing order). Bodies, trenches and portals share one buffer,
  drawn flat-shaded like the buildings. Piers stand under each bridge span whose
  underside is more than 3 m up, every 30 m along roads, 12 m along rail and 15 m along
  footways from the span's first vertex, unless the position lies on a lower ribbon (the
  test that keeps trees off roads); one instanced box, as tall as the underside and 40 %
  of the deck wide (at least 2 m). The rule uses the file alone, so every load places the
  same piers; it stays in the viewer, since a game builds its own structures from the
  heights and widths. Tunnel stretches are hidden; with `?tunnels=1` or the switch they
  show as translucent ribbons at height 0 that buildings still hide. Indoor and covered
  stretches are left out unless `?indoor=1`. Classes (and the groups road and rail) can be
  hidden with `?hide=` or the switches of the "Roads and rail" panel; a switch rebuilds the
  index buffers from a class id per triangle, so the number of draws stays the same.
- `water.js`: water polygons triangulated with their holes (islands stay open), water
  lines as ribbons as wide as their kind (river 12 m, canal 6 m, stream 3 m, drain and
  ditch 1.5 m), one water colour.
- `green.js`: park and grass in one colour, forest in a darker one, and the template
  trees. The template trees are the viewer's own rule, not part of the format: the grid
  step S comes from `?treestep=` (metres, 20 m by default, a whole number of the file's
  units; `params.js` turns it into units and refuses any other value), counted from the
  file's coordinate origin, so files that share a coordinate system share one grid. In
  32-bit integers only: for grid cell (i, j), negative ones included, h =
  mix32((i·73856093 mod 2³²) xor (j·19349663 mod 2³²)) (mix32 the MurmurHash3 finaliser),
  a candidate at i·S + ⌊(h mod 65536)·S / 65536⌋, j·S + ⌊⌊h / 65536⌋·S / 65536⌋, kept
  when it lies in a forest polygon by the
  even-odd rule over its rings (edges bucketed by grid row), with a size of 0.8 +
  0.4·(mix32(h) mod 1024) / 1024. The viewer also leaves out a tree on a drawn road, rail
  or trail ribbon (its half width), on water or in a building (grids of edges and
  polygons). Trees are one `InstancedMesh` of a cone on a trunk, 8 m tall at size 1. The
  rule has no second copy; the viewer's tests pin the candidates of a few cells as fixed
  numbers. The mapped trees of the `trees` layer are read but not drawn.
- `landuse.js`: land use as flat surfaces with holes open, one colour per kind
  (residential, commercial and industrial share one), in two meshes: the base kinds
  under park, grass and forest, the surface kinds (sport, playground, plaza, parking)
  over the forest; within a mesh a higher kind code is drawn later. The viewer leaves
  out a template tree on a surface kind whether land use is drawn or not.
- `walls.js`: walls as thin bodies standing on the ground along their lines: a top at
  the wall's height, two sides to the ground, end faces on an open line, and a miter at
  every vertex (a closed line joins its last edge to its first). As wide as the kind's
  width in a table of the viewer (wall 0.4 m, retaining wall 0.8 m, city wall 2.5 m);
  stone for city walls, concrete otherwise; flat-shaded like the buildings, all in one
  draw.
- `mesh.js`: the building meshes, pure functions tested under Node. Each building is its
  outline extruded from its lower height to its height: two triangles per ring edge for
  the walls (holes get inner walls) and a flat roof triangulated with its holes left
  open. One indexed geometry per block, flat shading, colours per vertex: a light grey
  that brightens with height, or with `?colour=height-source` one colour per height
  source, with a legend.
- `terrain.js`: the viewer's reader of terrain files, written from the terrain format
  spec, sharing `reader.js`'s footer checks, Parquet and zstd libraries; `tools/dump.mjs`
  prints either kind of file by its header key.
- `drape.js`: the map on the terrain, pure functions tested under Node, used only with
  `?terrain=1` (the terrain file beside the city file), `?terrain=<path>` or the terrain
  switch (which loads the page again). The terrain file's `system` and `extent_m` must
  equal the city file's, else the page fails naming the field. The ground is a
  mesh of points every `?terrainstep=` metres (20 by default, a whole multiple of the
  file's spacing; 501 × 501 points for a 10 km box) at heights sampled bilinearly from
  the file, each square split along its south-west to north-east diagonal; `heightAt`
  gives that surface's height anywhere, `surfaceAt` the file's own surface (bilinear in
  its grid). Flat layers (land use, green, water, trench openings, ghost tunnels) are cut
  along the squares and diagonals and every vertex takes the mesh's height, so they lie
  on the ground mesh exactly and the drawing order and stencil work unchanged; triangles
  keep their order and class. Being unlit, the ground and flat layers carry the slope's
  shade in their colours: a factor from the slope over one mesh step and the scene's
  sun, 1 on level ground (flat cities look as without terrain), within 0.45 and 1.2.
  Road and rail stretches on the ground are not cut: `levelLine` makes each level across
  at the file's surface height under its centre line (on mountain roads within
  centimetres of the 1 m data, where the mesh is off by about a metre), adding points
  every 5 m on an edge where the surface or the mesh leaves the edge's straight line by
  more than 0.1 m (decided per edge, so ribbons and markings share the points). Each
  vertex carries a pull: the most the mesh rises above the road across its section and
  the neighbouring ones, plus 0.3 m. The vertex shader moves it toward the camera along
  its line of sight by the pull over the sine of that line's angle above the horizon (at
  least 0.25): the pixel stays, the depth test against the ground changes, so the slope a
  road lies on does not hide it while hills farther along the line of sight still do; the
  ribbons write no depth, so nothing else is affected. Where a ribbon's edge lies more
  than 0.2 m above or below the mesh, a cut or fill face reaches to it, in the ground's
  colour darkened by 0.8.
  A building stands at the lowest ground height under its vertices; walls and trees
  stand on the ground at each vertex and position. Road and rail bodies are lifted by a
  base per vertex. Anchors lie on the ground: vertices at height 0 in the file, tunnel
  mouths (where a tunnel edge meets one that is not), and a part's first and last vertex
  unless they lie inside a tunnel (a line cut at the map's box inside a tunnel ends on the
  hill above it); a part with no anchor keeps its two ends. A run of vertices between two
  anchors takes their heights, the file's surface as for the level roads, interpolated by
  length, so decks run straight over valleys, start where the roads end and trench floors
  are straight; beyond the outermost anchors the base holds that anchor's height. Piers
  reach from a deck's underside to the ground mesh under them. Ground markings lie on the
  level roads with their pulls. View targets lie on the ground. The terrain's credit is
  in the terrain file and its notice, not on the page.
- `markings.js`: road markings, drawn only with `?markings=1` or the markings switch
  (which loads the page again), by a rule over the file, pure functions tested under
  Node. Marked stretches: roads of the classes motorway, trunk, primary, secondary,
  tertiary, residential and unclassified (links included), outside tunnel, indoor and
  covered stretches, on the ground or on decks and in trenches. Lanes per direction
  are the drawn half width (the whole width when one-way) over a lane width of 3.25 m,
  rounded down, at least 1; a two-way stretch 5.5 m wide or more gets a centre line,
  solid on trunk, primary and secondary roads, dashed on the others; lanes of one
  direction are separated by dashed lines; motorway, trunk and primary roads get solid
  edge lines 0.25 m inside their edges. Lines are 0.15 m wide, dashes 5 m with 5 m gaps.
  At a road point the nearest marked centre line within its half width plus 1 m is the
  road: crossings with marking 2 to 8 get a crosswalk across its whole drawn width,
  4 m along it (stripes 0.45 m wide every 0.9 m for marked, zebra and ladder, a bar
  along each side for ladder and lines, dashed or dotted bars for dashes and dots, a
  filled area for surface); stops get a solid line 0.45 m wide across the road, give-
  ways a dashed one. Markings are the road's colour darkened to 55 %, since the map
  draws roads in light colours. Ground markings are one mesh after the ground ribbons
  (cut to the terrain when it is shown), deck markings one mesh on the deck tops with
  the depth buffer and polygon offset: two draws. A point far from any marked road
  draws nothing and is counted.
- `params.js`: the address of a view, parsed without browser APIs. `?view=<name>` takes
  a named view of the file's area from `views.json`; `?cam=lon,lat,distance,heading,tilt`
  places the camera explicitly (target in degrees, distance in metres, heading the
  direction the camera looks in degrees clockwise from north, tilt in degrees from
  straight down); `?layers=a,b` limits the layers drawn (`water` names both water
  layers, `green` the green areas); `?still=1` is the screenshot mode: it keeps changing
  numbers and the switches off the screen. An unknown view is an error that names the views that
  exist. `?dir=<folder link>` names the folder to list when no file is given.
  `?treestep=<metres>` sets the grid of the template trees (20 m by default); `treeGrid`
  turns it into the file's units and refuses a step that is not a whole number of them,
  and a `tree_spacing` that an older file's header may hold is not used. The target of
  `?cam=` and of a named view is in degrees; `cameraPose` turns it into the map's metres
  with `projection.js`, a JavaScript copy of the bake's forward transverse Mercator on
  JavaScript's own `Math` (it reaches no file; its tests hold it within 1 mm of the
  bake's projection at Tokyo's box corners). Without `?cam=` and without an overview view
  the camera aims at the centre of `extent_m`. No vertex of a file is converted.
- `folders.js`: the folder list, pure functions tested under Node. A folder is read from
  the listing its server answers with (an HTML page with one link per entry, as Python's
  `http.server` writes it): the `href` of every `<a>`, decoded, counts when it names
  something directly inside the folder (no other `/`, no `?`, `#` or `:`, not starting
  with a dot); a trailing `/` makes a folder, `.city.parquet` a map, and
  `<name>.terrain.parquet` marks the map `<name>` as having terrain; everything else is
  left out, each name counts once, and folders and maps are sorted by name without regard
  to case. Links keep the folder link's form: a relative link (taken relative to the
  viewer page) gives relative links, a full one full links, so the viewer adds no host,
  port or path of its own. The parent drops the link's last segment, or adds `../` when it
  is `.` or `..`, and there is none at a server's root.
- `settings.json`: the viewer's settings, one JSON object. `default_dir` is the folder
  listed when neither `?file=` nor `?dir=` is given, `../data/baked/` as shipped (beside
  `viewer/`, where `citybake bake` writes, under any host, port or path); a missing file
  or key means the same, a value that is not a non-empty string fails the page naming the
  file.
- Drawing order: first the trench openings, without colour or depth, writing 1 into the
  stencil buffer (the renderer is created with one); then the ground, with polygon offset,
  writing depth wherever the stencil is not 1, so nothing below the ground shows except
  in a trench; then the base kinds of land use, park and grass, forest, the surface
  kinds of land use, water polygons and water lines, and the ground ribbons, all
  without writing depth (the table is `order.js`); then the ghost tunnels when shown; then
  buildings, walls, decks, ramps, trenches, portals and piers with the depth buffer. A ray that
  meets the ground cannot meet anything behind it, so flat layers need only an order
  among themselves. Roads and rail take four draws whatever the number of classes
  (openings, ground ribbons, bodies, piers), five with the ghost tunnels. The near plane
  is a thousandth of the camera's distance to its target (at least 1 m) and the far plane
  twenty times it (at least 50 km).
- The ready mark: `document.documentElement.dataset.state` (and `window.viewerState`)
  is `loading` until the file is read, the meshes are built and the first frame with
  them is drawn, then `ready`; on any error it is `failed`, with the message. The folder
  list sets it to `list` (and `window.viewerState.list` to the folder, its folders and
  its maps).
  `window.viewerState` also holds the counters, the WebGL renderer, the camera and the
  file's SHA-256.
- `views.json`: the named views of every area, written by `tools/find_views.py` from the
  fetched data. Each area has an `overview` (the whole box from the south-east at a 45°
  tilt) and one view per landmark of its checklist. A landmark is found by its exact
  primary or English name among the candidates of its view, the match nearest to a
  reference point is taken, and the view records its name, type and Overture id. The
  camera target is the centre of the feature's bounding box when that centre lies inside
  the polygon, and otherwise the feature's point nearest to the reference point: a road
  or rail segment can run for kilometres, and its box centre can lie far from it.

### Screenshots and visual acceptance

`node viewer/tools/shoot.mjs` takes the pictures by which a change that alters what is
drawn is judged. It finds an installed Edge or Chrome (`--browser`, the environment
variable `CITYMAP_BROWSER`, or the usual install paths), starts it without a window on a
temporary profile, and talks to it over the DevTools protocol with Node's own WebSocket
and fetch (`tools/cdp.mjs`); nothing is installed. For each view it sets a viewport of
1600 × 1000 at scale 1, opens the page with `?still=1`, waits for the ready mark (60 s
by default), takes a PNG, and records console errors, the counters, the time to ready
and the WebGL renderer. If the page fails for lack of WebGL it starts the browser again
with the software renderer. `tools/png.mjs` decodes the PNG with Node's zlib and runs
two checks: not blank (at least 64 colours and no colour on more than 95 % of the
pixels) and the same pixels after a reload. `--compare <folder>` also counts the pixels
that differ from accepted images of the same names over the whole picture; any
difference fails the view. `shots.json` records, per shot, the SHA-256 of the city file
the page read (from `window.viewerState`) and, with terrain, of the terrain file: that,
not text on the picture, ties a picture to its file. Pictures go to
`data/screens/<run>/` with a `shots.json`; the tool exits with 1 when any view fails.

The pictures are then looked at, each one, and judged against fifteen general checks
(something drawn, no text over the map besides the counters, the right file's hash in
the record, no flicker, no seams, buildings
standing right, plausible heights, holes open, clean box edges, layers lining up,
continuous ribbons, drawing order, same picture twice, landmark in place, no errors) and
the items of its area. Each such change writes `acceptance.md` in its change folder with
one row per view. Pictures stay out of git; accepted ones are kept in
`data/screens/accepted/<change>/` and compared with when a later change draws the same
layers.

## Data and formats

- Areas: `areas/<name>.toml` with a `name`, a `box` (west, south, east, north in WGS84
  degrees), which the fetch takes, and optionally `anchor` (longitude, latitude) and
  `size_m` (width, height in metres): the area is the rectangle of that size centred on
  the anchor, in the anchor's transverse Mercator, and the bake covers it. Without them
  the anchor is the box's centre and the size the box's width along the anchor's parallel
  and its height along its meridian, rounded to whole metres. A box that is empty,
  inverted, out of range or larger than 50 km on a side, a size not above 0 or over 50 km,
  and an anchor outside the box are refused before any network access. Five areas of
  10 × 10 km around their box's centre: Bangkok, Tokyo, Osaka, Kamikōchi, Boston (computed:
  their boxes measure 9 993 to 10 009 m through their centres, so the areas reach up to
  6.3 m past them).
- Raw data: `data/raw/<area>/<release>/<type>.parquet`, one file per type, as fetched:
  every column of the release file, plus `geometry_wkb` (the geometry as plain WKB) and a
  JSON text copy `<column>_json` of each nested column the bake reads (`sources` for every
  type; `road_flags`, `rail_flags`, `level_rules`, `subclass_rules`, `width_rules`,
  `connectors` and `access_restrictions` for segments; `source_tags` for land use). A feature is fetched when its bounding box overlaps the area's box, so
  features crossing the edge are whole. Rows are sorted by id.
- Next to them: `manifest.json` (area, box, release, catalogue, source, time of fetch,
  tool and DuckDB versions, per type the rows, SHA-256, file size, time and bytes read),
  `plans/<type>.txt` (the row groups fetched from each file, the total and the bytes read), and `inspection.json` once inspected. `data/` is ignored by
  git.
- City file: two forms were measured on the five areas, a container of our own and a
  Parquet file with our schema (`docs/reports/M1-format.md`). By the rule fixed
  beforehand the result is Parquet: the container of our own was 20 to 40 % smaller in
  the dense areas, never half the size.
- The city file format (`openspec/specs/city-file-format/spec.md`): one Parquet file
  `<area>.city.parquet`, one row per feature of every layer, one row group per layer and
  block. Common columns `layer`, `block` (-1 for the whole-map block), `kind`, `x0`,
  `y0`, `part_sizes`, `part_roles`, `xs`, `ys` (lists relative to the first vertex);
  each layer may add its own columns, null in other layers' rows. Coordinates are
  integers in units counted from the origin of the file's coordinate system, the area's
  anchor, negative west and south of it; a reader takes them as they are and converts no
  vertex to another system. The header is one JSON object under the key `citymap` in the
  file's key-value metadata: place and units (`unit_m`, `block_m`; `system`, the
  coordinate system: `projection` `transverse-mercator` (EPSG method 9807), `ellipsoid`
  `WGS84`, `longitude_of_origin` and `latitude_of_origin` (the anchor), `scale_factor` 1,
  no false easting or northing; `extent_m`, the area in metres from the origin; `box`,
  the box the data was fetched for, in degrees; `block_min` and `blocks_x`, the block
  grid counted from the origin), provenance
  (`release`, `license`, `attribution`, `tool`, `settings`) and contents (`layers`,
  `row_groups` with each group's byte range and CRC-32). Written with zstd at level 19,
  PLAIN encoding, no dictionary; defaults unit 0.1 m and block edge 2 km.
- Layers and their codes: 1 `buildings`, 2 `segments` (roads and rail), 3 `water_areas`,
  4 `water_lines`, 5 `green_areas` (kind 1 park, 2 grass, 3 forest), 6 `trees` (the trees
  the data maps one by one, one vertex each, kind 0), 7 `walls`
  (kind 1 wall, 2 retaining wall, 3 city wall; lines, a wall mapped as an area as its
  rings' outlines; `height_dm` and `height_source` with the building layer's types),
  8 `land_use` (polygons with holes, no column of its own; kinds 0 other, 1 residential,
  2 commercial, 3 industrial, 4 education, 5 medical, 6 religious, 7 cemetery, 8 sport,
  9 playground, 10 plaza, 11 parking, 12 construction, 13 garden, 14 transport,
  15 military, 16 entertainment, 17 agriculture, 18 shrub, 19 sand, 20 wetland),
  9 `road_points` (one vertex each; kinds 1 crossing, 2 stop, 3 give way; column
  `marking`: 0 unknown, 1 none, 2 marked without a stated kind, 3 zebra, 4 ladder,
  5 lines, 6 dashes, 7 dots, 8 surface, 9 other). The
  header holds no grid of template trees; that grid is the viewer's. Height source
  codes, for buildings and walls: 0 unknown, 1 measured, 2 floors, 3 class default,
  4 fallback. A layer column is an
  integer, a boolean, or a list of integers (the segments' `spans` and `zs`); the dump
  prints a list as its values in order. Segments carry, besides class, subclass and
  spans (kinds 1 bridge, 2 tunnel, 3 order, 4 width, 5 indoor, 6 covered), the height of
  every vertex in decimetres (`zs`, empty when every height is 0) and a one-way flag
  (`oneway`).
- The terrain file (`openspec/specs/terrain-file-format/spec.md`): one Parquet file
  `<area>.terrain.parquet` beside the city file, holding no map features. The header is
  one JSON object under the key `cityterrain` (`format` `cityterrain`, `format_version`
  0) with the city file's `system` and `extent_m`, so a reader matches the two by those
  fields alone, and `box`, the box its tiles were fetched for; `cell_m`, `first_point`,
  `points_x`, `points_y` (point (i, j) at i · `cell_m`, j · `cell_m` from the system's
  origin, from (⌊west / cell⌋, ⌊south / cell⌋) of the extent to the first point on or
  beyond its east and north edges: 2 001 × 2 001 points for a 10 km area at 5 m),
  `height_unit_m`, `block_m` (a whole multiple of `cell_m`), `block_min` and `blocks_x`
  (blocks of points counted from the origin, as the city file's blocks, so a 2 km terrain
  block and a 2 km city block cover the same ground; the outer ones narrower); `sources`
  (key, name,
  producer, kind `bare-earth` or `surface`, resolution, vertical datum, licence, credit,
  point count), `attribution`, `provider`, `tool`, `settings` and `row_groups` (byte
  range and CRC-32 per block). One row and one row group per square block of points, in
  block order: `block`, `heights` (32-bit integers in height units, south row first, west
  to east; the first value absolute, the first of each later row the difference from the
  first of the row before, every other value the difference from its west neighbour) and
  `sources` (8-bit: 0 for a point no source covered, whose height is then 0, else the
  position in `sources` plus one). zstd at level 19, PLAIN encoding, like the city file.
  The canonical dump prints the header as the city file's does and, per block, its
  points across and up, the smallest, largest and summed height, the CRC-32 of its
  decoded heights as little-endian 32-bit integers and its points per source.
- Baked files: `data/baked/` (ignored by git).

## Library API

- `citymap.CitymapError`, `citybake.CitybakeError`: the base class of every error each
  library raises on purpose.
- `citymap.__version__`, `citybake.__version__`: the version of the distribution.
- `citybake_cli.main.main(argv, commands)`: runs the command line and returns the exit
  code; `commands` replaces the list of subcommands, which tests use.
- `citybake_cli.main.Command`: one subcommand, with its name, help, argument setup and run
  function.
- `citymap.write_city(path, header, layers)` and `citymap.city_bytes(...)`: write a city
  file from `LayerArrays` (features already in file order, grouped by block); the writer
  adds `format`, `format_version`, `layers`, `row_groups` and `settings.zstd_level`.
- `citymap.read_city(path or bytes) -> CityFile`: the header, each layer as flat arrays
  (per feature its block, kind and offset into its parts; per part its role and offset
  into its vertices; absolute x and y in units), and the row groups.
- `citymap.dump(city) -> str`: the canonical dump. `citybake dump <file>` prints it.
- `citymap.terrain_bytes(header, heights, sources)` and `citymap.write_terrain(path, ...)`:
  write a terrain file from the whole grid (two arrays of `points_y` rows of `points_x`
  points, south row first); the writer splits it into blocks, counts the points per
  source and adds `format`, `format_version`, `points_x`, `points_y`, `blocks_x`,
  `row_groups` and `settings.zstd_level`.
- `citymap.read_terrain(path or bytes) -> TerrainFile` (header, `heights`, `sources`, row
  groups), `citymap.terrain_dump(terrain) -> str`, and `citymap.is_terrain(bytes)`, which
  tells the two kinds of file apart by their header key; `citybake dump` and
  `citybake stats` take either kind.

## Geometry

Every layer goes through the same steps, in this order, on whole arrays (`citybake.geometry`):

1. **Decode** the WKB with Shapely.
2. **Densify**: an edge whose ellipsoid length (`citybake.spans.edge_lengths`, on our own
   math) exceeds 1 000 m is divided, in degrees, into the fewest equal pieces no longer
   than 1 000 m, the new vertices interpolated linearly in longitude and latitude
   (`citybake.geometry.densify`). Overture's edges are straight in degrees; projected, a
   long edge bends (computed for Tokyo: 1.4 cm over 1 km, 8.8 to 9.4 cm over 2.5 km,
   1.4 to 1.5 m over 10 km). Simplification removes the new vertices again where the bend
   stays within the layer's tolerance.
3. **Project** with the transverse Mercator of the area's anchor
   (`citybake.projection`): EPSG method 9807 on WGS84 in Krüger's fourth-order series (the
   JHS formulas of IOGP Guidance Note 7-2), central meridian and natural origin at the
   anchor, scale 1, no false easting or northing; x is the easting and y the northing from
   the anchor, negative west and south of it. `AreaProjection` holds the projection and
   the area's extent (the rectangle of `size_m` centred on the anchor). The inverse
   iterates the latitude a fixed eight times. Every sine, cosine, arctangent, inverse
   hyperbolic function, logarithm and exponent on the way comes from `citybake.ieeemath`
   (see below), so the vertices are the same on every system.
4. **Clip** to the area's extent. A building is kept whole when the centre of its bounding
   box lies inside the extent or on its edge, so it may reach past the edge. Other area
   layers are intersected with the extent; lines are cut at it, and a line that leaves and
   comes back stays one feature with several parts; points are kept inside the extent or
   on its edge. The extent may reach a few metres past the box the data was fetched for
   (the report gives how far); a feature lying wholly in that strip is not in the fetch.
5. (Filters that need metres belong to each layer.)
6. **Simplify** with the layer's tolerance from `bake.toml` (Douglas–Peucker through
   Shapely, `preserve_topology=False`). Protected vertices (later: span boundaries) end
   the stretches that are simplified, so they are never removed.
7. **Round** to the coordinate unit, halves away from zero: the metres are multiplied by
   1/unit (an exact integer for 0.1, 0.2 and 0.25 m) and rounded explicitly, since
   NumPy's rounding takes halves to the even neighbour.
8. **Clean**: drop repeated vertices and vertices on a straight line (on rings also
   spikes), never protected ones and never the ends of a line; the closing vertex of a
   ring is not kept.
9. **Validate** each ring: at least three distinct vertices, a non-zero area (exact, in
   integers) and no self-crossing (Shapely's `is_simple` on the rounded ring). A feature
   whose simplified form fails is taken unsimplified, rounded and cleaned; if that fails
   too it is dropped and counted under "invalid geometry".
10. **Wind**: outer rings counter-clockwise, holes clockwise, in the x-east, y-north frame;
   each ring also carries its role (0 outer, 1 hole). A MultiPolygon stays one feature
   with several outer rings.
11. **Blocks and order** (`citybake.blocks`): blocks are squares of the block edge
    counted from the anchor, the origin of the file's system; a feature belongs to the
    block of column ⌊x / B⌋ and row ⌊y / B⌋ of the centre of its bounding box (or to the
    one block of the whole map). `BlockGrid` starts at the block of the extent's
    south-west corner (`block_min`); a block's index is (r − r₀) · `blocks_x` + (c − c₀),
    and blocks follow the Morton curve of (c − c₀, r − r₀). Inside a block features follow
    the Morton curve of their centre's offset from the block's corner, ties broken by the
    Overture id. A 10 km area around its anchor spans six columns of 2 km blocks, the
    outer ones half wide.

The output is `FlatGeometry`: per feature an offset into its parts, per part an offset
into its vertices, integer x and y in units from the anchor, the role of each part, the
input row of each feature, and the drops by reason.

**Our own math** (`citybake.ieeemath`). IEEE 754 fixes the result of addition,
subtraction, multiplication, division and square root; the functions of Python's `math`
and NumPy's `sin`, `tan`, `arcsinh`, `power` or `hypot` come from the C library or NumPy's
own loops and may differ in the last bit between systems. The module gives `sin`, `cos`,
`tan`, `atan`, `atan2`, `asin`, `exp`, `log`, `sinh`, `cosh`, `tanh`, `asinh`, `atanh` and
`norm` (√(x² + y²)) from those five operations, `floor`, `abs`, `where`, `frexp` and
`ldexp` only, with fixed argument reduction (sine and cosine by multiples of π/2 split in
three parts, the arctangent reduced to |x| ≤ tan(π/12), the exponent by multiples of ln 2
split in two, the logarithm through `frexp` and the series of atanh((m − 1)/(m + 1))),
polynomials by Horner's rule with decimal literals, and no reductions that NumPy might
reorder. One code path serves arrays and single numbers. The tests compare each function
with `math` within 4 units in the last place, pin the SHA-256 of the result bits of
100 000 seeded inputs per function and for the projection, and read the modules of the
bake path with `ast` to refuse any call of a library transcendental function, `hypot`,
`dist`, `pow`, `np.dot` or a `**` with a non-integer exponent. `geographiclib` stays as
the reference of the tests, of the report's check of span boundaries and of the
inspection's range check; it measures, and reaches no file.

Measured on Tokyo's 224 624 fetched buildings at 0.1 m with 0.3 m tolerance: 223 995
kept, 626 outside the box, 3 invalid, 7 kept unsimplified; 1 115 741 vertices; 4 s.

## Bake

`citybake bake` reads, `citybake.pipeline.bake` transforms, `citymap` encodes; the library
reads no file.

- **Layer registry** (`citybake.layers.LAYERS`). A layer module declares `NAME`, `CODE`,
  `RAW_TYPE`, `COLUMNS` (the raw columns it reads), `DROP_REASONS` and
  `bake(raw, projection, settings, timer) -> LayerOutput`. The pipeline, the input
  checks, `--layers` and the report iterate over the registry: a new layer is a new
  module and one entry there. Its columns in the city file are declared in
  `citymap.schema.LAYER_COLUMNS` and in `viewer/reader.js`.
- **The area**: the bake reads the anchor and size from the area file (`--areas-dir`,
  `areas/` by default; without them, those the fetched box gives) and covers the area's
  extent; the box of the fetch stays in the header and the notice.
- **Order of steps**, each timed: read, decode, densify long edges, project, place span
  boundaries (layers with spans), set heights (segments), clip, filter, simplify, round,
  clean, validate, wind, assign to a block, sort, encode.
- **Blocks**: block edge 2 km by default, counted from the anchor; a feature wider or
  taller than a block goes into the whole-map block; the file's `block_min` and
  `blocks_x` give the block grid. Measured on 2026-11-25 (files of 2026-11-24, re-encoded
  with their coordinates and blocks moved to the box's centre): a 10 km area spans six
  columns instead of five, +1.8 % (Osaka) to +10.1 % (Kamikōchi) in size from the extra
  row groups; 2.5 km blocks gave −2.3 to −20.8 %, 5 km −8.1 to −55.4 %. The edge is the
  setting `[format] block_m`.
- **Buildings** (`citybake.layers.buildings`): dropped when underground, when the centre
  of the bounding box lies outside the area's extent, or when the projected footprint is below
  `buildings.min_area_m2` (10 m²); holes below `min_hole_area_m2` (20 m²) closed. Height:
  `height`, else floors × `floor_height_m` (3 m), else the class default of
  `[buildings.class_height_m]`, else `fallback_height_m` (6 m), with the source stored
  (1 measured, 2 floors, 3 class default, 4 fallback). Lower height when above zero, the
  parts flag, and the group code (subtype first, then class; table in the module) as
  the layer's `kind`. Columns: `height_dm`, `min_height_dm` (decimetres),
  `height_source`, `has_parts`.
- **Segments** (`citybake.layers.segments`): roads and rail of the classes listed in
  `[segments]` of `bake.toml` (all by default) are kept, ferry routes (subtype water)
  dropped. Each segment stays one feature, several parts when it leaves the box and comes
  back. Its kind (1 road, 2 rail) is the layer's `kind`; `class` and `subclass` hold the
  codes of the format's tables (a subclass missing but `is_link` in the road flags gives
  the link subclass). What changes along it becomes spans (`citybake.spans`), four
  integers each: kind (1 bridge, 2 tunnel, 3 order with the level as value, 4 width in
  decimetres, 5 indoor, 6 covered), value, first and last vertex. Bridge, tunnel, indoor
  and covered come from `road_flags` for roads and from `rail_flags` for rail; a road is
  one-way when an access restriction denies travel heading backward with no condition
  (`oneway`); a rule without a range covers the whole segment;
  rules overlap freely; a missing level adds nothing. A range boundary is placed at its
  fraction of the segment's length on the WGS84 ellipsoid (each edge measured with the
  ellipsoid's two radii of curvature at its middle latitude, which equals the geodesic
  length to within 1e-6 of it on these edges; `geographiclib` is the reference in the
  tests and in the report's check), on the projected line, before clipping: it takes an
  existing vertex within one coordinate unit, otherwise a vertex is inserted. Every span
  end is protected: simplification works between protected vertices (each vertex carries
  its index through GEOS as Z) and cleaning keeps them. Clipping maps each kept piece back
  to positions on the original line and trims the spans; a span with no length left is
  dropped and counted. Most segments have no rules and lie inside the box; they pass as
  whole arrays, the rest one by one.
- **Heights** (`citybake.heights`, values in `[heights]` of `bake.toml`): Overture has
  no elevation of decks or tunnels, so every vertex of a segment gets a height derived
  by rules, on the whole segments before clipping, in metres from the anchor. Targets
  per edge: a bridge or a level above 0 at 6.5 m per level (a bridge without a level
  3.0 m); a tunnel, indoor or covered edge below level 0, 8.0 m down per level; an
  open edge below level 0 6.5 m down per level; else 0. A tunnel without a level below 0
  is a passage at grade (through a building or a gate) and takes its level's target. Where two segments cross without
  a shared connector, the higher-level deck is raised as a whole until its underside
  (height minus 1.5 m, footways 0.6 m) clears the lower line by 5.0 m (roads), 6.0 m
  (rail) or 2.5 m (footways), lowest level first. Vertices are joined into nodes through
  the JSON copy of `connectors`. A deck that runs on through a node keeps its height
  there (a road or rail deck its own, over a footway deck). Pins: portals (a tunnel
  meeting anything else but a footway deck) at −6.5 m; junctions of three or more ground
  edges, nodes between open and ground edges, the end of a road or rail deck or of a
  tunnel where two or more roads or railways on the ground meet, and the end of any deck
  or tunnel inside a line on the ground, at 0; footway decks at their height, also where
  they meet a tunnel; nodes where only footways, paths, cycleways or steps on the ground
  meet at their target. Steps never hold a deck height: they climb at their grade. Then two passes, each taking
  every node's target within the largest lower and smallest upper bound over its paths
  to pins (a path allows the sum of grade times length; two Dijkstra searches over the
  nodes a height other than 0 can reach): first the decks, over road and rail edges only,
  a line joining a deck that runs on reaching it along the deck only; then everything
  else with the decks pinned. Where the bounds cross, the height is interpolated between
  the two pins and the ramp is steeper than allowed. Highest grades: motorway 5 %, link
  7 %, trunk and primary 6 %, other roads 8 %, rail 3.5 %, footways 8 %, steps 50 %.
  Ramp ends are inserted as vertices; clipping interpolates heights at its points;
  simplification keeps every vertex where the grade changes, so heights stay linear
  between kept vertices. Last, every vertex of a footway, path or cycleway on the
  ground lies at 0 unless it meets a deck it does not run under: footways beside a road
  ramp stay on the ground, and only a footway's edge at a footbridge's end slopes.
  Measured on Tokyo (release 2026-11-18.0): 302 ramps of roads other than footways and
  40 of rail left steeper than their grade, where a portal or deck lies a few metres
  from a junction; 3 007 nodes where a ramp did not fit with the first rules, 949 now.
- **Water** (`citybake.layers.water`, registered as `water_areas` and `water_lines`, both
  reading the raw `water` type): features of subtype `physical` (bays, seas, shoals,
  waterfalls: they exist for labels and overlap the real water) and points are dropped;
  each layer counts the other's geometry type as dropped to it, so each adds up on its
  own. Polygons are projected, repaired with `make_valid` when invalid, intersected with
  the box, merged with `shapely.union_all` (step "merge"), split into single polygons
  and passed through the polygon steps; holes stay holes. A merged polygon is credited
  to every input inside it (for the notice) and takes the id of the first of them (for
  order and `.ids.tsv`); the report says how many inputs went into the written
  polygons. A GEOS error in the merge keeps the clipped polygons unmerged and counts one
  failed merge. Water polygons carry no kind. Lines are cut at the box and simplified,
  with a kind from a table in the module (river, stream, canal, drain, ditch; fish pass
  and tidal channel as other; any other class 0). A polygon larger than a block goes
  into the whole-map block like any other feature.
- **Green** (`citybake.layers.green_areas`, reading `land_use`, `land` and
  `land_cover`): parks are `land_use` of subtype park; grass is `land_use` of class grass
  and `land` of subtype grass; forest comes from `[green] forest_source`: `land_cover`
  (subtype forest, only the level whose `min_zoom` is `land_cover_level`; the other level
  is dropped as "coarser level"), `land` (subtype forest) or both. Other rows of those
  types are skipped and not counted. Each kind goes through the water path (repair,
  clip, merge, split) on its own; kinds are never merged with each other, so a forest in
  a park is two features. Trees mapped as points are skipped here like any row the layer
  does not take.
- **Trees** (`citybake.layers.trees`, reading `land`): every point of subtype tree is a
  feature of one vertex, kind 0, written whenever the bake includes the layer; a point
  outside the area is dropped as "outside the map box". An area whose data has no tree
  points (Kamikōchi) gets the layer with no features.
- **Walls** (`citybake.layers.walls`, reading `infrastructure`): barriers of class wall,
  retaining wall and city wall;
  other infrastructure is skipped and not counted, points are dropped. A polygon becomes
  its rings' outlines; lines are cut at the box and simplified with `[walls] tolerance_m`.
  The height is the data's where it is above 0, otherwise the kind's height from
  `[walls]`; where a wall stands never changes it, so the palace and castle walls, mapped
  as retaining walls without a height, are as low as any retaining wall.
- **Land use** (`citybake.layers.land_use`, reading `land_use`, `land` and
  `infrastructure`): every land use feature the green layer does not take (it keeps
  the subtype park and the class grass), by a table of subtype and class: residential;
  developed commercial, retail and institutional as commercial, developed industrial
  and resource extraction as industrial, developed brownfield, construction and
  landfill as construction; education, medical, religious, cemetery; recreation as
  sport except the class playground, golf and winter sports as sport; pedestrian as
  plaza; horticulture as garden; transportation as transport; military;
  entertainment and campground as entertainment; agriculture and aquaculture as
  agriculture; any other subtype as kind 0, listed in the report. From `land` the
  subtypes shrub, sand and rock (as sand) and wetland; from `infrastructure` the
  parking polygons (transit, parking). Other rows are skipped and not counted; points
  and lines of a kept kind are dropped. Each kind goes through the water path on its
  own and the polygon steps with `[tolerance_m] land_use` (2.0 m when left out); a
  pitch inside a school is two features.
- **Road points** (`citybake.layers.road_points`, reading `infrastructure`): points of
  subtype transportation and class crossing, stop or give_way (kinds 1, 2, 3), one vertex
  each; other rows are skipped and not counted, other geometries dropped as "not a
  point", points outside the box dropped. A crossing's marking comes from OpenStreetMap's
  tags in `source_tags`, the first present of `crossing:markings` (yes marked, no none,
  zebra, ladder, lines and their `:` variants, dashes, dots, surface, any other value
  "other"), `crossing` (unmarked and no none, zebra, marked, uncontrolled and
  traffic_signals marked, others unknown) and `crossing_ref` (zebra, others unknown),
  using the first part of a value with `;`; stops and give-ways have marking 0. The
  report gives rows read by class, points written by kind, crossings by marking and the
  `crossing:markings` values counted as other.
- **Attribution**: `citybake_cli/attribution.toml` mirrors Overture's attribution page
  (address and date read are in it), keyed by the dataset names found in `sources`. The
  credit line is Overture with its release, then each dataset found in the kept
  features' sources, in the table's order. A dataset missing from the table stops the
  bake before anything is written.
- **Report** (`<area>.report.json`): per layer read, written and dropped by reason (they
  add up); building figures (height sources, data sources, class defaults used, groups,
  holes closed, vertices before and after simplification); segment figures (segments by
  kind and class, spans by kind, boundaries on a vertex and inserted, spans dropped by
  reason, rules not used, segments with several parts, where subclasses came from, the
  distance of every fifth placed segment's boundaries from their exact geodesic position
  against the bound of one unit plus 0.1 m, vertices per segment); water figures (read by
  subtype and geometry type, inputs repaired, polygons into and out of the merge, failed
  merges, islands, the area of the inputs, after clipping and after merging against the
  box, whether the areas are consistent, lines by kind); green figures (read by type,
  subtype and class, rows skipped, the forest source and level, per kind read, merged,
  written and its area, failed merges, forest over park or grass); tree figures (the
  tree points found, written, and dropped by reason); wall
  figures (read by class and geometry type, written and length by kind, counts by kind
  and height source); land use figures (read by type, subtype and class, rows left to
  the green layer or of no kind, per kind read, merged, written and its area, failed
  merges, the subtypes and classes of kind 0); sizes (per layer and column,
  raw and stored, header bytes, bytes per building, vertex and km² of the extent); the
  area figures (`figures.area`: anchor, size, extent, block grid, the fetched box, and
  `reach_past_box_m`, the largest distance by which the area's outline, sampled every
  10 m, reaches past the projected box); step times; peaks of tracemalloc and Arrow's
  allocator; settings, release, tool version; sources. Sums of floating-point numbers that
  reach the report (water areas, wall lengths) are taken with `math.fsum`, which does not
  depend on the order NumPy chooses.
- **Notice** (`<area>.NOTICE.txt`): the ODbL notice with its link, the credit line, each
  dataset with its licence and the features it is the first source of (they add up to
  the file's features) and those that name it, the release, the box of the fetched data,
  the area (its size, its anchor and the projection), and how the file was
  made: the tool's name and version, where its source is (`[tool].source` in
  `bake.toml`), every setting, and the page the credits are worded after. No summary of
  the bake's steps in words: the settings and the tool's version say which rules ran.
- **Reproducible**: the same fetch, area file and settings give the same bytes on every
  run (no time in the file; order by Morton code and id; no parallel work) and are meant
  to give them on every system: every transcendental step runs on `citybake.ieeemath`. The
  one part not under our control is GEOS inside Shapely (simplify, intersection, union,
  repair); `tools/compare_bakes.py` compares two bakes of one area file by file.

## Fetch

- **Two steps per type.** First the remote read, with pyarrow: the type's files are
  opened as one dataset, their footers read in parallel, and only the row groups whose
  `bbox` statistics overlap one of the run's boxes (the boxes joined by `OR`) are fetched,
  with every column, into a local work file. Then DuckDB runs the type's SQL file
  (`sql/fetch_<type>.sql`) over that work file once per area: the box filter, the
  geometry as plain WKB (`ST_AsWKB`, in DuckDB's core; no spatial extension), the JSON
  copies, rows sorted by id, written with `COPY`.
- **Why pyarrow for the remote read.** Over the network DuckDB fetches the deeply nested
  columns of segments in many small requests. Measured on Kamikōchi's six row groups of
  segments: 413 s with DuckDB, 138 s with its `prefetch_all_parquet_files` setting, 21 s
  with pyarrow; DuckDB reads the same rows from a local file in well under a second.
  pyarrow also skips row groups under an `OR` of the boxes (segments: 57 of 16 384 row
  groups for the five areas), which DuckDB does not (water: 4352 of 4352 row groups read
  under `OR`).
- **One release per run**, the catalogue's `latest`, recorded in every manifest.
- **Anonymous access.** pyarrow's S3 filesystem with `anonymous=True` and region
  `us-west-2`: no credentials are looked up or sent. `AWS_ACCESS_KEY_ID`,
  `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN` are also removed from the process.
  DuckDB's spill files go to `data/duckdb/tmp/`, so the tool writes nothing outside the
  project.
- **Bytes read** are the compressed size of the row groups fetched plus the file footers,
  from the files' own metadata; the stored plan (`plans/<type>.txt`) lists, per file, the
  row groups fetched and the total.
- **No partial result.** Each area is written into `data/raw/<area>/.<release>.partial/`
  and renamed to `<release>/` when every type and the manifest are written; on any error
  every partial folder of the run is removed. An existing release folder is kept unless
  `--force` is given.
- **Retries** (`retries.py`, settings in `fetch.toml`). The S3 client retries each request
  up to `client_attempts` times (10). When the read of a type still fails with a network
  error, the read of that type runs again after a pause (10, 30, 90 s; the last pause
  repeats), up to `type_retries` times (3); the types already written stay. The catalogue
  read is retried the same way. A network error is an `OSError` whose text holds a
  transient AWS error name (`NETWORK_CONNECTION`, `REQUEST_TIMEOUT`, `SLOW_DOWN`,
  `SERVICE_UNAVAILABLE`, `THROTTLING`, `INTERNAL_FAILURE`; pyarrow gives no error code), a
  socket timeout or reset, or for the catalogue an HTTP 429 or 5xx; anything else stops
  the fetch at once. Every retry is logged, and the manifest lists the retries of the run
  (`run.retries`: type, attempt, error, pause) and the settings used (`settings`).
- `--source` points the fetch at a local folder of the bucket's layout
  (`<release>/theme=<theme>/type=<type>/*`); the tests use it with small synthetic
  releases.

## Terrain

The ground's heights come from elevation tiles, not from Overture, and go into a terrain
file of their own beside the city file; the city bake does not read them.

- **One provider per area**, the first of `terrain.toml` whose boxes hold the area's whole
  box: GSI's elevation tiles for Japan (its extent rounded outward, 122–154° E, 20–46° N),
  Mapterhorn's for the rest of the world. Another national provider is one more entry.
- **GSI**: 256 px PNG tiles of every level the settings list (DEM1A at zoom 17, DEM5A,
  DEM5B and DEM5C at 15, DEM10B at 14) over the box widened by max(50 m, 3 spacings);
  x = 2¹⁶R + 2⁸G + B at 0.01 m, (128, 0, 0) for no data. A 404 is recorded as absent:
  DEM1A is missing at Tokyo's palace and in all of Osaka, and DEM5A has holes (probe of
  2026-11-24).
- **Mapterhorn**: 512 px Terrarium tiles in lossless WebP (h = 256R + G + B/256 − 32768)
  at zoom 15; for a 404 the tile of the next coarser zoom that holds it, down to 12. The
  version (`download_urls.json`) and, from the coverage index, the sources it lists for
  each zoom-12 tile over the box go into the manifest.
- **Requests**: the standard library's HTTP client, four at a time, User-Agent
  `citybake/<version>` and nothing else that identifies anyone; a timeout, a reset
  connection, HTTP 429 or 5xx is retried after the pauses of `[retries]` in `fetch.toml`
  (`type_retries` times); any other HTTP error stops the area.
- **Output**: the tiles as received under `tiles/<level>/<z>/<x>/<y>.<png|webp>` and
  `manifest.json` (area, box, provider and version, date and time, tool, settings, every
  stored tile with its SHA-256, size, `ETag` and `Last-Modified`, every absent tile, the
  coverage, and the run's requests, seconds and retries). Written into
  `.<date>.partial/` and renamed when complete; an existing folder of the day is kept
  unless `--force`.
- **Bake** (`citybake bake-terrain`; `citybake.terrain` samples, `citybake_cli.terrain_bake`
  reads, decodes and writes): the newest terrain fetch, every tile checked against its
  SHA-256, decoded with Pillow into metres (NaN for no data). Grid points every
  `cell_m` from the anchor, the origin of the city file's system, over the area's extent
  (from the area file, as the bake reads it); each point back to longitude and latitude
  by the inverse transverse Mercator, then to Web Mercator pixels at a level's zoom by
  gy = (½ − atanh(sin φ) / 2π) · 2^z · size − ½ on our own math, and its height
  the bilinear mix of the four pixel centres around it. Levels finest first (GSI's in
  the settings' order, Mapterhorn's zooms from the highest): a point takes the first
  level whose four pixels all hold data; one no level covers gets height 0 and source 0.
  Heights are rounded to the unit, halves away from zero. Levels are loaded one at a
  time, so only one level's tiles are in memory.
- **Sources and credits**: GSI's points take their level's source; a GSI source no point
  took is left out. Mapterhorn's tiles do not say which source gave a pixel, so each
  point takes the finest source the coverage index lists for its zoom-12 tile, and every
  source listed over the box is credited (Copernicus GLO-30 is listed everywhere as the
  world's filler). Credit, licence, kind, datum and the page each wording follows come
  from `src/citybake_cli/terrain_sources.toml` (keys may end in `*` for a source split
  into parts); a source missing from it stops the bake. The attribution is the sources'
  credits in the table's order, each once.
- **Outputs**: `data/baked/<area>.terrain.parquet`; `<area>.terrain.NOTICE.txt` (each source
  with licence, credit, kind, datum, points and further duties, the points without
  data, provider and version, date of the fetch, box, tool, settings, where the tool's
  source is as `bake.toml` states it); `<area>.terrain.report.json` (points per source,
  per level and without data, lowest and highest height, tiles read per level and zoom,
  sizes, step times, settings). The same tiles and settings give the same bytes.

## Inspection

Counts are SQL over the fetched files (`citybake_cli/sql/inspect.sql`, one named query
per topic). Vertex counts, holes, geometry types, water and green areas, and overlaps are
computed with Shapely in the area's projection, the bake's own (the transverse Mercator
of the box's centre, long edges densified), clipped to the box in degrees first. The
range-measure check takes up to 2000 segments with inner connectors and compares each
connector's stated position `at` with the fraction of geodesic length (`geographiclib`,
the reference), of planar length in degrees, and of length in the area's projection.

## Configuration

- `pyproject.toml`: the distribution, its pinned direct dependencies, and the settings of
  ruff, pyright and pytest.
- `requirements-lock.txt`: every installed package with its exact version, written by
  `pip freeze --exclude-editable`.
- `licences.toml`: the licence of every package and of the components bundled inside them.
- `bake.toml`: the bake settings, written into every city file's header: `[heights]`
  (the rules of the segment heights), `[format]`
  (unit 0.1 m, block edge 2 km, zstd level 19), `[tolerance_m]` per layer (`land_use`
  may be left out), `[buildings]`
  (minimum area and hole area, floor height, fallback height, `[buildings.class_height_m]`),
  `[segments]` (the road and rail classes to bake), `[green]` (forest source and land
  cover level, no other key), `[walls]` (tolerance and the height of each kind) and `[tool].source`. Starting values, revisited from pictures. The library checks them.
- `fetch.toml`: the retry settings of the fetch, read by `citybake fetch` (another file
  with `--settings`, which must then exist) and recorded in each manifest, never in a city
  file: `[retries]` (`client_attempts`, `type_retries`, `catalog_retries`, `pauses_s`)
  and `[timeouts]` (`catalog_s`, `s3_connect_s`, `s3_request_s`; 0 means no limit of our
  own). Every key may be left out, and without the file the defaults hold; a wrong value
  or an unknown key stops the fetch before any network access.
- `src/citybake_cli/attribution.toml`: the credit of every source dataset.
- `terrain.toml`: `[grid]` (spacing 5 m, height unit 0.1 m, block edge 2 km, zstd level),
  `[requests]` (requests at a time, timeout) and `[[providers]]` in order (name, coverage
  boxes, address template, and GSI's levels or Mapterhorn's zooms, coverage index and
  version list). Every key is required and checked before any network access. The grid
  goes into each terrain file's header, the whole file into each terrain manifest.

## Platform and running

- Python 3.14 in a virtual environment `.venv/` in the repository root; Node 24 for
  pyright, installed with npm into `.tools/pyright/`.
- Install: `pip install -r requirements-lock.txt`, then `pip install --no-deps -e .`.
  setuptools builds the project in pip's temporary build environment and is not installed
  into `.venv/`.
- The command `citybake` is a console script of the distribution.

## Errors and reports

- Each library raises its own exceptions, derived from its base class. Any damage to a
  city file raises `citymap.CityFileError` (a `CitymapError`), naming the row group by
  layer and block where it can; nothing else leaves `read_city`. Before pyarrow sees a
  file, the reader parses its footer with its own bounds-checked Thrift reader, checks
  the schema and every column chunk, and hands pyarrow a rebuilt footer holding only the
  checked fields: pyarrow 26 aborts the process on some damaged footers (measured). The
  row group CRC-32s cover the data pages. The viewer's reader does the same checks on the
  raw footer before hyparquet builds its metadata (hyparquet did not finish on a schema
  with a negative child count) and reads one column at a time.
- The command line catches those two base classes only and prints one line,
  `citybake: error: <message>`, to standard error with exit code 1. `--debug` adds the
  traceback. Any other exception is a bug and keeps its traceback.
- The command line's own errors (a missing area file, a refused box, a failed fetch)
  are `citybake_cli.errors.CliError` and are reported the same way.
- Exit codes: 0 success, 1 library or command error, 2 usage error (argparse's own).

## Testing

- Five checks, run from the repository root before every commit: `ruff format --check`,
  `ruff check`, `pyright` (standard mode, `src/`, `tests/`, `experiments/` and
  `tools/`), `pytest` and `node --test "viewer/**/*.test.mjs"`.
- Golden terrain files in `testdata/golden/`: `handmade.terrain.parquet`, assembled from
  the spec by the same byte-level writer, and `full.terrain.parquet`, written by the
  writer (two sources, a point without a source, negative heights, narrower last
  blocks), each with its dump written by hand; truncations, a changed byte per block,
  absurd counts and seeded random damage go to both readers as for city files, and the
  conformance test compares both readers' dumps of every golden and baked terrain file.
- Golden files in `testdata/golden/`, each with its canonical dump written by hand:
  `handmade.city.parquet`, assembled byte by byte from the spec by
  `tests/handmade_parquet.py` without pyarrow or the writer, and `full.city.parquet`,
  written by the writer, covering every header field, holes, several outer rings, the
  whole-map block, an unknown code and an unknown layer. A test fails when the writer's
  bytes for the golden city change: that is a format change and goes through the spec.
- Damaged input: every truncation of the golden files, a changed byte in each row group,
  absurd counts, an oversized header, seeded random damage and arbitrary bytes; both
  readers must give a value or their format error, nothing else.
- Conformance: `tests/test_conformance.py` dumps every golden file and every city file
  in `data/baked/` with both readers and compares the bytes, naming the first differing
  line.
- The licences of the libraries in `viewer/vendor/` are checked by a test like the Python
  ones.
- The viewer's mesh building and address parsing, and the screenshot tool's options and
  image checks, are tested under Node without a browser; the image checks decode small
  PNG files that `viewer/tools/testdata/make-pngs.mjs` builds in memory (one of them
  written with all five PNG row filters by its own encoder). A pytest test checks that every view's target lies in its
  area's box and, with fetched data, that its landmark id is in the data with that name.
- Tests that need fetched data are marked `realdata` and use the `raw_area` fixture, which
  skips them with a note naming the data when `data/raw/<area>/` is absent.
- A test reads the licence of every installed package and compares it with
  `licences.toml`; an unlisted package or a licence outside the allowed list fails it.
- A test checks the import direction between the three packages.
- Our own math and the projection: each function of `citybake.ieeemath` against Python's
  `math` on seeded inputs over the range the bake uses it in, within 4 units in the last
  place; the SHA-256 of the result bits of 100 000 seeded inputs per function and of the
  forward and inverse projection, recorded in the tests, so that a run of `pytest` on
  another system checks the bits there too; the worked example of IOGP Guidance Note 7-2
  for method 9807; distances of 1 000 seeded pairs per test area against `geographiclib`;
  and a test that reads the modules of the bake path with `ast` and fails on any call of
  a library transcendental function, `hypot`, `dist`, `pow`, `np.power`, `np.dot`,
  `np.polyval` or a `**` with a non-integer exponent, naming the module and line.
- The same bytes on two systems: `tools/compare_bakes.py` compares the folders of two
  bakes of one area (SHA-256 of every file; the reports without `steps_seconds`,
  `total_seconds`, `memory` and `placement_error_m`) and prints the first differing line
  of the dumps of a city or terrain file that differs. The check of Tokyo on Linux
  against Windows is postponed by the owner (2026-11-25); the pinned bits are the part
  that any system's `pytest` checks.
- Fetch and inspection are tested on small synthetic releases written by
  `tests/overture_fixture.py` in the bucket's layout, with the column types of the real
  schema for the columns the tool reads.
- Randomized tests use the standard `random` module with fixed seeds.
- The measurement of the city file candidates lives in `experiments/format-bench/`,
  outside the product packages but under the same checks; its tests run in `pytest`
  (the folder is on pytest's and pyright's path).

## Extension points

- **A subcommand:** a `Command` added to `COMMANDS` in `citybake_cli.commands`.
- **A layer:** a module in `citybake/layers/` with the declarations above, one entry in
  `LAYERS`, its columns in `citymap.schema.LAYER_COLUMNS` and `viewer/reader.js`, its
  codes in the format spec, and a golden file with a hand-written dump.
- **A field of a layer:** a column in its `LayerOutput.columns`, declared in both readers
  and the spec; older readers skip it.
- **An output:** written by `citybake_cli.bake.run_bake` next to the city file.
- **A fetched type:** an entry in `citybake_cli.overture.TYPES` and its
  `sql/fetch_<type>.sql`. A type added later means fetching every type of the area again,
  from the release current then, so that all layers come from one release.

## Decisions

| Date | Decision | Reason |
|---|---|---|
| 2026-11-22 | Python first; a rewrite in another language may follow and is then compared on the same areas | The heavy work runs in C and C++ libraries (GEOS, Arrow, DuckDB, NumPy) whichever language calls them; the risk of this phase is in the data and the format |
| 2026-11-22 | Three packages in one distribution | Another project can take the format alone or the bake alone; one install and one version line keep it simple |
| 2026-11-23 | setuptools as the build backend | Supports three top-level packages in one distribution; the alternatives either support one package (flit) or depend on an MPL-2.0 package (hatchling) |
| 2026-11-23 | pip and a frozen list, no lock tool | Python brings pip; `pip freeze` gives the same versions on re-install without another tool |
| 2026-11-23 | pyright from npm, not mypy | mypy depends on an MPL-2.0 package; the PyPI wrapper of pyright downloads the npm package at run time anyway |
| 2026-11-23 | Only licences that oblige nothing: MIT, Apache-2.0, BSD-2/3-Clause, 0BSD, ISC, Zlib, CC0-1.0, PSF-2.0; GEOS (LGPL-2.1) as the one exception | The owner's rule: nothing that could oblige the owner to open code; GEOS stays a separate, replaceable library |
| 2026-11-23 | Randomized tests on fixed seeds, no property-testing library | The widely used library is MPL-2.0; fixed seeds make every run the same |
| 2026-11-23 | The fetch reads each type once per run with pyarrow, then writes each area's file with DuckDB from a local work file | DuckDB's remote reads of nested columns are slow over a long network path (segments: 413 s against 21 s); pyarrow skips row groups under an `OR` of the boxes |
| 2026-11-23 | DuckDB's spill files and any extension stay in `data/duckdb/` | The tool writes nothing into the user's home folder |
| 2026-11-23 | The bake's geometry in a fixed order: project, clip, simplify, round, clean, validate with an unsimplified fallback, wind | Placing anything after rounding or simplifying moves it; rounding can break rings, so validation comes after it |
| 2026-11-23 | The city file form is Parquet with our schema | Measured: the container of our own was never half the size of Parquet on Tokyo and Osaka (smallest ratio 0.60), Parquet opened in DuckDB and read back in at most 0.06 s |
| 2026-11-23 | The city file is Parquet with our schema; header in the key-value metadata with a CRC-32 per row group | The measurement's rule chose Parquet; the browser reader does not check Parquet's page checksums, so the format carries its own |
| 2026-11-23 | The readers check and rebuild the Parquet footer themselves before the Parquet library reads it | pyarrow 26 aborted the process and hyparquet did not finish on some damaged footers in the randomized tests |
| 2026-11-23 | One module per layer behind a registry | The next layers add files, not edits to shared code |
| 2026-11-23 | Credits from a table that mirrors Overture's attribution page; an unknown dataset stops the bake | The data's own licence fields do not give the credit wording; no credit line is typed by hand |
| 2026-11-23 | The viewer is static files with vendored libraries and an import map, no bundler | Any static server runs it; nothing to install or build |
| 2026-11-23 | The screenshot tool drives an installed browser over the DevTools protocol with Node's own WebSocket, and decodes PNG itself | No browser-automation package to install or licence-check |
| 2026-11-23 | A view of a line landmark aims at the line's point nearest to a reference point | A long segment's bounding-box centre lay 2.4 km from the line it belongs to (Bangkok's elevated rail) |
| 2026-11-23 | Segments stay whole; what changes along them is stored as spans between protected vertices | Cutting at boundaries multiplies features and breaks ribbons; vertex indices keep their meaning through clipping and simplification, fractions do not |
| 2026-11-23 | Edge lengths from the ellipsoid's radii of curvature, `geographiclib` as the reference | One inverse problem per edge in Python took 11 s of Tokyo's bake; the radii give the same length to within 1e-6 on these edges, on whole arrays |
| 2026-11-23 | A bridge deck is flat; the ramps lie on the lines that lead onto it | Ramps inside short footbridges drew them as peaks |
| 2026-11-23 | Heights of road and rail vertices are computed by the bake and stored per vertex (`zs`), empty when a segment lies on the ground | The owner's decision: a game uses the same heights as the viewer; +51 KB for Tokyo on an emulation, against +62 KB for a height on every vertex |
| 2026-11-23 | A tunnel without a negative level is a passage at grade; a deck running through a node keeps its height; footways on the ground do not ramp; steps are the way down | The owner's review: entrances and gates drawn as tunnels with trenches, saw teeth and spikes on footbridges (Tokyo: 400 spikes and dips over 1 m inside decks and footway ramps with the first rules, 208 after) |
| 2026-11-23 | Rail decks have no parapets; raised footways and steps are thin decks | Parapets stood between and across tracks side by side (229 crossings of raised tracks at equal height in Tokyo); walls to the ground drew saw teeth under stairs |
| 2026-11-23 | Ramps follow the data's connectors, not coordinates matched in file units | Coordinates see neither a side road joining mid-segment nor ends moved by clipping |
| 2026-11-23 | Decks give way to a portal, a higher deck or a junction within their grade's reach; ramps lie on the approaches as far as they reach | Flat decks with ramps on approaches only left 1 410 road ramps in Tokyo steeper than their grade (bridges are mapped with their own descent, street corners lie 10 to 50 m past them); the two passes left 384 |
| 2026-11-23 | The ground writes depth and is opened over trenches by a stencil mask | Only the ground writes depth before the trenches, so only it needs the stencil test; no merging or triangulating of holes |
| 2026-11-23 | Roads and rail in one buffer per kind of draw, ground ribbons sorted by level and rank | Fragments of one draw are written in primitive order, so the sort keeps the drawing order; draw calls per view fell from 12–76 to 9–44 |
| 2026-11-23 | Piers placed by a rule in the viewer, not stored | A game builds its own structures from the heights and widths; the rule uses the file alone |
| 2026-11-23 | A one-way segment is drawn at half its class width | Two carriageways are two one-way segments; at full width they overlapped (336 of Tokyo's 339 motorway segments are one-way) |
| 2026-11-23 | Land use is a layer of its own (code 8), apart from the green layer, twenty kinds | The owner's decision: the green layer keeps its meaning for trees and forest; residential, commercial and industrial stay three kinds though the viewer draws them alike; measured on the bake: +289 KB for Tokyo (5.6 %), +320 KB for Osaka |
| 2026-11-23 | Parking comes from `infrastructure`, open land from `land` | Land use holds no parking lots; shrub, sand and wetland are ground the map otherwise leaves blank |
| 2026-11-23 | Walls are a layer of their own (code 7), lines with a height and its source | No other layer's codes fit; measured on the bake: +81 KB for Tokyo (1.6 %) and +84 KB for Osaka, of which the layer's row groups store 47 and 49 KB and the footer the rest |
| 2026-11-23 | A wall's height: the data's, else its kind's (wall 2.0 m, retaining wall 1.0 m, city wall 6.0 m), whatever stands next to it | The map's rules hold in any city; a rule for walls along moats or in castle grounds fitted two places of the test areas and was dropped before it was committed |
| 2026-11-23 | The layers are named `segments`, `water_areas`, `water_lines` and `green_areas` | The names the layer changes use; the codes stay |
| 2026-11-23 | Water polygons are clipped, then merged with `union_all`, then split | Clipping first keeps large sea pieces small and gives the same result; `coverage_union` would fail on overlapping water |
| 2026-11-23 | Two registry entries for water, one module of rules | The registry maps one module to one layer; both layers read the same raw type |
| 2026-11-23 | Forest from `land_cover` at its finer level (min_zoom 8), no single-tree layer (the single-tree part replaced on 2026-11-25) | The comparison of the two sources on Kamikōchi; both are settings |
| 2026-11-23 | Template trees are placed by an integer rule in the reader, never stored (replaced on 2026-11-25: the rule and its grid are the viewer's) | Two readers in two languages place the same trees; the file stays small |
| 2026-11-24 | Network drops retried in two layers: the S3 client per request, then the whole read of a type | Two drops in two days outlasted the client's three attempts; retrying each request ourselves would duplicate the client and reach into pyarrow's threads |
| 2026-11-24 | The fetch's retry settings in `fetch.toml`, apart from `bake.toml` | `bake.toml` goes into every city file's header; network settings do not belong in map files |
| 2026-11-24 | Crossings, stops and give-ways are a point layer of their own (code 9) with the crossing's marking from three OpenStreetMap tags | Overture's crosswalk segments carry no tags; the points keep `source_tags` (Tokyo: `crossing:markings` on 6 176 of 16 022 crossings, Boston 14 799 of 17 427); a game can use the positions without the viewer's rules |
| 2026-11-24 | Terrain is a separate, optional file beside the city file, not a layer | The owner's decision; elevation comes under other terms than the ODbL city file, and a 10 × 10 km grid is large (computed: 8 MB of 16-bit heights at 5 m, 200 MB at 1 m) |
| 2026-11-24 | One elevation provider per area by its box: GSI's tiles for Japan, Mapterhorn's for the rest | The owner's rule, written as data in `terrain.toml`; GSI's tile list puts its elevation tiles among data usable with a credit only, and Mapterhorn's copies of GSI's data were made under an approval issued to Mapterhorn |
| 2026-11-24 | The terrain file in the city file's envelope: Parquet, a JSON header with a CRC-32 per block, zstd 19, PLAIN | The footer checks and both readers' Parquet and zstd libraries are already there and tested against damage |
| 2026-11-24 | Mapterhorn points take the finest source listed for their zoom-12 tile; every listed source is credited | The coverage index cannot say which source gave a pixel (probe of 2026-11-24); Mapterhorn credits the same way |
| 2026-11-24 | Road markings drawn by a rule in the viewer, not stored, off unless asked | The lines follow the stored segments and their drawn width, as the piers do; a game draws its own; every accepted image stays valid |
| 2026-11-24 | Lanes from the drawn width; stop lines across the whole street | Overture holds no lane counts (its draft for lanes is on hold); the side of the approach needs the driving side, which neither the data nor the area files hold |
| 2026-11-24 | The viewer cuts flat layers to the ground mesh instead of drawing them into a texture on it | A 10 km box at 1 m per pixel is 10 000² pixels, 400 MB as RGBA (computed), and a coarser texture blurs the roads; cut layers keep their colours, order and the stencil openings |
| 2026-11-24 | Decks and trenches take a base interpolated between their anchors on the ground | Bases from the ground under each vertex would bend a bridge down into the valley it crosses |
| 2026-11-24 | Tunnel mouths are anchors; a part's end inside a tunnel is not | A line cut at the map's box inside a tunnel ends on the hill above it: Kobe's Shinkansen, tunnel to viaduct to tunnel, was drawn about 170 m above its station |
| 2026-11-24 | With terrain, roads and rail on the ground are level across at the terrain file's surface height | On Kobe's mountain roads the 1 m data leans 3.5 to 3.7 % across the road, the 20 m mesh 34 to 54 %; the file's surface is 3 to 5 cm off at the centre line, the mesh about 1 m; a 5 m mesh drew 37.6 million triangles at 1 frame per second |
| 2026-11-24 | Level roads are pulled toward the camera instead of carving the ground | Carving needs the ground clipped by every road outline, which the viewer has no polygon clipping for; a pull along the line of sight keeps every pixel and changes only the depth test against the ground |
| 2026-11-24 | Pillow decodes the elevation tiles, in the command line only | WebP cannot be decoded without a codec; Pillow 13.0.0 is the one candidate with wheels for Python 3.14 on Windows and Linux; its licence MIT-CMU joined the allowed list with the owner's approval |
| 2026-11-25 | Trees mapped in the data are the `trees` layer of every bake; the grid of template trees is a viewer setting (`?treestep=`, 20 m), not a header field | The owner's decision: a drawing rule and its parameter bound every reader to one look and a new density needed a new bake; the mapped trees add 95 to 103 KB per city with trees (measured on the bake of 2026-11-24) |
| 2026-11-25 | No credit, licence link or file hash on the page; screenshots compared over the whole picture | The owner's request: the viewer and its pictures stay on this machine, where ODbL owes no notice; the credit stays in every file's header and notice, the hash in `window.viewerState` and `shots.json` |
| 2026-11-25 | Coordinates in the transverse Mercator of the area's anchor (EPSG method 9807, Krüger's fourth-order series) instead of a plane at the box's centre | The owner's decision: the old plane stretched up to 71 mm per 100 m at the north edge of Boston's box (computed against `geographiclib`) and gave every area a grid of its own; the series stays within 0.3 µm per metre of the ellipsoid in the 10 km areas |
| 2026-11-25 | Every transcendental step on the way to a file on our own functions from IEEE 754's five operations (`citybake.ieeemath`) | The same bytes on every system, the owner's rule; the C libraries' functions may differ in the last bit; the bits are pinned in the tests |
| 2026-11-25 | Areas defined by `anchor` and `size_m`; the five test areas 10 × 10 km around their box's centre; the fetch keeps the box | The owner's decision; the raw data of release `2026-11-18.0` stays valid, and the strip of up to 6.3 m past a box is reported |
| 2026-11-25 | Blocks counted from the anchor, 2 km kept; the header holds `system`, `extent_m`, `block_min` instead of `origin` and `m_per_degree` | Blocks that line up between files and later tiles; a 10 km area gets six columns, +1.8 to +10.1 % in size (measured on an emulation); the edge is a setting |
| 2026-11-25 | Edges over 1 km divided in degrees before projecting | Overture's edges are straight in degrees; projected, a 10 km edge bends by 1.4 to 1.5 m (computed for Tokyo) |
| 2026-11-25 | The viewer converts only a camera given in degrees, with a JavaScript copy of the projection | No reprojection on load, the owner's rule; a camera reaches no file |
