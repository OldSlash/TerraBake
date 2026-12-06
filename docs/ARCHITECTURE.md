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

Outside: a game or game engine, a renderer meant to last, building parts, routing on the road
graph (the graph itself is an option of the bake), partial loading and levels of detail. Those are candidates for a later version. Terrain is
not in the city file; since change 18 it is an optional file of its own beside it, and
since change 28 a terrain tile beside each city tile of a set (see "The terrain file" and
"Terrain").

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
  (`LayerArrays`, `CityFile`, `RowGroupInfo`), `writer` (`CityWriter`, which writes a
  file into a stream one row group at a time, and `city_bytes` and `write_city` over it),
  `footer` (the footer checked and rebuilt before pyarrow reads it), `reader`
  (`read_city`), `dump` (the canonical dump), `errors` (`CitymapError`, `CityFileError`),
  and `terrain` (the terrain file: constants, writer, reader and dump; it shares the
  footer checks and raises `CityFileError` for any damage).

### `citybake`: the bake rules

- Responsibility: projection, span placement and heights, simplification, rounding,
  validation, the tile rules (lines cut at tile borders, polygons clipped, merged and
  simplified in each tile, buildings and points to the tile that owns them), the bake of one
  chunk of tiles, and the figures of a bake.
- Inputs and outputs: arrays in memory, out as arrays for `citymap`. No file or network
  access.
- Depends on: `citymap`, NumPy, Shapely, `geographiclib`.
- Must not depend on: `citybake_cli`, DuckDB, pyarrow.
- Modules: `ieeemath` (sine, cosine, arctangent, exponent, logarithm, the hyperbolic
  functions and their inverses, and the norm, from IEEE 754's five correctly rounded
  operations only), `projection` (the transverse Mercator of an anchor or a strip),
  `geometry` (decode, densify, project, simplify, round, clean, validate, wind, as flat
  arrays), `blocks` (the block grid, Morton order), `terrain` (grid points sampled from
  elevation tiles through the inverse projection, from their whole indices; per level only
  the elevation tiles the points read are loaded), `settings` (the
  checked values of `bake.toml`, `[tiles]` and `[output]` among them), `timing` (step
  times), `figures` (figure trees that add up over the chunks of a set: counts, sums,
  per-feature values summarised once over the set, exact areas), `pipeline` (the bake of one
  chunk: every layer, the tile rules, each tile's header, credit and side file rows, and each
  raw row's outcome by key), `spans` (rules along a segment as spans: boundary placement),
  `tiles/` (`grid`, `cut`, `clip`, `tiling`: the two tile grids and the rules per layer;
  `join`: the tiles of one system joined back into one layer each, line pieces by key and
  distance, polygons merged along the tile borders, buildings and points copied, and the
  joined features put into blocks),
  `layers/` (one module per layer: `buildings`, `segments`, `water_areas` and `water_lines`,
  the last two sharing their rules in `water`; `green_areas`; `trees`; `walls`; `land_use`;
  `road_points`; `terrain_points`; `infrastructure`; `whole` holds the steps that finish lines and polygons whole), `errors`. A
  layer gives whole features: lines simplified, rounded and cleaned whole with their spans
  and heights; polygons repaired and rounded at full detail, unsimplified and unmerged;
  buildings and points finished. It gives, for every raw row, its outcome (not taken, given
  whole, or dropped with a reason), labels for the figures that count rows, and a function
  that gives its figures for any subset of its features. A layer module may read several raw
  types (`RAW_TYPES` with `COLUMNS_BY_TYPE`; the command line concatenates them with a
  `raw_type` column). No layer is switched by the settings but one: `--layers` chooses the
  layers of a bake, and the infrastructure layer is in the default layers only when
  `[infrastructure] types` names a type.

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
  - `--baked-dir DIR` of `bake`, `join` and `bake-terrain` (default `<data-dir>/baked`):
    the folder every baked file is read from and written to; the raw data stays in
    `<data-dir>/raw`, shared by every output folder. Every `data/baked/` below is that
    folder. Without the option each command writes what it wrote before, where it wrote it.
  - `python -m citybake_cli` runs the command line as `citybake` does (`__main__.py`).
  - `citybake bake <area>... | --all [--layers L,...] [--ids] [--settings bake.toml]
    [--trace-memory] [--workers N] [--baked-dir DIR]`: the area's newest fetch, checked against its manifest (every file's SHA-256, every
    column the layers read, and a fetched box that holds the area's tiles widened by the
    margin), baked by tiles, chunk after chunk, into the area's tile set: in point mode
    `data/baked/<area>/` (`tiles/<i>_<j>.city.parquet`, `tiles/<i>_<j>.sources.parquet`,
    with `--ids` `tiles/<i>_<j>.ids.tsv`, and `index.json`, `NOTICE.txt`, `report.json`); in
    grid mode the strip folders `data/baked/grid/<strip>/` with the run's report
    `data/baked/grid/<area>.report.json` (see Data and formats). With `[output] join = true`
    the bake then joins the set it baked into the area's joined file, as `citybake join`
    does, and the joined report holds the set's report; without `keep_tiles` it then removes
    the set's city files (tiles, side files, id files, notice, report) and the index's city
    part, keeping every other file and part (terrain tiles), and removes a folder that is
    left empty. In grid mode such a bake is refused before reading when the area's tiles lie
    in more than one strip, and removing its tiles keeps those another area of the strip
    lists; the strip's index and notice then name the areas left. With `--trace-memory` the
    bake traces Python's allocations (`tracemalloc`) and its report gives their peaks, per
    chunk and for the set; a join in the bake is traced too. The tracer hooks every
    allocation and slows the bake about 3.5 times (Tokyo's set, 2026-11-26: 131.5 s against
    37.8 s); no file but the report depends on it. With `--workers N` (default 1) up to N
    chunks are baked at once in separate processes (see Bake, chunks in parallel); no
    file but the report's run figures depends on N.
  - `citybake join <area>... | --all [--ids] [--settings bake.toml] [--trace-memory]`: the
    tiles of an area
    already baked, from its point set (`data/baked/<area>/`) or from its tiles in its grid
    strip (`data/baked/grid/<strip>/`, by `[tiles] mode` of the settings), joined into
    `data/baked/<area>.city.parquet` with `<area>.NOTICE.txt`, `<area>.report.json` and,
    with `--ids`, `<area>.ids.tsv` (see Data and formats). It changes no tile. Refused
    before anything is written, naming the area and the cause: no set; grid tiles in more
    than one strip; a set of another tool version; a tile or side file that is missing or
    whose SHA-256 differs from the index; a tile header naming another tile, system,
    release, tile header settings or tool version than the index; a block edge that is not
    a whole number of tile edges; with `--ids`, a tile without its id file. With
    `--trace-memory` the join's report also gives Python's allocation peak.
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
    [--fetch-settings fetch.toml] [--bake-settings bake.toml]`: the elevation tiles over
    each area's fetched region (its tiles by `[tiles]` of `bake.toml`), from the first
    provider of `terrain.toml` whose boxes hold it, into `data/raw/<area>/terrain/<date>/`
    (see Terrain).
  - `citybake bake-terrain <area>... | --all [--settings terrain.toml] [--bake-settings
    bake.toml]`: the area's terrain tiles beside its city tiles, with the set's terrain
    notice, report and index part; with `[output] join` also the joined terrain file
    (see Terrain). `citybake join` joins a set's terrain tiles too when its index has a
    terrain part (`--terrain-settings terrain.toml` for the joined file's blocks).
  - `citybake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings
    fetch.toml] [--data-dir DIR]`: the coarse map of the world for the bake panel into
    `data/basemap/<source>-<version>/` (see Base map).
  - `citybake serve`: the repository and the bake API (see The bake server).
- Modules: `areas` (area files, their outlines and the tiles of an area), `overture`
  (catalogue, bucket, the ten types), `fetch`, `raw_read` (the rows of a fetched file whose
  box overlaps a region, by row group statistics and then by row, one group at a time,
  sorted by id, with each row's last reading chunk), `figure_store` (the per-feature values
  of a bake's figures in files while the chunks are baked), `warning`
  (the size warning and the chunks it counts), `tile_bake` (the bake of an area by chunks:
  the partial folder, the outcomes, figures, credits and sizes put together over the chunks,
  the index, notice and report, the strip folders), `tile_set` (the files of a set or strip
  and how to read them back: paths, `index.json`, side files of sources, id files), `join`
  (the join of a set: finding and checking its tiles, the credits of the joined features
  from the side files, the joined header, report, notice and id file, and the removal of a
  set's city files after a join in the bake), `anchors` (the anchors beyond the cut ends of
  a city file as points and terrain grid cells, for the terrain bake), `bake`
  (the command's entry: the settings, the input checks, the size figures of a file),
  `inspect_data`, `commands` (the subcommand list), `main`, `terrain_settings`
  (`terrain.toml`), `terrain_fetch`, `pmtiles` (a reader of PMTiles version 3 for
  Mapterhorn's coverage index), `terrain_bake` (terrain tiles by chunks, shared borders,
  the set's terrain part, notice and report) and `terrain_join` (the joined terrain file
  from the tiles, and the removal of terrain tiles after a join), `basemap` (the base map's
  settings, fetch, checks and newest folder), `options`, `setting_paths`, `presets`,
  `runs` and `serve` (the bake server); the SQL of the fetch (one
  file per type)
  and of the inspection lives in `citybake_cli/sql/`.

### The viewer

A separate part in `viewer/` that imports nothing from `src/`, has no build step and no
package installation, and runs from any static web server (`python -m http.server` at
the repository root). Libraries are copied into `viewer/vendor/` with their licence and a
`source.json` (name, version, source, integrity, changes): hyparquet 1.33.1 (Parquet),
fzstd 0.1.1 (zstd) and three.js 0.187.0 (drawing, with its `MapControls`), all MIT.

- `reader.js`: the viewer's own reader, an ES module that runs unchanged in a browser
  and under Node, written from the format spec; `tools/dump.mjs` prints the canonical
  dump with it, and with `--merged` what the viewer draws from a file or a set's index
  (its layers merged as below, coordinates from the system's origin).
- `tiles.js`: tile sets, pure functions tested under Node. `?file=…/index.json` opens a
  set (a point set or one grid strip); a dropped index is refused, since its tiles are
  fetched from beside it. Each tile is fetched from the index's `file` for it, relative to
  the index's link, and must have the index's bytes, SHA-256, `tile` object (mode, strip,
  edge, i, j), `system` and `unit_m`, or the page fails naming the tile and the field. A
  set whose tiles span no more than `?window=` metres (10 000 by default) is loaded whole;
  a larger one is loaded around the camera's target (the tiles whose centres lie within
  half the window of it, at most 121 of 1 km), and loaded again when the target has moved
  more than a quarter of the window: tiles held are kept, the new ones fetched, the layers
  merged and the meshes built anew, the camera moved by the change of origin, and the old
  picture removed only then. The scene origin is a tile corner, (N·⌊(i₀ + i₁ + 1) / 2⌋,
  N·⌊(j₀ + j₁ + 1) / 2⌋) in units over the loaded tiles (over a joined file's tiles of its
  `extent_m`; a tile file's own tile; else the system's origin), taken off every vertex
  while the integers are merged, so the GPU never sees a strip's millions of metres and a
  point two tiles share takes the same position bit for bit; no mesh has a transform of
  its own. The loaded tiles' layers are merged into one layer per name in the reader's
  form, so a set takes the draw calls of one file: the pieces of one `line_key` joined in
  order of `piece_start_dm` as the join of the bake joins them (a point the cut added
  dropped, a vertex on the border kept once, spans of one vertex at a joint dropped and
  equal spans merged, heights kept, parts rebuilt at their own ends; pieces of equal
  distance in the order that continues the row), with each part's cut codes at its first
  and last vertex; and every layer put in one order of its features' content (vertices,
  parts, kind, columns), single files too, so that a set loaded whole and its joined file
  give the same buffers. Polygons stay in their pieces, which meet at shared border points.
  The credit of a set is built from the loaded tiles' attribution lines (Overture once,
  then every other credit once in an order that keeps every line's order) and kept with
  the index's link and SHA-256 and the loaded tiles in `window.viewerState`.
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
  of geometry uploaded. The list also reads each subfolder's listing: one holding an
  `index.json` with a city part is listed as a tile set, after a city file of the same name,
  with its number of tiles and their size, and leads back to the folder that holds the
  set's folder. For a set the ground plane covers the rectangle of whole tiles holding the
  loaded tiles; `?cam=` and named views go through the index's `system`, less the scene
  origin; a point set takes the views of the area its folder is named after, and `?view=`
  on a strip is refused naming `cam`. With `?terrain=1` a set is drawn on its terrain
  tiles (see `drape.js`); `?terrain=<path>` is refused for a set.
  `?tiles=1` draws the loaded tiles' borders (a joined file's tile grid over its extent),
  each shared border once, as one line mesh over the flat layers without writing depth.
  At a cut end left after joining (its neighbouring piece not loaded) nothing is drawn as
  an end: no portal unless a span of that vertex alone says a tunnel begins there, no wall
  end face. Buildings are drawn in one mesh per 2 000 m square of the system's origin that
  holds their box centre; template trees are counted on the grid from the system's origin
  whatever the scene origin and placed in the order of their cells; dashes are counted along
  the centre line from the line's first vertex, from its `piece_start_dm` when it begins at
  a cut end, every line beside it taking its dash ends at the same places.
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
  numbers. The mapped trees of the `trees` layer are read but not drawn, and so are the
  points of the `terrain_points` layer.
- `landuse.js`: land use as flat surfaces with holes open, one colour per kind
  (residential, commercial and industrial share one; rock grey, scree a lighter grey,
  glacier white), in two meshes: the base kinds
  under park, grass and forest, the surface kinds (sport, playground, plaza, parking)
  over the forest; within a mesh a higher kind code is drawn later. The viewer leaves
  out a template tree on a surface kind whether land use is drawn or not.
- `walls.js`: walls as thin bodies standing on the ground along their lines: a top at
  the wall's height, two sides to the ground, end faces on an open line, and a miter at
  every vertex (a closed line joins its last edge to its first). As wide as the kind's
  width in a table of the viewer (wall 0.4 m, retaining wall 0.8 m, city wall 2.5 m);
  stone for city walls, concrete otherwise; flat-shaded like the buildings, all in one
  draw. A cliff is no body: it is a dark rock-coloured band 2 m wide lying on the ground
  along its line, a flat layer cut to the terrain when there is one, in one draw of its own.
- `infrastructure.js`: the large structures of the infrastructure layer and nothing else.
  Areas of the types bridge, pier and quay and of the class platform are flat polygons with
  their holes open, in one colour per type, a flat layer cut to the terrain (drawn over water,
  under the ground ribbons); lines of the types power and aerialway are thin ribbons (0.6 and
  0.5 m wide) hanging 18 and 10 m above the ground; points of the classes power tower and
  pylon and of the type tower are square columns 1.6 m wide, as high as the data states, else
  30 m (power tower), 20 m (pylon) or 25 m (tower); lines and columns are flat-shaded like the
  buildings and lifted onto the terrain. Every other feature (benches, lamps, bollards,
  hydrants, signs, power poles, airport surfaces, ...) is read and counted and draws nothing:
  the viewer only shows the file. The counters are `window.viewerState.infrastructure`
  (`read`, `areas`, `lines`, `towers`, `not_drawn`); `?layers=` names `infrastructure` to
  draw it. Heights, widths and colours are starting values, judged from pictures.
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
  sun, 1 on level ground (flat cities look as without terrain), within 0.45 and 1.2,
  taken at the mesh's nodes; a flat layer's vertex takes the drawn ground's shade at its
  point (the nodes' shades interpolated over the mesh triangle holding it, `meshShadeAt`),
  which is affine in each triangle, so a polygon cut in pieces is shaded as the whole
  polygon and as the ground under it.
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
  base per vertex. Anchors lie on the ground, by the format's rule (`groundAnchors`, the
  bake's `ground_anchors`, both tested on `testdata/anchors/lines.json`): vertices at height
  0 in the file, tunnel mouths (where a tunnel edge meets one that is not), and a part's
  first and last vertex unless they lie inside a tunnel (a line cut at the map's box inside
  a tunnel ends on the hill above it); a part with no anchor keeps its two ends. A cut end
  whose height is not 0 is no anchor: the line goes on beyond it, and the anchor the file
  holds beyond it (`cut_anchors`, handed to each row by `reader.js` as `anchorStart` and
  `anchorEnd`) counts as one at its distance in centimetres beyond the cut point, its height
  taken by the bilinear rule from the four grid points the terrain file holds for its cell
  (`Ground.anchorHeight`; the drawn file's surface where it holds none); −1, 0, 0 leaves
  the part to its own anchors, and so do a file without the field and an anchor whose
  terrain is not baked (its four sources −1: `anchorPoints` gives null, its known points
  first where a cell appears twice); an anchor of source 0 (the provider has no data, as
  over the sea) is at 0 m, as the grid draws it. A row the file lists
  in `anchorless_rows` (`layer.anchorless`: its line holds no ground anchor in the baked
  tiles) and that has no anchor of the rule takes its own ends as anchors, as the whole
  line's first and last vertex are. A run of vertices
  between two anchors takes their heights, the file's surface as for the level roads,
  interpolated by length, so decks run straight over valleys, start where the roads end and
  trench floors are straight, and a tile opened alone gives its decks the bases of the
  whole line; beyond the outermost anchors the base holds that anchor's height. With a
  terrain file the page compares the cells of the city file's anchors (its cut point moved
  by the anchor's x and y) with the terrain file's `anchor_cells`, and on a different number
  or cell fails naming the file and `citybake bake-terrain`. Piers
  reach from a deck's underside to the ground mesh under them. Ground markings lie on the
  level roads with their pulls. View targets lie on the ground. The terrain's credit is
  in the terrain file and its notice, not on the page.
  A tile set with `?terrain=1` takes the terrain tile beside each loaded city tile, as the
  index's terrain part lists it (a set without one fails naming `citybake bake-terrain`):
  each checked against the index (bytes, SHA-256) and against its city tile (`system` and
  the `tile` fields mode, strip, size_m, i and j), and every border two loaded tiles share
  compared, heights and source keys, failing on a difference with both tiles named.
  `mergeTerrainTiles` puts them into one grid over the rectangle of the loaded tiles (a
  tile of the rectangle not loaded takes the nearest loaded tile's nearest points, so the
  ground continues its edges); the ground's heights, the file's surface and the shade are
  looked up in it, so nothing near a tile edge depends on the tile it belongs to, and a
  set's ground equals its joined file's. The ground is drawn as one mesh per terrain tile
  (`Ground.tileRanges`), every node placed from its index in that grid, so two neighbours'
  border nodes are the same numbers; `?terrainstep=` must also divide the tile edge.
  Change 27 already joins the loaded pieces of a cut line into one line, so bases, anchors
  and level roads see whole lines; the merge keeps the stored anchor of a cut end it leaves
  open (on the edge of the loaded tiles) and drops it where it joins two pieces, so a deck
  leaving the loaded tiles takes the anchor its tile holds and the base it has with its
  neighbour loaded, and a cut end on the ground keeps the end rule; a merged row is listed,
  as the join lists it, when one of its pieces was and it has a cut end and an end of its
  own. `tools/dump.mjs --merged` prints the anchors kept and the rows listed
  (`anchorless`), and `--bases <index.json>` compares, for every tile of
  a point set read alone with its terrain tile, the base of each road and rail vertex with
  the base the set's joined city and terrain files give it. The terrain tiles' anchor points
  are merged with their grids. The page's state names the index, the terrain tiles loaded and their source keys,
  and the terrain credit from the loaded tiles, each once, in the order of the set's.
  A window that moves loads the terrain tiles around the new target too.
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
  bake's projection at Tokyo's box corners); the inverse beside it, the bake's inverse
  series, turns the camera's target back into degrees for "New area here", held within
  1 mm of the bake's inverse at the corners of Tokyo's box. Without `?cam=` and without an
  overview view the camera aims at the centre of `extent_m`. No vertex of a file is
  converted.
- The bake panel (`?bake=1`), a page mode of its own like the folder list, drawn only when
  `GET /api/info` of the page's own server answers as `citybake serve` does; under another
  server `?bake=1` shows a message naming `citybake serve`, and with `?still=1` nothing of
  it is drawn. Under the bake server the folder list shows "Bake an area…" and a shown map
  the button "New area here" in its bottom-left corner (clear of the back button, the
  counters and the switches), which opens the panel with the camera's target as the point:
  the target in the file's metres goes back to degrees through `projection.js`'s inverse.
  Neither is drawn with `?still=1` or under another server, so screenshots do not change.
  The panel's address is `?bake=1` with `&area=<folder>/<key>` (an area chosen),
  `&anchor=<longitude>,<latitude>` (a point not yet saved) and `&run=<run>` (a run shown);
  `params.js` reads and writes them (`panelSearch`), the browser's back button and a reload
  reopen the same panel. The page's part is `panel.js` (plain DOM, no framework), the logic
  four pure modules tested under Node:
  - `point.js`: a point typed into two fields (latitude −90 to 90, longitude −180 to 180,
    each field refusing its own wrong value) or pasted: a pair latitude first as map sites
    copy it, with or without `°` and hemisphere letters, degrees with minutes and seconds,
    links of openstreetmap.org (`#map=` or `mlat` and `mlon`) and Google Maps (`@`, `q=`,
    `ll=`), `geo:`. A bare pair whose first number cannot be a latitude is refused, never
    swapped; letters on both numbers decide which is which in any order. The point is shown
    back with hemisphere letters (`35.68500° N, 139.75300° E`) and a link that opens it on
    openstreetmap.org in a new tab; the page sends nothing to another site. The area file
    takes it as `anchor = [longitude, latitude]`.
  - `area.js`: the area of the panel and its file: a rectangle around the point (10 000 ×
    10 000 m by default), a box, or a polygon pasted as GeoJSON or clicked point by point,
    the point its anchor; an area of a read-only folder (`areas/`) is shown read only and
    copied as a new area under a writable folder (`data/areas-extra/`), its file as it was
    with the new name while nothing else changed. Also the viewer links of a run's outputs
    (a set's index, a joined file, a strip's index; `&terrain=1` where the run or an earlier
    bake wrote its terrain), the step a stopped or failed run ended in, and its commands.
  - `form.js`: the settings form as a model of three layers per path: the shipped value
    (given in the file, or left out), the preset's change, the form's own change; the value
    shown is the last one present. From it come the marks (the preset's, the form's own),
    the resets (a value, a table, the whole form, back to the shipped value with the
    preset's change), the run's request (the preset's name and the own changes and `unset`
    paths against it; an untouched form asks for no change), and the preset to save (the
    preset's changes with the own ones on top). A table of numbers by name changes row by
    row (`bake.buildings.class_height_m.tower`), so rows nobody changed stay as the layer
    below has them; "every class" is the class list left out. Every field comes from the
    server's description, so no setting is named in the viewer's code; the providers are
    edited as the TOML text of `terrain.toml` (a reader and writer of that subset). A
    refusal of the server goes on the field of each path it names, a row's on its table, and
    each rule is shown beside the fields it ties. The Node tests run on
    `testdata/viewer/settings.json`, the server's answer for the shipped files, which a
    Python test keeps equal to it (`tests/viewer_fixture.py` writes it again).
  - `basemap.js`: the base map (see Base map) on a 2D canvas in Web Mercator: every
    feature projected once when loaded, each polygon or line part with its box; the files of
    1:50 million while the view is 2 000 km across or wider, those of 1:10 million below it,
    loaded the first time they are needed (`FINE_BELOW_M`); culling by boxes; the point
    under a click; places labelled by rank and then population, more of them the narrower
    the view, a label left out where it would cover one kept already. Drawn over it: the
    area's outline, its tiles' squares and its fetch region as the server's check gives
    them in degrees (asked 300 ms after the last change of the area or the settings, so the
    page never computes tiles), the boxes of the other areas, and the point. three.js is
    not used for it.
  The panel holds the area (choose, point, outline, save or copy), the run (the steps, all
  five by default and in the server's order, the output folder, the check: tiles, chunks,
  the size warning, whether the newest fetch and terrain fetch cover the area with `force`
  offered beside the step, and the outputs a run would replace, which must be confirmed
  before the start; then the run's steps with their state, seconds and exit code, its log
  from the offset of the last answer once a second, a stop after a confirmation, the step a
  stopped run ended in, its commands ready to copy and a viewer link per output), the
  settings form with the presets (apply one, save the form as one, remove one) and the
  options of the five commands, and the earlier runs newest first. Without a base map it
  says so and offers a run of `fetch-basemap`. The state of the panel is kept in
  `window.viewerState.panel` (area, check, run, request, base map view and its times) and
  the page is marked `panel` once drawn.
- `folders.js`: the folder list, pure functions tested under Node. A folder is read from
  the listing its server answers with (an HTML page with one link per entry, as Python's
  `http.server` writes it): the `href` of every `<a>`, decoded, counts when it names
  something directly inside the folder (no other `/`, no `?`, `#` or `:`, not starting
  with a dot); a trailing `/` makes a folder, `.city.parquet` a map, and
  `<name>.terrain.parquet` marks the map `<name>` as having terrain (a tile set whose
  index has a terrain part is marked the same way); everything else is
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
  kinds of land use, the cliff bands, water polygons and water lines, the flat structures of
  the infrastructure layer, and the ground ribbons, all
  without writing depth (the table is `order.js`); then the ghost tunnels when shown; then
  buildings, walls, power lines and towers, decks, ramps, trenches, portals and piers with the depth buffer. A ray that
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
the page read (from `window.viewerState`) and, with terrain, of the terrain file (on a set,
the terrain tiles loaded and their source keys): that,
not text on the picture, ties a picture to its file. Pictures go to
`data/screens/<run>/` with a `shots.json`; the tool exits with 1 when any view fails.
`--set` opens each view on the area's tile set (`set` in `viewer/views.json`) instead of
its joined file, under the same picture names, and records the index, its SHA-256 and the
tiles loaded; with `--compare` it leaves the counters box out (its rectangle read from the
page), since a set's polygon pieces take other numbers of triangles than its joined
file's polygons, and the draw calls are compared from `shots.json`. `--tiles` adds
`&tiles=1`. The views include one corner view per landmark that crosses a tile border
(`tools/find_views.py`: the landmark's crossings with the 1 km grid lines within 1.5 km of
a reference point, the one with most others within 250 m, aimed at the nearest tile corner
four of the area's tiles share, from 600 m at a tilt of 55°): Tokyo `seam-expressway`,
Boston `seam-river` and `seam-harbour`, Bangkok and Osaka `seam-river`, Kamikōchi
`seam-switchback`.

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

- Areas: `areas/<name>.toml` with a `name` and the area's outline in one of three forms.
  `anchor` (longitude, latitude) with `size_m` (width, height in metres): the rectangle of
  that size centred on the anchor, in the anchor's transverse Mercator. `polygon`
  (longitude, latitude pairs, edges straight in degrees, a closing point optional), with
  an optional `anchor`: point mode counts the tiles from the anchor and refuses a polygon
  without one, naming the area and `anchor`; grid mode does not need it. A `box` alone
  (west, south, east, north in WGS84 degrees): the anchor is the box's centre and the size
  the box's width along the anchor's parallel and its height along its meridian, rounded
  to whole metres. A file may hold a box beside the other forms; an anchor must then lie in
  it. The area's box (`Area.box`, used by the terrain commands and the named views) is the
  file's box, or else the box of the outline in degrees; a polygon area's size is the
  smallest rectangle centred on its anchor, in whole metres, that holds the polygon. The
  outline of a rectangle is its edges at points at most 100 m apart taken through the
  inverse projection, so that projected again it gives the rectangle to the unit. Refused
  before any network access, naming the area: a box that is empty, inverted or out of
  range; a size not above 0; an anchor out of range or outside the file's box; `size_m`
  beside a polygon; a polygon with fewer than three distinct points, a point out of range,
  180° of longitude or more across, or edges that cross (Shapely's `is_valid` in degrees).
  No area is refused for its size: the size warning (Errors and reports) says what it
  costs. Five areas of 10 × 10 km around their box's centre: Bangkok, Tokyo, Osaka,
  Kamikōchi, Boston (computed: their boxes measure 9 993 to 10 009 m through their
  centres, so the areas reach up to 6.3 m past them).
- Raw data: `data/raw/<area>/<release>/<type>.parquet`, one file per type, as fetched:
  every column of the release file, plus `geometry_wkb` (the geometry as plain WKB) and a
  JSON text copy `<column>_json` of each nested column the bake reads (`sources` for every
  type; `road_flags`, `rail_flags`, `level_rules`, `subclass_rules`, `width_rules`,
  `connectors` and `access_restrictions` for segments; `source_tags` for land use). A feature is fetched when its bounding box overlaps the box of the fetch region (Fetch),
  so features crossing its edge are whole. Rows are ordered by the place key of their box
  centre, then by id, in row groups of at most 16 384 rows whose statistics give the
  minimum and maximum of `bbox.xmin`, `bbox.xmax`, `bbox.ymin` and `bbox.ymax`, so that a
  reader of part of the area skips the other row groups. Files fetched before the order by
  place hold the same columns ordered by id; a reader does not depend on the order.
- Next to them: `manifest.json`: area and name; `box`, the box fetched; `outline`, the
  area file's anchor (null for a polygon without one), size (null for a polygon), polygon
  and box; `region`, the tile mode, tile edge, unit and margin the region was made from,
  per grid the strip (grid mode), the range of tiles, their rectangle widened by the margin
  in metres and its box; release, catalogue, source, time of fetch, tool, DuckDB and
  pyarrow versions, the retry settings; for the run its areas, seconds, bytes read,
  retries and the peak of Arrow's allocator during the remote reads; per type the rows,
  SHA-256, file size, and the run's time, bytes read, Arrow peak and Arrow size of the rows
  read (what they would take read whole). Manifests written before the region have no
  `outline` or `region`, and their `box` is the area file's.
  Beside it: `plans/<type>.txt` (the row groups fetched from each file, the total and the bytes read), and `inspection.json` once inspected. `data/` is ignored by
  git.
- Tile sets. A point set of an area is the folder `data/baked/<area>/`:
  `tiles/<i>_<j>.city.parquet` per tile of the area (a city file with a `tile` object,
  `extent_m` its own square, one block), `tiles/<i>_<j>.sources.parquet` beside it, with
  `--ids` `tiles/<i>_<j>.ids.tsv` (`layer`, `index`, `id` per feature in file order, a cut
  line's id on each of its pieces, a merged polygon's smallest id), and `index.json`,
  `NOTICE.txt` and `report.json`. A tile of the area that holds no feature is written too,
  with no layer. Terrain tiles of the same area (`<i>_<j>.terrain.parquet`,
  `terrain.NOTICE.txt`, `terrain.report.json`) may lie in the same folder; the city bake
  never removes them.
- Grid strips. Grid tiles of every area lie in `data/baked/grid/<strip>/`
  (`<strip>` the strip's number, from −180 to 179): `<i>_<j>.city.parquet` with the same
  side files, one `index.json` and one `NOTICE.txt` per strip. A strip holds one release,
  one set of tile header settings, one layer list, one tile edge and one tool version; a
  tile baked again for another area has the same bytes. The report of a run is
  `data/baked/grid/<area>.report.json`, since a run may write into several strips.
- `index.json` of a set or strip: the fields common to every part (`mode`; `system`;
  `anchor` in point mode or `strip` in grid mode; `size_m`, the tile edge; `unit_m`) and one
  part per kind of tile. The `city` part holds the `release`, the tile header `settings`,
  the `layers`, the `tool` with its version, the largest building overhang `overhang_m` (and,
  only when the bake has the infrastructure layer, the largest infrastructure overhang
  `infrastructure_overhang_m`), and
  per tile (sorted by j, then i) its `i`, `j`, `file`, `bytes`, `sha256`, `features` per
  layer, `overhang_m` (and `infrastructure_overhang_m` under the same condition), its credit line `credit`, its `datasets` in the attribution table's
  order and its side file (`sources`: `file`, `bytes`, `sha256`). A point set's city part
  also holds the `area` (key and name), `margin_m`, `chunk`, `output` and the fetched `box`;
  a strip's holds `areas`, per area its name, fetched box, margin, chunk, output choice and
  tiles. The index is written with sorted keys, an indent of one and a final newline, and
  holds no time; each bake rewrites only the common fields and its own part.
- Side file of sources (`<i>_<j>.sources.parquet`): one row per feature of the tile, in file
  order (layers by code, then by index): `layer` (uint8, the layer code), `index` (uint32,
  the feature's index in its layer), `first_dataset` (string, the dataset of its first
  source; for a polygon merged in the tile, that of its input of smallest Overture id) and
  `datasets` (list of strings, every dataset its credited rows name, sorted). The datasets
  it names are exactly those the tile's credit line names; credits and the notice's counts
  can be recomputed from the side files alone. Written by pyarrow with zstd; a few
  kilobytes per tile (an estimate).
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
  (kind 1 wall, 2 retaining wall, 3 city wall, 4 cliff; lines, a wall mapped as an area as
  its rings' outlines; `height_dm` and `height_source` with the building layer's types; a
  cliff has height 0 and source 0, its height being the terrain's),
  8 `land_use` (polygons with holes, no column of its own; kinds 0 other, 1 residential,
  2 commercial, 3 industrial, 4 education, 5 medical, 6 religious, 7 cemetery, 8 sport,
  9 playground, 10 plaza, 11 parking, 12 construction, 13 garden, 14 transport,
  15 military, 16 entertainment, 17 agriculture, 18 shrub, 19 sand, 20 wetland, 21 rock,
  22 scree, 23 glacier),
  9 `road_points` (one vertex each; kinds 1 crossing, 2 stop, 3 give way; column
  `marking`: 0 unknown, 1 none, 2 marked without a stated kind, 3 zebra, 4 ladder,
  5 lines, 6 dashes, 7 dots, 8 surface, 9 other), 10 `terrain_points` (one vertex each;
  kinds 0 other, 1 peak, 2 saddle, 3 volcano, 4 hill, 5 cliff, 6 cave entrance, 7 rock;
  column `zs`, a list of integers holding the elevation the data states in decimetres
  above sea level, or empty when it states none; both readers refuse a terrain point whose
  `zs` holds more than one value, naming the row group). In a file with a whole-map block
  every terrain point lies in it, whatever block holds its vertex, so that a reader finds
  all of them in one row group; a tile file holds them in its one block.
  11 `infrastructure` (points, lines and areas of Overture's infrastructure that no other
  layer takes, chosen per bake by type; the part roles say the geometry: 0 outer and 1 hole
  as in every layer, and in this layer only 2 line and 3 point; a row is one point (one part
  of one vertex), or lines (every part with two or more vertices), or rings; both readers
  refuse a row that mixes them, and a role 2 or 3 in any other layer, naming the row group;
  `height_dm`, the building layer's column, holds the height the data states, 0 when it
  states none; the dump writes `part line <n>` and `part point <n>`). Its `kind` is a class
  code from one table of 145 codes in which each code belongs to one type, a type's first
  code being its "other" (`citymap.schema.INFRASTRUCTURE_CLASSES`: 1 to 6 aerialway, 7 to 18
  airport, 19 to 44 barrier, 45 to 54 bridge, 55 to 58 communication, 59 and 60 emergency,
  61 to 64 manhole, 65 to 74 pedestrian, 75 and 76 pier, 77 to 92 power, 93 and 94 quay,
  95 to 97 recreation, 98 to 105 tower, 106 to 120 transit, 121 to 127 transportation,
  128 to 135 utility, 136 to 139 waste management, 140 to 145 water; for instance 3 cable car,
  48 bridge, 49 bridge support, 86 power line, 88 power tower, 116 platform); a reader
  returns a code the table does not hold as it is. Present only in a file baked with
  `[infrastructure] types` chosen. The
  header holds no grid of template trees; that grid is the viewer's. Height source
  codes, for buildings and walls: 0 unknown, 1 measured, 2 floors, 3 class default,
  4 fallback. A layer column is an
  integer, a boolean, or a list of integers (the segments' `spans` and `zs`, the terrain
  points' `zs`); the dump prints a list as its values in order, an empty one as the
  column's name alone. `zs` means a height above the ground per vertex in the segment
  layer and an elevation above sea level, one value or none, in the terrain point layer. Segments carry, besides class, subclass and
  spans (kinds 1 bridge, 2 tunnel, 3 order, 4 width, 5 indoor, 6 covered), the height of
  every vertex in decimetres (`zs`, empty when every height is 0) and a one-way flag
  (`oneway`). With the road graph they also carry `node_vertex` and `node` (lists of
  integers, both or neither): the vertex of each node of the row, counted over its vertices
  as spans are and strictly increasing, and the node's number in the file, from 0 in the
  order the nodes first appear (rows in file order, nodes in stored order), so that one
  graph gives one set of numbers. Both readers refuse one column without the other, two lists
  of different lengths in a row, a node vertex outside the row or out of order, a negative
  number, and numbers that do not first appear as 0, 1, 2 and so on. The dump prints them as
  any list column. An edge is the stretch of a part between two consecutive nodes; a stretch
  from a node to a cut end goes on in the piece of the same key in the neighbouring tile.
  Across tiles, a node on a tile grid line is known by its x and y, which the bake keeps
  unique; not by its height, since the rows meeting at a node may hold it at different
  heights (a footway on the ground beside a deck's ramp, a portal). The viewer reads the
  columns, draws nothing from them and leaves them out when it merges tiles.
- Tile files (`openspec/specs/city-file-format/spec.md`): a city file holding one tile of
  the grid, with a `tile` object in its header: `mode` (`point`, the tiles of an area's
  anchor system, or `grid`, the tiles of a 1° longitude strip), `strip` (grid mode only:
  strip k, whose system has its origin at longitude k + 0.5° on the equator), `size_m`
  (the tile edge in metres, a whole number of units), `i`, `j` and `corner` (the tile's
  south-west corner in units, i and j times the edge, so that a reader places a tile
  without arithmetic). Coordinates are counted from the system's origin as in every city
  file: the south-west corner of tile (−2, 3) of 1 000 m is stored as (−20 000, 30 000) at
  0.1 m. A tile file holds one block, index 0, that is the tile (`block_m` the edge,
  `block_min` [i, j], `blocks_x` 1, `extent_m` the tile's square in metres) and no
  whole-map block; a building reaching past the tile is in block 0. The header holds
  nothing that depends on the area the tile was baked for: no `area`, and as `box` the box
  of the tile's four corners in degrees. Both readers refuse a mode other than `point` and `grid`, a grid tile without an integer
  strip, an edge that is not a whole number of units (`size_m` × (1 / `unit_m`), as the
  bake scales metres), a corner that is not i and j times the edge, and an `extent_m` other
  than the tile's square [i · n, j · n, (i + 1) · n, (j + 1) · n] for the edge n in metres,
  whatever features reach past it; the writer refuses the same headers. An edge of a water, green or land use polygon whose two ends lie on the
  same border line of its tile is the tile's border, not a shore or an outline; no column
  marks it.
- Ground anchors and `cut_anchors` (`openspec/specs/city-file-format/spec.md`): the ground
  anchors of a part of a road or rail line are its vertices at height 0, its tunnel mouths
  (a vertex between an edge in a tunnel span and one outside it), and its first and last
  vertex where the edge at it lies outside a tunnel span; a part with none of these has its
  first and last vertex as anchors. The anchors of a cut line are those of the line the
  tiles of the output folder hold: its pieces of one key joined at their cut points, a
  point the cut added between two pieces not a vertex of it, and a cut end off the ground at
  the edge of those tiles no end anchor. A file whose segment layer holds a cut end (code 1
  or 2) at a vertex whose height is not 0 holds the header field `cut_anchors`, a list of
  integers, three per such cut end, in the file order of the rows and within a row the start
  before the end: the distance in centimetres (halves away from zero) from the cut point to
  the nearest ground anchor of that line at or beyond the cut, along its stored vertices, and
  that anchor's x and y less the cut point's in units; −1, 0, 0 where the line holds no
  anchor at or beyond it (it leaves the baked tiles off the ground, or runs into a tunnel to
  its own end). A file holding rows of a line with no ground anchor but its first and last
  vertex (a line in a tunnel all the way), rows with a cut end and an end of their own,
  lists them in `anchorless_rows`, their numbers in ascending order; a reader takes the own
  ends of a listed row as anchors, and the cut ends of such a line hold its ends in their
  directions. A reader finds the cut end each triple belongs to from the cut codes and the
  heights alone. A file without such a cut end or row holds neither field and keeps its
  bytes. Both readers and the writer refuse a `cut_anchors` that is not a list of integers,
  does not hold three integers per cut end, holds a distance below −1 or −1 with a point
  other than 0, 0, holds a different number of cut ends than the segment layer has off the
  ground, or is given in a file without one, and an `anchorless_rows` that is not a list of
  integers in ascending order without repeats or names a row the segment layer does not
  hold, one without a cut end or one cut at both ends; a file without the fields reads as one
  baked before they existed, its cut ends without an anchor beyond. A read of other layers
  checks the fields' shape only. The dump prints them as any header list (`header
  cut_anchors.0 41997`, `header anchorless_rows.0 4`). A joined file holds both for the cut
  ends left at the set's border, each with the integers of the tile piece whose cut end it
  is, and the rows built from listed pieces that keep a cut end and an end of their own.
- Joined files (`openspec/specs/city-file-format/spec.md`): a city file joined from the
  tiles of one set has no `tile` object and holds `tile_grid` in its header: `mode`
  (`point` or `grid`), `strip` (grid mode only) and `size_m` (the tile edge in metres, a
  whole number of units). Its `extent_m` is the smallest rectangle of whole tiles holding
  the set, every value a whole multiple of the edge (a 1 000 m set of a 10 × 10 km area
  around its anchor: [−5000, −5000, 5000, 5000]); its `block_m` is a whole number of tile
  edges, and its blocks are counted from the system's origin as in every city file, so
  they line up with the tiles (with blocks of 2 000 m: `block_min` [−3, −3], `blocks_x`
  6), with a whole-map block for features larger than a block. Both readers and the writer
  refuse a header with both `tile` and `tile_grid`, a mode other than `point` and `grid`, a
  grid one without an integer strip, an edge that is not a whole number of units, an
  `extent_m` off the tile borders and a `block_m` that is not a whole number of tile edges
  (a value v lies on a border, or a block edge is whole, when k · n equals it for k the
  nearest whole number to v / n, the product computed as the bake computes it). A joined
  file holds the four line piece columns in every line layer it has: a line joined at
  every cut, or never cut, has a null key and distance and both cut codes 0; a line still
  cut at the set's border keeps its key, the distance of its first vertex and its cut
  codes, so a river that leaves the set and comes back is two rows of one key. An edge of
  a water, green or land use polygon whose two ends lie on the same tile grid line (x or y
  a whole multiple of the edge in units) is the set's border, not a shore or an outline;
  no column marks it. The join merges the inner border edges away, so such an edge is the
  set's border or a real edge lying exactly on a grid line, which is accepted as for
  tiles. The canonical dump prints `tile_grid` like every other header field.

  A joined file is written by the join (`citybake join`, or the bake with `[output] join`)
  as `data/baked/<area>.city.parquet`, beside `<area>.NOTICE.txt`, `<area>.report.json`
  and, with `--ids`, `<area>.ids.tsv`, each through a temporary file and a rename. Its
  header holds, besides `tile_grid`: `area` (key and name, as the viewer's named views find
  them), `box` (the smallest box in degrees holding the extent's four corners, from the
  inverse of the system), `block_m` and the other settings of the tiles' headers, the
  release and licence of the tiles, the tool that joined them, and an attribution line
  built from the joined features. What the join does per layer:

  - buildings, trees, road points, terrain points and infrastructure are copied from their
    tiles; an infrastructure feature wider than a block goes into the whole-map block as a
    building does;
  - lines: a row without a key is copied; the pieces of one key are taken in order of
    distance; a piece ending on a cut and the next starting with the same code at the same
    point and height are joined (a point added by the cut, code 1, dropped; a vertex on the
    border, code 2, kept once); a piece ending at its part's own end and the next starting
    at its own start, one part on (its distance at least that of the piece before plus its
    drawn length, less 1 dm), go into one row as separate parts, so a part lying wholly
    outside the set between two parts inside it is not seen; of pieces of equal distance,
    the one that goes on from the row comes first; anything else begins a new row. The spans of a row
    are merged again, which takes in the spans of one vertex at its joints; one at an end
    of the row stays. A key that gives one row from the line's start (distance 0, code 0)
    to an own end (code 0) is the line joined at every cut: null key and distance, both
    codes 0; any other row keeps its key, the distance of its first piece and the codes at
    its ends;
  - the road graph, when the segments carry it: as each tile is read, its node numbers
    become ids of the set (a node on a tile grid line by its x and y, any other by its tile
    and number there); a joined row carries the nodes of its pieces at the vertices
    holding them, a node at a joint once (a point a cut added never holds one); the joined
    file numbers its nodes anew as it writes the blocks in order, from 0 by first appearance;
  - polygons: pieces of one layer and kind in two tiles that share a stretch of positive
    length of the border between them are grouped, through any number of tiles, and each
    group merged by one union on the unit grid; the merged polygons are cleaned with every
    vertex on a tile grid line protected, validated and wound, not simplified again; a
    group whose union fails or gives an invalid ring is kept as its pieces and counted; a
    piece with no shared stretch is copied.

  Then every layer's features go into blocks of `block_m` counted from the origin (every
  terrain point into the whole-map block, `citymap.schema.WHOLE_MAP_LAYERS`) and into
  the format's order; ties of the Morton order, which the format breaks by Overture id, are
  broken by the first piece of each feature in the order of the tiles (by j, then i) and of
  the rows in a tile. A building, tree, road point or terrain point lies in the tile of its
  box centre or vertex, so features of equal centres come from one tile, whose order breaks ties by
  Overture id.

  Credits come from the tiles' side files of sources: a joined feature credits every
  dataset its pieces credit and is counted under the first source of its piece of smallest
  Overture id. The side files hold no ids, so that piece is known only from the tiles' id
  files (a set baked with `--ids`); without them the first piece in the order of the tiles
  and of the rows stands for it. The report's `first_source_rule` and the notice say which
  rule was used. Only the notice's counts can differ between the two rules: the attribution
  line names every dataset of every piece either way, and nothing else in the city file
  depends on the id files. The joined id file lists per layer, in file order, a joined
  line's id and a merged polygon's smallest id; `--ids` needs the id file of every tile.

  The join goes through disk in three passes over the tiles in the set's order, one tile
  at a time (`citybake_cli.join`). Pass 1 checks every tile as before and decodes only its
  line and polygon layers (the lines' piece columns alone, `read_city`'s `layers` and
  `columns`): per line layer every key with the last tile holding a piece of it, and per
  polygon layer the groups of pieces sharing border stretches with each group's root (its
  smallest row) and last tile (about 16 bytes per keyed piece, plus the border stretches).
  Pass 2 reads the tiles again, whole: a building, tree, road point or terrain point, an uncut line and a
  polygon alone in its group is final at once; the pieces of a key or a group wait in
  memory, with their rows, sources and ids, until the group's last tile is read, and are
  then joined by the rules above (`citybake.tiles.join`: `join_line_keys`,
  `merge_polygon_group`, `polygon_roots`, the same code as the join in memory). Each final
  feature gets its block and the keys of the format's order (`block_keys`), its first input
  row and its position inside a merged group, and goes with its credit and id into a spill
  file per layer in `data/baked/.<area>.join-partial/` (pickled records per block, their
  offsets held), removed on success and on failure. Pass 3 writes the file with
  `CityWriter` per layer and per block in the file's order: the block's records read back,
  sorted by the Morton code inside the block, the first input row and the position, which
  is the stable order of the join in memory, and written as one row group; the id file
  line by line beside it, and the header last. Held at once: one tile, the pieces still
  waiting and one block.

  Pass 2 also keeps, from every tile's `cut_anchors`, the three integers of each cut end off
  the ground by the line's key, its cut point and its side, which a joined row keeps at its
  ends. Pass 3 gives the joined file `cut_anchors` for the cut ends left at the set's border,
  in the file's order, each with the integers of the tile piece whose cut end it is; a cut
  the join closes has none, and a set without such a cut end (or whose tiles were baked
  before the field existed) gets no field. It keeps too the own ends of the tiles' listed
  rows (`anchorless_rows`) by the same identity, and lists a joined row that has a cut end
  and an end of its own when that end is one of them.

  The notice (`<area>.NOTICE.txt`): the ODbL notice with its link, the credit line, each
  source with its licence, its counts as first source and as named source per layer (the
  first-source counts add up to the features per layer) and the rule above, the release,
  the area and the fetched box, the tiles it was joined from (count, edge, system, the
  index's path and SHA-256, the extent), the tool with where its source is, the settings
  with `[tiles]`, and where the credits' wording comes from.

  The report (`<area>.report.json`): area, release, tool, settings, `joined_from` (mode,
  strip, the index's path and SHA-256, tiles, edge, unit, margin, chunk, fetched box), the
  extent and block grid, `first_source_rule`, per layer the features in the tiles and
  written, for line layers the cut pieces in the tiles, the joints at cuts and of parts,
  the pieces joined away (the features in the tiles minus these equal the rows written),
  the lines joined at every cut and those cut at the set's border, for polygon layers the
  pieces on shared borders, the groups merged, the polygons they gave, the groups kept
  unmerged and the pieces copied; `sizes` as `citybake stats` prints them for the joined
  file; `sources`; the time of each step (read, join, blocks, encode), the total time and
  under `memory` the peak of Arrow's allocator during the join, the process's peak
  resident and private memory as the operating system counts them
  (`process_peak_resident`, `process_peak_private`; a join inside a bake counts the bake)
  and, with `--trace-memory` only, Python's tracemalloc peak (`tracemalloc_peak`), and the
  most line and polygon pieces kept waiting at once (`most_pieces_waiting`); and, after a
  bake with `[output] join`, the set's report as `tile_set_report`.
- Line pieces: the segment, water line and wall layers may add four columns, all four or
  none: `line_key` (unsigned 64-bit), `piece_start_dm` (unsigned 32-bit), `cut_start` and
  `cut_end` (unsigned 8-bit). A tile file holds them in every line layer it has; a file
  baked for an area holds none, and a line layer without them holds lines that were not
  cut, so the areas baked before stay valid and the golden area files keep their bytes.
  A cut line is one row per piece, one part each, with its key, the distance of the
  piece's first vertex from the line's start in decimetres, and per end a code: 0 the
  line's own end, 1 a cut at an added point, 2 a cut at a vertex of the line. A line that
  was not cut has a null key and distance and both codes 0. A span of one vertex lies at a
  cut end of code 2 and says that a span of its kind and value begins or ends exactly
  there: inside the piece when the piece also holds a longer such span reaching that
  vertex, otherwise in the neighbouring tile. Readers refuse a row where exactly one of
  key and distance is null, naming the row group, and a layer with only some of the four
  columns, and read the key without floating point: `citymap.read_city` gives it as
  `np.uint64` in `LayerArrays.columns`, with the null masks of key and distance in
  `LayerArrays.nulls` (the value under a null is 0), the writer takes them the same way,
  and `viewer/reader.js` gives the key as a BigInt and a null as `null`. The dump prints
  the four as `attr` lines like any layer column, a null as `null`, and the key in decimal
  at any size, where the `f64:` notation would not be exact.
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
- A terrain tile file (`<i>_<j>.terrain.parquet` beside the city tile of the same tile)
  is a terrain file of one tile: its header holds `system` as the set's city tiles hold
  it, a `tile` object (`mode`, `strip` in grid mode only, `size_m`, `i`, `j`; no corner, as
  a terrain file has no coordinate unit) and `extent_m` the tile's square; `cell_m` must
  divide the tile edge n, `first_point` is (i · n / `cell_m`, j · n / `cell_m`) and the grid
  holds n / `cell_m` + 1 points a side, both borders included, so a border's points are held
  by both tiles that share it. It holds one block, number 0, with every point: `block_m` the
  tile edge, `blocks_x` 1, `block_min` the tile's (i, j). Its `box` is the box of the
  tile's four corners and it has no `area`, so a grid tile has the same bytes from any area;
  its `sources` and `attribution` are those of its own points and of its anchor points (a
  source only these use listed with `points` 0). Where its city tile's `cut_anchors` holds
  an anchor (a distance of 0 or more), it holds per such anchor, in that order,
  `anchor_cells` (two integers: the I and J of the grid point (I, J), the anchor's x and y
  in metres over `cell_m` rounded down), `anchor_heights` and `anchor_sources` (four each,
  in height units and as `sources` rows hold them, for the points (I, J), (I + 1, J), (I,
  J + 1) and (I + 1, J + 1)), equal to those grid points of the terrain tile that holds
  them; else none of the three. An anchor where no terrain is baked holds the source −1 and
  the height 0 for its four points (`citymap.terrain.NOT_BAKED`; −1 for some points only is
  refused) and reads as no anchor beyond; source 0 stays a point the provider has no data
  for, at 0 m.
  The cells let a reader of the tile pair tell which anchors
  the terrain tile answers. Both readers refuse some but not all of
  the three, lists of different lengths or of a length that is not a multiple of four, cells
  not two per anchor, a source above the number of the header's sources and a point of
  source 0 whose height is not 0. A joined terrain file holds them for the anchors of its
  joined city file. Both readers refuse a tile
  whose mode, strip, spacing, first point, points, extent or block fields do not fit its
  tile. A reader matches a terrain tile to a city tile by `system` and the five `tile`
  fields. A joined terrain file is an area's terrain file over the joined city file's
  `extent_m`, with the set's `tile_grid` and no `tile`.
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
- `citymap.CityWriter(stream, layers, zstd_level)`: the same file written into a binary
  stream one row group at a time: `write(layer)` takes features of one layer in file order
  (layers in code order, each block of a layer once), each row group's byte range and
  CRC-32 taken from the bytes as they pass to the stream; `close(header)` puts the header
  into the footer and returns it as written. `layers` are `LayerSpec`s, each layer's code
  and the names of its columns, which fix the schema. `city_bytes` is this writer over a
  buffer, so both give the same bytes. `citymap.verify_file(path, row_groups)` checks the
  recorded ranges and CRC-32 against a written file one row group at a time.
- `citymap.read_city(path or bytes, layers=None, columns=None) -> CityFile`: the header,
  each layer as flat arrays (per feature its block, kind and offset into its parts; per
  part its role and offset into its vertices; absolute x and y in units), and the row
  groups. With `layers` only those layers are decoded and with `columns` only those of a
  layer's own columns (the geometry always); the header and every row group's range and
  CRC-32 are checked as for a whole read.
- `citymap.dump(city) -> str`: the canonical dump. `citybake dump <file>` prints it.
- `citymap.terrain_bytes(header, heights, sources)` and `citymap.write_terrain(path, ...)`:
  write a terrain file from the whole grid (two arrays of `points_y` rows of `points_x`
  points, south row first); the writer splits it into blocks, counts the points per
  source and adds `format`, `format_version`, `points_x`, `points_y`, `blocks_x`,
  `row_groups` and `settings.zstd_level`. `citymap.TerrainWriter(stream, header, points_x,
  points_y)` writes the same file block by block (`blocks` lists them in number order,
  `write_block` takes the next block's heights and sources with the checks of the whole
  grid, `close` adds the header with the counted sources); `terrain_bytes` is this writer
  over a buffer.
- `citymap.read_terrain(path or bytes) -> TerrainFile` (header, `heights`, `sources`, row
  groups), `citymap.terrain_dump(terrain) -> str`, and `citymap.is_terrain(bytes)`, which
  tells the two kinds of file apart by their header key; `citybake dump` and
  `citybake stats` take either kind.
- `citybake.tiles`: the tile grids and the rules per layer at a tile's edge; no file or
  network access. `TileGrid.point(anchor, size_m, unit_m)` and `TileGrid.grid(strip, size_m,
  unit_m)` give a grid (`edge` in units, `tile_of(x, y)`, `corner(i, j)`, `square(i, j)`,
  `extent_m(i, j)`, `box(i, j)`, `units(lon, lat)`, `system()`, `tile_entry(i, j)`);
  `edge_units(size_m, unit_m)` refuses an edge that is not a whole number of units;
  `strip_of(lon)` and `strip_system(k)`; `tiles_of_outline(grid, outline)` (outline in
  degrees), `tiles_of_units(grid, outline)` (outline in units) and `grid_tiles(outline,
  size_m, unit_m)` (per strip, its grid and tiles).
  `cut_area(grid, layers, tiles) -> list[TileResult]` takes each layer as an
  `AreaLayer(layer, ids, tolerance_m)` (a `citymap.LayerArrays` in whole units of the grid's
  system, the Overture id of every feature, and the tolerance of a polygon layer) and gives,
  per tile asked for, its layers in the writer's form, the id standing for each row, the input
  features each row holds (for credits), the largest building overhang in units, and per
  polygon layer the polygons kept unsimplified, dropped or kept unmerged.
  `tile_header(grid, i, j, release=, license=, attribution=, tool=, settings=)` gives the
  header fields a tile file needs. The steps are public too: `citybake.tiles.cut`
  (`cut_points`, `cut_point`, `heights_at`, `line_key`, `merge_spans`, `cut_lines`) and
  `citybake.tiles.clip` (`clip_ring`, `clip_tile`, `merge_pieces`, `border_runs`,
  `simplify_rings`).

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

**Tiles** (`citybake.tiles`). A tile grid is one transverse Mercator system and a tile edge of
n metres that must be a whole number N of coordinate units (n × 1/unit, scaled as
`round_half_away` scales metres; 1 000 m at 0.1 m is 10 000 units, 1 000.05 m is refused). Tile
(i, j) covers x from i·N inclusive to (i+1)·N exclusive and y likewise, in units from the
system's origin; i and j may be negative. In point mode the system is the area's anchor system,
and the anchor is the corner shared by four tiles. In grid mode strip k covers longitudes
[k, k + 1) for k = −180 … 179, longitude 180 counting as −180, and its system is the anchor
system at (k + 0.5°, 0°): central meridian k + 0.5°, origin on the equator; a grid tile
(k, i, j) is the same square in every run. A strip's tiles are whole squares of its system and
reach past its meridians; nothing is cut, joined or converted at a strip border, so a band up
to one tile wide along each border is held by both strips, each in its own coordinates (about
1.1 % of a strip's width per side at 1 km tiles at Tokyo's latitude, computed; not measured).

A point belongs to tile (⌊x / N⌋, ⌊y / N⌋), by integer floor division: a tile's west and south
edges are its own, its east and north edges its neighbours', and every corner belongs to one
tile. The tiles of an area are the tiles whose square's interior meets the interior of the
area's outline (DE-9IM `T********`), found on the outline densified as the bake densifies,
projected and rounded to units; in grid mode the outline is first cut in degrees at the strip's
two meridians. A tile touching the outline only along an edge or at a corner is not among them:
a 10 × 10 km area centred on its anchor has 100 tiles at 1 km (i and j from −5 to 4) and 36 at
2 km (computed, and checked in the tests). Every tile is baked whole: which tiles exist depends
on the outline, what a tile holds does not.

The one cut function: for a border line x = X and an edge from P to Q, the crossing's y is the
exact fraction (P_y (Q_x − P_x) + (Q_y − P_y)(X − P_x)) / (Q_x − P_x) of integers, rounded to a
whole unit with halves away from zero by integer division, and likewise with the axes swapped;
the exact value does not depend on the edge's direction, so both tiles of a border get the same
point. A vertex on the border is itself the cut point. Coordinates must lie within ±2^29 units,
so every product fits in 64 bits.

Lines (segments, water lines, walls) come simplified, rounded and cleaned whole, and are cut
after that, so that both pieces of a cut leave the border at the same point. Every crossing of a
border line inside an edge is inserted; crossings of two border lines that round to one point (a
tile corner) are kept once. Each edge then belongs to the tile owning its midpoint, taken in
doubled coordinates so that it stays an integer; a stretch along a border therefore belongs to
the tile east or north of it. Consecutive edges of one tile form a piece. An added point that ends
up inside a piece (two crossings within a unit of a corner) is no cut and is not stored. A feature
whose edges all belong to one tile stays whole, all its parts in one row, without a key; a line
ending exactly on a border stays whole in the tile its edges belong to. A cut feature becomes one
row per piece, one part each, its kind and columns copied, with:

- its key: the first 8 bytes of the SHA-256 of its Overture id in UTF-8, unsigned and
  big-endian (`hashlib`);
- its distance: the position of the piece's first point along the feature before
  simplification and rounding. Each line layer gives every stored vertex that position in
  metres (`FlatGeometry.along`: the running sum of `ieeemath.norm` over the line as projected,
  span boundaries included, parts in order with nothing between them; a vertex the height
  rules insert takes the position of the vertex before it plus its distance from it). A
  piece starting at a stored vertex takes its position; one starting at a point the cut
  added takes the position of the last stored vertex before it plus the length to the point
  in whole units (√(dx² + dy²) from `ieeemath.norm` on exact integer squares) times the
  unit; in decimetres with halves away from zero. Without positions (tests building lines
  directly) the stored vertices are the line. Summed along the stored vertices instead, a
  segment 10 to 17 km long got distances 1 dm apart in two bakes, since far outside the
  area its simplification follows heights set from a network the bake read only in part;
- its cut codes at its first and last vertex: 0 the line's own end, 1 a cut at an added point,
  2 a cut at a vertex of the line lying on the border.

Spans of one kind and value that overlap or meet are merged first, on every line, cut or not.
Each span goes to every piece holding a stretch of it, trimmed to the piece; an added point
never carries a span boundary, so a span across it is split there. At a cut of code 2 every span
beginning or ending exactly at that vertex is also written in both pieces as a span of that
vertex alone, so that each tile knows whether, for example, a bridge begins at its border. An
added point's height is the exact fraction z_P + (z_Q − z_P)(X − P_x) / (Q_x − P_x) of the
decimetre heights of its edge's two ends, rounded with halves away from zero; where that gives 0
while an end of the edge is off the ground it takes 1 or −1 (the sign of the exact height, or of
the nearer end's when that is exactly 0, 1 when both are as near), so that a cut point on the
ground is one where the line lies on the ground, and the joined line, which drops the point,
loses no anchor; a vertex of the line keeps its height; a piece whose heights are all 0 stores
none. A test joins the pieces of
random lines back by key, distance and cut codes and gets every line as it was, its equal spans
merged; on Tokyo's segments, water lines and walls cut at 500 m it gives every line back whose
pieces all lie in the area's tiles (measured on 2026-11-25 on the city file baked that day).

For a road or rail piece's cut end whose height is not 0, the anchor beyond it comes from the
line the tiles hold (`citybake.tiles.seams`): each tile's segment rows with a cut end off the
ground become `Piece`s (key, distance, ends with their point, height, cut code and whether
the edge there is in a tunnel, length, first and last own anchor by the format's rule,
`rule_anchors`, its cut ends off the ground not ends); `resolve` joins pieces of one key and
strip at their cut points off the ground (the same point, height and code; of two, the
nearest in distance at or after the piece's own), and from each cut end walks the joined
line outward to the first anchor: a tunnel mouth at a cut point (the edge before it and the
edge after it differ) or a piece's own first or last anchor. The distance is summed along
the stored vertices in the walk's order (`ieeemath.norm` of whole differences times the
unit, in centimetres with halves away from zero), so any set of pieces holding the line
gives the same integers; the anchor's point less the cut point's; −1, 0, 0 where the walk
leaves the pieces before an anchor. A line with no anchor anywhere is anchored at its two
ends there: each cut end takes the end in its direction, and the rows of it with an end of
their own are listed (`anchorless_rows`). A walk only ever passes through pieces with a cut
end off the ground: it stops at the first vertex at height 0, and a cut point off the ground
is off the ground in both pieces. Each chunk writes its tiles with the anchors of the lines
through its own tiles; the bake completes the seams after its last chunk (see Bake). A tile
writes `cut_anchors` in the order of its rows and only when it has such a cut end; a tile
whose cut ends all lie on the ground keeps its bytes.

With the road graph, a segment's node references (each a vertex of the line and a node key)
go to every piece holding the vertex, counted from the piece's first vertex: a node on a vertex
at a cut of code 2 is the last node of one piece and the first of the other, and a point the cut
adds never holds one. When a tile's rows are in their order, its node keys become node numbers
from 0 by first appearance (rows in file order, nodes by vertex); the keys are not written, so
a tile's numbers depend on its own rows only, whatever the chunks or workers.

Areas (water areas, green areas, land use) arrive rounded at full detail and repaired. Each ring
of a feature overlapping a tile is clipped against the tile's four border lines one after the
other (Sutherland–Hodgman) in integers; every crossing comes from the one cut function applied
to the ring's own edge as it came, never to an edge an earlier border line shortened (from the
shortened edge the two tiles of a border could compute points a unit apart), and a stretch the
clip lays along a border line meets the next border line only at the tile's corner. A ring that
leaves the tile and comes back comes out as one ring running along the border and back; GEOS
takes it apart on the unit grid (`make_valid` with the method `structure` where the ring is
invalid, then `set_precision` at grid 1, which alone failed with a topology error on some such
rings). Holes are clipped like outer rings and taken out by a difference at grid 1. The pieces of
one kind in the tile (water areas all together, green areas and land use per kind) are merged by
a union at grid 1. GEOS snaps a point where two pieces cross to the grid, and one lying within
half a unit of a border line can land on it and change the stretches of the border the merged
polygon covers on that side only; a union that changes them is not used, and the pieces of that
kind stay unmerged in that tile and are counted. Each merged polygon stands for the smallest
Overture id of the inputs merged into it and lists them all. Then the polygon steps run as in the
bake with every vertex on the tile's border protected: simplify (Douglas–Peucker between
protected vertices; a stretch between two vertices on one border line keeps its vertex farthest
from that line, so that simplification never lays an outline along the border on one side of a
seam), clean, validate with the unsimplified fallback, wind. A tile holds no piece of zero area.
An edge whose two ends lie on the same border line of its tile is that border; no column marks
it, and a real outline lying exactly on a border line is taken for the border.

Rounding to whole units still leaves two kinds of seam difference by construction: a polygon
edge crossing two border lines within half a unit of a tile corner has its crossing rounded onto
the corner, so a sliver along the border becomes a border stretch on one side only; and an
outline or hole crossing a border by less than half a unit leaves a piece of no area on the far
side, so the near side shows a border stretch of one unit that the far side lacks. On random
polygons in tiles of 2 to 10 m (the test, 9 428 shared borders) the first kind appeared 25 times
and the second not at all; on Tokyo, Osaka (1 km) and Kamikōchi (500 m) every shared border
agreed (measured on 2026-11-25, polygons as stored in the city files baked that day and
simplified again in each tile).

Buildings stay whole and once, in the tile owning the centre of their bounding box (half the
sum of the extremes rounded down, as for blocks); a building may reach past its tile, and each
tile reports the largest such overhang in units (Tokyo at 1 km: 165.5 m, Osaka 278.0 m;
measured as above). Infrastructure features (code 11: points, lines and areas) follow the same
rule, whole and once, never cut or clipped, and each tile reports their largest overhang
apart (`infrastructure_overhang_m`), only when the bake has the layer. Road points and trees go
unchanged to the tile owning their vertex.

Each tile's layers come in the writer's form: one block, index 0; features along the Morton
curve of their box centre counted from the tile's corner, ties broken by Overture id and then by
distance; the four line piece columns on every line layer (`line_key` and `piece_start_dm` null
on a line that was not cut); a tile holding no feature has no layer. Its header fields: `unit_m`,
`block_m` (the tile edge), `system`, `extent_m` (the tile's square in metres), `box` (the
smallest box in degrees holding the tile's four corners, from the system's inverse),
`block_min` [i, j], `blocks_x` 1, the `tile` object, and the release, licence, credit line, tool
and settings the caller gives; no `area`, so a grid tile's header is the same whichever area it
was baked for.

Measured on 2026-11-25 on this machine with the city files baked that day from release
`2026-11-18.0` (every layer, polygons simplified again in each tile): Tokyo cut into 100 tiles
of 1 km in 2.6 s and into 400 tiles of 500 m in 3.9 s, Osaka into 100 tiles of 1 km in 2.9 s,
Kamikōchi into 400 tiles of 500 m in 0.5 s; writing Tokyo's 100 tiles with zstd at level 19 took
4.8 s more.

## Bake

`citybake bake` reads, `citybake.pipeline.bake_chunk` transforms one chunk of tiles,
`citymap` encodes each tile; the library reads no file. Every bake works by tiles; one file
of an area exists only as the join of its tiles.

- **Layer registry** (`citybake.layers.LAYERS`). A layer module declares `NAME`, `CODE`,
  `RAW_TYPE`, `COLUMNS` (the raw columns it reads), `DROP_REASONS` and
  `bake(raw, projection, settings, timer) -> LayerOutput`. The pipeline, the input
  checks, `--layers` and the report iterate over the registry: a new layer is a new
  module and one entry there. Its columns in the city file are declared in
  `citymap.schema.LAYER_COLUMNS` and in `viewer/reader.js`.
- **The area and its tiles**: the outline comes from the area file (`--areas-dir`, `areas/`
  by default), else from the outline the fetch recorded in its manifest, else from the
  fetched box. Every tile that meets the outline is baked whole, by the rules of `tile-grid`:
  in point mode the tiles of the anchor (`[tiles] size_m`, 1 000 m by default), in grid mode
  the tiles of each strip of 1° the outline reaches. No feature is cut at the outline: a
  tile's content depends on its square, the fetch and the settings alone.
- **Checks before reading**: the input checks of the manifest; the fetched box must hold
  the area's tiles widened by `[tiles] margin_m`, else the bake stops naming the area and
  saying to fetch it again with `--force`; a set's or strip's `index.json` that holds
  another part (terrain) for another mode, anchor or strip, tile edge or unit stops it,
  naming the field; a strip whose city tiles come from another release, other tile header
  settings, other layers, another tile edge or unit, or another tool version stops it,
  naming the strip, both values and the folder. Then the size warning (Errors and reports).
- **Chunks**: on each axis the range of the area's tiles (per strip in grid mode) is split
  into the fewest runs of at most `[tiles] chunk` tiles (8 by default), longer runs first and
  differing by at most one tile; a chunk is a run of columns by a run of rows and holds the
  area's tiles in it. Computed: a 10 × 10 km area at 1 km tiles gives four chunks of 5 × 5
  tiles, an area of 100 × 100 km 169 chunks. Chunks are taken one after the other, strips
  from west to east, rows of chunks from south to north, each row from west to east.
- **Chunks in parallel** (`citybake bake --workers N`, default 1): with N above 1 a pool of
  N `spawn` processes (the start method of every system, so that Windows and Linux behave
  alike) bakes the chunks, handed out in baking order: each worker reads its chunk, bakes
  it and encodes its tiles (`work_chunk`); the main process takes the results in baking
  order (a result that arrives early waits), writes the tiles and keeps the books, so the
  report, index and notice are those of one process. What a chunk gives for the report
  crosses the process boundary as data: each layer's figures of a subset of its features
  are a top-level function and the per-feature arrays it reads (`citybake.layers.base.
  Figures`), not a closure. A failure in a worker stops the pool, names the chunk and
  leaves the set as it was. Each worker holds one chunk, so the memory is about N chunk
  peaks; the report gives `workers` and every worker's peaks under `memory`, and each chunk
  entry its worker's. Measured on 2026-11-26 with the bench below: the 100 × 100 km Bangkok
  set's chunks in 394.7 s by one process, 206.6 s by 2, 116.3 s by 4 and 68.2 s by 8, every
  tile and side file the same; each worker peaked at 0.9 to 1.2 GB working set.
- **What a chunk reads** (`citybake_cli.raw_read`): segments whose `bbox` overlaps the
  chunk's tiles widened by the margin, every other type whose `bbox` overlaps the chunk's
  tiles (each rectangle widened by 10 m and taken in degrees as the fetch takes its region:
  its outline at points at most 100 m apart through the inverse projection). Row groups
  whose `bbox` statistics miss the box are skipped; the others are read one at a time and
  each row's own box is tested as its group is read, so that one whole group (at most
  16 384 rows) is held besides the rows kept; then the rows are sorted by Overture id, so
  that the order of the raw file never matters. The bake gives every row read the last chunk
  in baking order whose read box (the tiles' box, or for segments the box widened by the
  margin, all computed before the first chunk) the row's box overlaps, by the same four
  comparisons.
- **Bookkeeping between chunks**: what a chunk gives for the report waits only as long as a
  later chunk reads the same rows. A raw row's outcome (key, code, labels, tallies) waits
  until its last reading chunk is baked, merged with the same key's entries of the chunks
  between by the rule of the report (the smallest code; the earlier entry on a tie), and is
  then added to the layer's totals (counts per outcome, per label, per tally) and released.
  The key of a whole feature a chunk was the first to write waits in the same way, so that
  a later chunk writing it too does not count its figures again. The per-feature values
  behind medians and percentiles and the listed steep ramps are appended to files in the
  partial folder (`figures/`, one file per leaf of a layer's figure tree: doubles, or one
  JSON line per entry; `citybake_cli.figure_store`) as each chunk gives them, and read back
  one leaf at a time when the report is finished, every value as given and in the order
  given. Each tile's index entry is appended to `index-entries.jsonl` in the partial folder
  when the tile is written; a point set's index is written from it one entry at a time,
  with the bytes of the index written whole. After each chunk the report gives the raw rows
  and whole features still waiting (`waiting_rows`, `waiting_features`, in the chunk's
  `memory`); both are 0 after the last chunk.
- **Heights per chunk**: the segment layer sets the heights of every segment the chunk read,
  on that whole network, before any cut; a segment in two chunks is set in both, and gets
  the same heights in both, since a height depends only on the network within twice
  `[heights] reach_m` and the bake refuses a margin below that (the checks of the margin,
  the tile sizes, the grid tiles of two areas and every shared border measure it). A segment whose box lies more than 1 m outside the chunk's tiles belongs to
  the network only and is not finished.
- **Order of steps**, each timed over the whole set: read, decode, densify long edges,
  project, place span boundaries (segments), set heights (segments), filter by metric rules
  (a building's area in projected metres on the whole footprint), repair (polygons), then
  finished whole: simplify, round, clean, validate, wind (lines simplified, rounded and
  cleaned whole; polygons repaired and rounded at full detail, unsimplified; buildings
  finished); cut (the tile rules of `citybake.tiles`: lines cut at every border, polygons
  clipped, merged and simplified in each tile with its border kept, buildings and points to
  the tile owning their box centre or point, each tile's features sorted by the Morton code
  of their box centre from the tile's corner, then id, then distance); encode.
- **Blocks**: a tile file holds one block (index 0, `block_min` [i, j], `blocks_x` 1); the
  block edge `[format] block_m` is the joined file's. Measured on 2026-11-25 (files of
  2026-11-24, re-encoded with their coordinates and blocks moved to the box's centre; a
  one-file layout, kept as the reason for the joined file's default): a 10 km area spans six
  columns of 2 km blocks instead of five, +1.8 % (Osaka) to +10.1 % (Kamikōchi) in size
  from the extra row groups; 2.5 km blocks gave −2.3 to −20.8 %, 5 km −8.1 to −55.4 %.
- **Outputs**: every tile is encoded and written, with its side file of sources and with
  `--ids` its id file, into a partial folder (`data/baked/.<area>.partial/`, grid
  `data/baked/grid/.<area>.partial/`). When every chunk is done the set's previous city files
  (city tiles, their side and id files, `NOTICE.txt`, `report.json`) are removed, the new
  ones moved in, and then the common fields and the city part of `index.json` written
  through a temporary file and a rename; terrain files and the index's other parts stay,
  but for the terrain tiles of a strip whose anchors the bake's last step brought up to date
  (see "The city bake's last step in a strip" under the terrain). In
  grid mode a tile the strip already holds must have the same bytes but for its seams (the
  same bytes before the footer and the same header but for `cut_anchors` and
  `anchorless_rows`, once the seams of both are complete), or the bake stops before moving
  anything, naming the tile and both SHA-256; the strip's index adds the area's tiles and
  its entry, and its notice is rebuilt from every tile it holds. A failure removes the
  partial folder and leaves the set or strips as they were.
- **Seams**: each chunk returns the pieces of its tiles with a cut end off the ground
  (`citybake.tiles.seams.Piece`, a few numbers each, kept by the main process until the
  last chunk) and writes its tiles with the anchors of the lines through its own tiles.
  After the last chunk (`SetBake.complete_seams`, the report's step `seams_after`) all
  pieces are resolved together; in grid mode the strip's tiles of other bakes that those
  lines enter are read too (their segment layer only), one after another while a line
  leaves the pieces read off the ground into a tile the strip holds, and only the lines
  through this bake's tiles are resolved, the other cut ends of those tiles kept. A tile
  whose `cut_anchors` or `anchorless_rows` change gets only its footer written again
  (`citymap.writer.rewrite_header`: the header's value replaced in the footer's key-value
  metadata, its length written again, the bytes before the footer kept), which gives the
  bytes of the tile written whole with that header; its index entry and the report's sizes
  follow. A tile of another bake goes through the partial folder with its new header and
  replaces the strip's when the bake is placed. So a tile's bytes depend only on the tiles
  of the output folder, not on the chunks, the margin, the workers or the order of the
  bakes (measured: Tokyo's 43 tiles that differed between one chunk and four had the same
  bytes before their footer, and rewriting the 100 footers in place and hashing them took
  0.36 s and 0.34 s, 2026-11-28, this machine).
- **Tile header**: `citybake.tiles.tile_header`: the unit, the tile edge as `block_m`, the
  grid's `system`, `extent_m` the tile's own square, `box` the box in degrees of its corners,
  `block_min`, `blocks_x`, `tile`, the release, `ODbL-1.0`, the credit line built from the
  tile's own features, the tool, and as `settings` every setting but `[tiles]` and
  `[output]` (`BakeSettings.header_dict`): the margin, the chunk size, the output choice and
  the layers baked are in the set's index and report only, so that they cannot change a
  tile's bytes. No `area`: a grid tile is the same whichever area it was baked for.
- **Buildings** (`citybake.layers.buildings`): dropped when underground or when the
  projected footprint, measured whole, is below `buildings.min_area_m2` (10 m²); holes below `min_hole_area_m2` (20 m²) closed. Height:
  `height`, else floors × `floor_height_m` (3 m), else the class default of
  `[buildings.class_height_m]`, else `fallback_height_m` (6 m), with the source stored
  (1 measured, 2 floors, 3 class default, 4 fallback). Lower height when above zero, the
  parts flag, and the group code (subtype first, then class; table in the module) as
  the layer's `kind`. Columns: `height_dm`, `min_height_dm` (decimetres),
  `height_source`, `has_parts`. A building is finished whole and goes to the tile owning the
  centre of its box (half the sum of its extremes in units, rounded down); it may reach past
  that tile, and each tile records the largest such overhang.
- **Segments** (`citybake.layers.segments`): roads and rail of the classes listed in
  `[segments]` of `bake.toml` (all by default) are kept, ferry routes (subtype water)
  dropped. Each segment stays one whole feature; the tiles cut it at their borders into pieces
  with a key, the distance of their first vertex and their cut codes (`tile-grid`). Its kind (1 road, 2 rail) is the layer's `kind`; `class` and `subclass` hold the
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
  tests and in the report's check), on the projected line: it takes an
  existing vertex within one coordinate unit, otherwise a vertex is inserted. Every span
  end is protected: simplification works between protected vertices (each vertex carries
  its index through GEOS as Z) and cleaning keeps them. Spans are kept whole with the segment; the cut trims them to each piece. Most segments
  have no rules; they pass as whole arrays, the rest one by one.
- **Road graph** (`citybake.graph`, with `[segments] graph = true`; off by default, and then
  nothing below happens and the files keep their bytes): every connector a kept segment names
  is a node, on the vertex the height rules joined it to; connectors one line holds on one
  vertex are one node, through any number of lines, keyed by the smallest of their 64-bit keys
  (`line_key` of the connector id; two ids with one key stop the bake). Those vertices are
  protected through simplification like span ends. The layer gives each segment its node
  vertices and keys; the tiles cut and number them. Before the cut, every node of the chunk's
  network on a tile grid line (x or y a whole multiple of the tile edge) is checked: two
  nodes at one x and y there stop the bake, naming both connectors, so that across tiles such
  a node is known by its x and y. A node's height is that of each row's vertex and may differ
  between the rows meeting there (the height rules put a footway on the ground beside a
  ramp), and a connector the data puts on slightly different points of two segments is one
  node at two points (three such nodes in the five test areas and Kobe, 0.1 to 2.0 m apart,
  none on a grid line). Edges are not stored: an edge is the
  stretch of a row's part between two consecutive nodes, its length that of the stored
  vertices, its direction from `oneway`. The report gives per set, from the whole segments,
  the node references, the vertices kept for nodes (kept vertices with the nodes protected
  less those without), references lost with a part or dropped on a vertex another node holds,
  and the connectors farther than one unit along the line from their vertex with the largest
  distance; and from the tiles the nodes (a node two tiles hold once), the references, the
  edges (consecutive nodes of a part, and a row's last node before a cut, where the edge
  leaves the tile) and the nodes on grid lines, each point once.
- **Heights** (`citybake.heights`, values in `[heights]` of `bake.toml`): Overture has
  no elevation of decks or tunnels, so every vertex of a segment gets a height derived
  by rules, on the whole network a chunk read (its tiles widened by the margin), before any cut, in metres from the anchor. Targets
  per edge: a bridge or a level above 0 at 6.5 m per level (a bridge without a level
  3.0 m); a tunnel, indoor or covered edge below level 0, 8.0 m down per level; an
  open edge below level 0 6.5 m down per level; else 0. A tunnel without a level below 0
  is a passage at grade (through a building or a gate) and takes its level's target. Where two segments cross without
  a shared connector, the higher-level deck's underside (height minus 1.5 m, footways
  0.6 m) must clear the lower line there by 5.0 m (roads), 6.0 m (rail) or 2.5 m
  (footways), lowest level first; where it does not, the crossing point becomes a vertex of
  the upper line and holds the height the crossing needs, a hump from which the deck comes
  back to its target at its grade (a footway deck takes the hump along its own line), and
  the lower line's height there counts its own humps that reach it. Until 2026-11-26 the
  whole stretch was raised, so a crossing 4 km away moved a deck's height at a chunk border
  of Bangkok's 100 km set by 0.5 to 2 m. Vertices are joined into nodes through
  the JSON copy of `connectors`: each connector goes to the vertex nearest its position
  along the line, and the vertices of one connector are one node. The result hands on, per
  line, each connector with that vertex in the written coordinates (ramp ends inserted) and
  the distance along the line from its stated position, for the road graph. A deck that runs on through a node keeps its height
  there (a road or rail deck its own, over a footway deck). Pins: portals (a tunnel
  meeting anything else but a footway deck) at −6.5 m; junctions of three or more ground
  edges, nodes between open and ground edges, the end of a road or rail deck or of a
  tunnel where two or more roads or railways on the ground meet, and the end of any deck
  or tunnel inside a line on the ground, at 0; footway decks at their height, also where
  they meet a tunnel; nodes where only footways, paths, cycleways or steps on the ground
  meet at their target. Steps never hold a deck height: they climb at their grade. Then two passes, each taking
  every node's target within the largest lower and smallest upper bound over its paths
  to pins (a path allows the sum of grade times length, at most `reach_m`, 1 400 m, times
  the lowest grade: 49 m; two Dijkstra searches over the nodes a height other than 0 can
  reach within that allowance, so a height depends only on the network within twice the
  reach): first the decks, over road and rail edges only,
  a line joining a deck that runs on reaching it along the deck only; then everything
  else with the decks pinned. Where the bounds cross, the height is interpolated between
  the two pins and the ramp is steeper than allowed. Highest grades: motorway 5 %, link
  7 %, trunk and primary 6 %, other roads 8 %, rail 3.5 %, footways 8 %, steps 50 %.
  Ramp ends are inserted as vertices; the cut interpolates heights at the points it adds;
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
  own. Polygons are projected, repaired with `make_valid` when invalid,
  rounded at full detail and given whole, one feature per input. Each tile clips them in
  integers, merges all its pieces by a union on the unit grid, and passes the result through
  the polygon steps with its border kept; holes stay holes. A merged polygon is credited to
  every input inside it (for the side file and the notice) and takes the smallest id of them
  (for order and the id file). A union that would move the border, or a GEOS error, keeps the
  pieces unmerged in that tile and is counted. Water polygons carry no kind. Lines are
  simplified whole; the tiles cut them. A line has a kind from a table in the module (river,
  stream, canal, drain, ditch; fish pass and tidal channel as other; any other class 0).
- **Green** (`citybake.layers.green_areas`, reading `land_use`, `land` and
  `land_cover`): parks are `land_use` of subtype park; grass is `land_use` of class grass
  and `land` of subtype grass; forest comes from `[green] forest_source`: `land_cover`
  (subtype forest, only the level whose `min_zoom` is `land_cover_level`; the other level
  is dropped as "coarser level"), `land` (subtype forest) or both. Other rows of those
  types are skipped and not counted. Each polygon is repaired and rounded whole with its
  kind; each tile merges the pieces of each kind on their own, never with another kind, so a
  forest in a park is two features. Trees mapped as points are skipped here like any row the layer
  does not take.
- **Trees** (`citybake.layers.trees`, reading `land`): every point of subtype tree is a
  feature of one vertex, kind 0, written whenever the bake includes the layer; each point
  goes to the tile that owns it. An area whose data has no tree points (Kamikōchi) gets the
  layer with no features.
- **Walls** (`citybake.layers.walls`, reading `infrastructure` and `land`): barriers of
  class wall, retaining wall and city wall, and `land` of subtype physical and class cliff
  (kind 4 cliff, the line along the top of a rock wall);
  other rows of both types are skipped and not counted, wall points are dropped, cliff
  points are the terrain point layer's and are not counted here. A polygon becomes
  its rings' outlines; lines are simplified whole with `[walls] tolerance_m`; the tiles cut them.
  The height is the data's where it is above 0, otherwise the kind's height from
  `[walls]`; where a wall stands never changes it, so the palace and castle walls, mapped
  as retaining walls without a height, are as low as any retaining wall. A cliff has
  height 0 and source unknown whatever its data states: its height is the terrain's.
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
  subtypes shrub, sand, wetland, rock (scree for the classes scree and shingle, rock
  otherwise) and glacier; from `infrastructure` the
  parking polygons (transit, parking). Other rows are skipped and not counted; points
  and lines of a kept kind are dropped, except the points and lines of `land` subtypes
  physical and rock, which belong to the terrain point and wall layers and are neither
  taken nor counted here. Each polygon is repaired and rounded whole with its
  kind; each tile merges each kind on its own and simplifies it with `[tolerance_m]
  land_use` (2.0 m when left out); a pitch inside a school is two features.
- **Road points** (`citybake.layers.road_points`, reading `infrastructure`): points of
  subtype transportation and class crossing, stop or give_way (kinds 1, 2, 3), one vertex
  each; other rows are skipped and not counted, other geometries dropped as "not a
  point"; each point goes to the tile that owns it. A crossing's marking comes from
  OpenStreetMap's tags in `source_tags`, the first present of `crossing:markings` (yes marked, no none,
  zebra, ladder, lines and their `:` variants, dashes, dots, surface, any other value
  "other"), `crossing` (unmarked and no none, zebra, marked, uncontrolled and
  traffic_signals marked, others unknown) and `crossing_ref` (zebra, others unknown),
  using the first part of a value with `;`; stops and give-ways have marking 0. The
  report gives rows read by class, points written by kind, crossings by marking and the
  `crossing:markings` values counted as other.
- **Terrain points** (`citybake.layers.terrain_points`, reading `land`): the points of
  subtype physical by class (peak, saddle, volcano, hill, cliff, cave entrance: kinds 1
  to 6; any other class kind 0, counted by class) and every point of subtype rock (kind
  7), one vertex each; lines and polygons of these subtypes are the wall and land use
  layers' and other rows of `land` are skipped, neither counted. The stated `elevation`
  (whole metres above sea level in the data) becomes the one value of `zs` in decimetres,
  halves away from zero; a point without one has an empty `zs`. Nothing is read from the
  terrain file. Each point goes to the tile that owns it. The report gives rows read by
  subtype and class, points written by kind, those with an elevation by kind and in all,
  and the classes of kind 0.
- **Infrastructure** (`citybake.layers.infrastructure`, reading `infrastructure`): the
  features whose subtype is one of the types of `[infrastructure] types` (none by default: the
  layer is then not baked, is not in the default layers, and the files, headers and reports hold
  no trace of it), points, lines and areas together, each kept with its geometry (a point one
  part of one vertex of role point, a line parts of role line, an area rings of role outer and
  hole; a multi-geometry is one feature with several parts; a MultiPoint is dropped and
  counted). What other layers take stays theirs and is counted as left to them, per rule, not
  as a drop: barriers of class wall, retaining wall and city wall (walls), transportation
  features of class crossing, stop and give way (road points), transit areas of class parking
  (land use) and bridge features given as lines other than class bridge support (the segment
  layer's decks: they are copies of the roads and rail on the decks, so the type `bridge` adds
  the outlines and supports). Lines and areas are simplified with `[infrastructure]
  tolerance_m` (0.5 m), rounded, cleaned and validated like other lines and polygons. The kind is the class code of the
  format's table, the type's "other" code for a class the table lacks (counted by type and
  class in the figures); `height_dm` is the data's height in decimetres, 0 when it states none.
  Each feature goes whole to the tile owning the centre of its box and is joined as buildings
  are. The report gives rows read by type and geometry, rows left to other layers, features
  written by type and geometry, with a height, with several parts, and the classes that took an
  "other" code.
- **Attribution**: `citybake_cli/attribution.toml` mirrors Overture's attribution page
  (address and date read are in it), keyed by the dataset names found in `sources`. Each
  tile's credit line is Overture with its release, then each dataset its own features'
  sources name, in the table's order; the set's notice and the joined file's credit come from
  the side files. A dataset missing from the table does not stop the bake and none of its
  features is dropped: it is credited by its name as the data gives it, "(through Overture
  Maps)", after the table's datasets, and the notice says the table has no entry for it.
- **Report** (`report.json` of a point set, `data/baked/grid/<area>.report.json` of a grid
  run): per layer the raw features read, written and dropped by reason, `outside the tiles`
  among the reasons, counted once per raw feature by its 64-bit key however many chunks read
  it: written when any chunk wrote it or a piece of it, else its drop reason, else outside
  the tiles; they add up; and the rows the layer holds in the tiles (pieces of cut lines,
  merged polygons). The figures of a whole feature are taken from the first chunk in baking
  order that writes it, the figures of tile rows per tile (tiles do not overlap), and
  medians and percentiles over the whole set: buildings (height sources, data sources, class
  defaults used, groups, holes closed, vertices before and after simplification); segments
  (by kind and class, spans by kind, boundaries on a vertex and inserted, spans dropped,
  rules not used, where subclasses came from, the placement check (the distance of every
  fifth placed segment's boundaries from their exact geodesic position against the bound of
  one unit plus 0.1 m), vertices per segment, heights: segments with heights and one-way by
  class, grades by class, every ramp steeper than allowed listed once); polygon layers (rows
  read by type, subtype and class, inputs repaired, the area of the inputs, and in the tiles:
  pieces into the merge, polygons, holes, kinds left unmerged, polygons kept unsimplified or
  dropped, their area and perimeter, the tiles' area, and whether the areas are consistent:
  the polygons in the tiles cover no more than their inputs, give or take their perimeter
  times the tolerance, and no more than the tiles; for the green layer also the forest source
  and level and forest over park or grass); the tree, wall, land use, road point and
  terrain point figures as before (read by class, subtype or geometry type, written and dropped by reason, wall
  lengths by kind, the subtypes and classes of land use kind 0, crossings by marking and the
  `crossing:markings` values counted as other; the infrastructure layer's rows read by type
  and geometry, those left to other layers by rule, features written by type and geometry, those
  with a height, with several parts, and the classes that took their type's "other" code);
  sizes summed over the tiles (per layer and
  column, raw and stored, header bytes, bytes per building, building vertex, line vertex and
  km² of the tiles; the smallest, median and largest tile; the tiles without features; the
  side files' bytes); the set (mode, systems, tile edge, unit, margin, chunk size, tiles and
  their km², chunks, fetched box, outline, km², largest overhang and, with an infrastructure
  layer, the largest infrastructure overhang `infrastructure_overhang_m`); per chunk its columns and
  rows of tiles, tiles, per raw type the row groups and rows read, the rows written per
  layer, its segment network (segments and the height rules' counts), the warning's
  estimate, its time and memory (its Arrow peak, the process's resident memory after the
  chunk, `resident_after`, and its peak so far, `peak_resident_so_far`, and the raw rows
  and whole features kept waiting for a later chunk, `waiting_rows` and
  `waiting_features`); the warning's
  figures beside the measured peak and total time; step times; memory (the largest chunk's
  Arrow peak and the process's peak resident and private memory, `process_peak_resident`
  and `process_peak_private`); with `--trace-memory` also Python's tracemalloc peak of every
  chunk and the largest of them (`tracemalloc_peak`); settings (every table), release, tool
  version, layers baked; sources. The process's memory comes from the operating system
  (`citybake_cli.process_memory`, standard library only): on Windows the working set and
  its peak and the peak of private bytes (`GetProcessMemoryInfo`), on Linux the resident
  set (`/proc/self/statm`) and its peak (`getrusage`), with no private peak; null elsewhere.
  The system keeps one peak per process and never lowers it, so a chunk gives the peak so
  far beside the resident memory after it, its own objects released. Measured on Tokyo's
  set (2026-11-26): peak working set 1.30 GB, peak private bytes 2.20 GB, resident memory
  after the four chunks 0.35, 0.41, 0.47 and 0.52 GB.
  Sums of floating-point numbers that reach the report (water areas, wall lengths) are taken
  with `math.fsum`, which does not depend on the order NumPy chooses.
- **Notice** (`NOTICE.txt` of a set or strip): the ODbL notice with its link; that each tile
  carries its own credit in its header and in `index.json`, and that the tiles go with this
  notice and the index; the credit line over every tile; each dataset with its licence, the
  tile features it is the first source of (per layer; they add up to the features in the
  tiles) and those that name it; the release; per area its name and the box of its fetched
  data; the tiles and their system; how the files were made (tool and version, where its
  source is (`[tool].source` in `bake.toml`), every setting, the page the credits are worded
  after). A strip's notice is rebuilt from the side files of every tile it holds and names
  every area baked into it. No summary of the bake's steps in words: the settings and the
  tool's version say which rules ran.
- **Reproducible**: the same fetch, area file and settings give the same tiles, side files,
  id files, index and notice on every run, whatever the chunk size and the order of the raw
  rows: no time in any of them, rows sorted by id after reading, features sorted in each
  tile, the index written with sorted keys, the results of parallel chunks taken in baking
  order; every transcendental step runs
  on `citybake.ieeemath`. GEOS inside Shapely (simplify, union, difference, repair) is the
  one part not under our control; `tools/compare_bakes.py` compares two folders of bakes
  recursively, every file by SHA-256 and the reports without their times, memory peaks and
  `placement_error_m`.

## Runs

`citybake_cli.runs` runs the five steps for chosen areas and settings, for the bake server.

- **A run** names its areas, each by its area folder and key (folders of the server's list,
  so areas of `areas/` and of `data/areas-extra/` go in one run); its steps, any of fetch,
  fetch-terrain, bake, bake-terrain and join, always in that order, each step for every area
  before the next step; a preset or none; changes and keys left out on top of it; command
  options; and an output folder under the data folder (`data/baked/` by default). The
  base map's fetch is a run of its own: the single step `fetch-basemap` with no area, its
  record holding the shipped `basemap.toml` beside the three settings files and its
  output the base map's folder; any other step or an area beside it is refused.
- **Checked as a whole first**: steps, areas (the area checks, in the tile mode of the run's
  settings), the merged settings (the libraries' checks, and with a terrain step the rule
  that the terrain spacing divides the tile edge), the options and the output folder. A
  refusal names its cause, and nothing is written.
- **Every step is the command itself**: `<python> -m citybake_cli <step> <area>` with the
  run's settings files, the area's folder, the output folder and the options, in the
  repository root, as a child process with its output (standard output and error together)
  appended to the run's log. The command line stays the only path that bakes: a run and the
  recorded command give the same files, a step that crashes leaves the server running, and a
  step's memory goes back to the system when it ends.
- **The record**, `data/runs/<run>/` (`<UTC date>-<UTC time>-<n>`): `run.json` (the request,
  the state, and per step the command as a person types it, its arguments, state, start,
  end, seconds, exit code, the outputs it wrote, the reports it wrote and, when it failed,
  the last 20 lines of its output), `bake.toml`, `fetch.toml` and `terrain.toml` as merged,
  the area files under `areas/<folder>/`, `commands.txt`, `log.txt` (each command after a
  `$ ` line, each end as `[exit <code> after <s> s]`) and `reports/<step>/` with copies of
  every report and fetch manifest the step wrote, taken when it ended (a later bake of the
  area replaces the originals). Outputs and reports are the known files of the step's area
  written since the step started.
- **One run at a time**, in the order asked for; a failed step ends its run as failed and the
  steps after it are skipped. When the server starts, a run its records show as waiting or
  running is marked interrupted and does not start again.
- **Stop**: a waiting run is taken out of the queue; a running one has its step's process
  tree ended (`taskkill /PID <pid> /T /F` on Windows; on other systems the step runs in a
  session of its own and its process group gets `SIGKILL`), so that the worker processes of
  `--workers` end too. Workers write no file (the parent writes every tile), so a stop leaves
  at most a step's partial folder, which the next run of that step removes; a stop while a
  point set's tiles are moved into place can leave tiles its index does not list by SHA-256,
  which a join and the viewer refuse, naming the tile, until the area is baked again. The
  server stops the running run before it exits.

## The bake server

`citybake serve [--port N] [--bind ADDRESS] [--areas-dir DIR]... [--data-dir DIR]`
(`citybake_cli.serve`) serves the repository root on `127.0.0.1:8000` by default and prints
the viewer's address. The area folders are `areas/` and `data/areas-extra/` unless
`--areas-dir` is given (once per folder); a folder under the data folder is writable, any
other read only.

- **Files as the standard server serves them.** The handler is Python's
  `SimpleHTTPRequestHandler` with the checks below and the API; outside `/api/` the parent
  class answers, so files, listings and status codes are those of `python -m http.server`
  (a test compares them) and the viewer works the same under both.
- **Loopback only.** Any address that is not a loopback address is refused at start, exit
  code 2. Every request whose `Host` is not `localhost`, `127.0.0.1` or `[::1]` with the
  server's port is answered 403, which keeps a page of another site from reaching the server
  through a name that resolves to the loopback address. A request that changes anything (any
  method but `GET` and `HEAD`) needs `Origin` of the server itself and
  `Content-Type: application/json`, which a page of another site cannot send without asking
  the browser first; the server sends no CORS header, so it never agrees. Names of areas and
  presets are lower-case letters, digits and hyphens; writes go under the data folder only.
- **The API**, all JSON; a refusal answers 400 or above with `error` and, when it concerns
  settings, their `paths`:

  | Method and path | What it does |
  |---|---|
  | `GET /api/info` | tool and version, data folder, area folders and which are writable, shipped settings files (`basemap.toml` among them), the five steps and the base map's step |
  | `GET /api/basemap` | the newest complete base map and the file of each kind at each scale, coarse first, or `null`; the shipped base map settings |
  | `GET /api/settings` | every key of the three files with its description, value and whether the file gives it; the rules; the command options |
  | `GET /api/areas`, `GET`/`PUT`/`DELETE /api/areas/<folder>/<key>` | area files (`<folder>` the folder's place in the list); a written area is checked by the area checks and read back to the same area |
  | `GET /api/presets`, `GET`/`PUT`/`DELETE /api/presets/<name>` | presets, a saved one checked against the shipped files |
  | `POST /api/check` | a run checked, not started: per area (from its file, or given inline and not written) the outline, the tiles' squares and the fetch region in degrees through the inverse of the tiles' system, tiles, chunks, the size warning line, whether the newest fetch and terrain fetch cover it and which they are, and the outputs the run would replace |
  | `POST /api/runs`, `GET /api/runs`, `GET /api/runs/<run>` | start a run, list the runs newest first, one run's record |
  | `GET /api/runs/<run>/log?from=N` | the run's output from byte N, cut at a whole UTF-8 character, and the next offset |
  | `POST /api/runs/<run>/stop` | stop a waiting or running run |

  A setting of the kind `number` (and every number of a table of numbers by name) is
  written as a float into a run's or a preset's file, as the shipped files write it, since
  JSON gives a page's 60.0 as 60. The viewer's bake panel is the page that uses this API
  (see The viewer).

  The check also names the elevation sources of the newest terrain fetch (Mapterhorn's
  sources over the region, or GSI's levels) and those of them the table of elevation
  credits lacks, which the terrain bake credits from the provider's listing. The check reads
  no network: whether a
  newer Overture release exists is known only when the fetch step asks the catalogue.
  Polling requests are not logged to the console.
- **Ctrl+C** stops the running run (Runs) and ends the server.

## Fetch

- **The region.** The fetch takes the area's tiles by `[tiles]` of the bake settings
  (`--bake-settings`, default `bake.toml`; the unit from its `[format]`): in point mode the
  tiles of the anchor that meet the outline, in grid mode those of each strip it reaches.
  The rectangle of those tiles (per strip in grid mode) is widened on every side by the
  margin, `[tiles] margin_m` or `--margin` for one fetch, and its edges are taken at points
  at most 100 m apart through the inverse of the tiles' system; the fetch takes the
  smallest box in degrees holding all those points. An edge straight in metres bends in
  degrees by about 1.4 cm per km at Tokyo, growing with the square of its length, so the
  box misses the region by well under a millimetre between the points (computed). With
  the shipped settings Tokyo's region is the square of 16 × 16 km around its anchor, and
  22 × 22 km with `--margin 6000`. Before the first request (the catalogue's included),
  the size warning is printed for every area.
- **Two steps per type.** First the remote read, with pyarrow: the type's files are
  opened as one dataset, their footers read in parallel, and only the row groups whose
  `bbox` statistics overlap one of the run's region boxes (the boxes joined by `OR`) are
  fetched, with every column. The scanner's batches go one by one into a local work file
  (`pyarrow.parquet.ParquetWriter`), so that a type is never held in memory whole; the peak
  of Arrow's allocator during the read is recorded. Then DuckDB runs the type's SQL file
  (`sql/fetch_<type>.sql`) over that work file once per area: the box filter, the geometry
  as plain WKB (`ST_AsWKB`, in DuckDB's core; no spatial extension), the JSON copies, the
  rows ordered by place and then id, written with `COPY` in row groups of 16 384 rows.
  DuckDB sorts beyond memory in its spill folder.
- **Bounded memory.** A type of a large area does not fit in memory: central Bangkok's
  raw files take 414 MB in Arrow memory for 100 km² (measured on 2026-11-25 with
  `Table.nbytes`; buildings 146 MB, places 140 MB), so the types of an area of
  100 × 100 km could need up to about 46 GB at that density (an estimate), against 31.4 GB
  on the machine. The streamed read holds only what the scanner reads ahead: batches of
  16 384 rows, 4 of them ahead in each file and up to 4 files at a time (`SCAN_BATCH_ROWS`,
  `SCAN_READAHEAD_BATCHES` in `fetch.py`), whatever the area. With pyarrow's defaults
  (131 072 rows a batch, 16 ahead) the peak still grew with the type: on a synthetic type
  of 400 000 rows in row groups of 2 048 (74 MB in Arrow memory) it was 48 to 63 MB, against
  14 to 15 MB with the settings above, and 14 MB for 100 000 rows as for 400 000 (measured
  on 2026-11-25, five reads each). Their effect on the time of a read from the bucket is not
  measured; the fetch of the areas records it.
- **Order by place.** `sql/place_key.sql` defines `place_key(bbox)`: the Morton code of
  the box centre on a fixed grid of 2²⁴ × 2²⁴ cells over the whole world (a cell is about
  2.4 m of longitude at the equator and 1.2 m of latitude); the column
  ⌊(x + 180) · 2²⁴ / 360⌋ and the row ⌊(y + 90) · 2²⁴ / 180⌋ have their bits interleaved,
  the column's in the even places, with integer shifts and masks. The grid does not depend
  on the fetch, so two fetches order the rows they share alike. 16 384 rows per group is
  a starting value: Tokyo's 224 624 buildings in 100 km² put about 7 km² of dense city
  in one group (computed). Ordering two million synthetic rows by the key took 0.46 s
  against 0.29 s by id alone (measured on 2026-11-25 with DuckDB 2.0.1).
- **An existing fetch must cover the region.** An area already fetched from the current
  release is skipped when the `box` of its manifest holds the new region's box; otherwise
  the fetch stops before reading any data (after the catalogue, which names the release),
  naming the area and saying to run it with `--force`, since a raw folder is never
  overwritten silently. A smaller margin than the fetched one is covered.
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
  `--force` is given (see the cover rule above).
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

The ground's heights come from elevation tiles, not from Overture, and go into terrain
files of their own beside the city files; the city bake does not read them. Terrain is
baked in the same tiles and system as the city: a terrain tile per city tile, and from the
tiles alone a joined terrain file. The terrain bake runs after the city bake: it reads the
anchors beyond the cut ends of the area's city files (`cut_anchors`;
`citybake_cli.anchors`: the cut point moved by the anchor's x and y, and its grid cell (I,
J), the point in units over the spacing in units rounded down, whose four grid points (I,
J), (I + 1, J), (I, J + 1), (I + 1, J + 1) surround it), from the city tiles in the set or
strip folder, or from the joined city file where the tiles are gone; without either it
stops before any write, naming the area and `citybake bake`. Every anchor lies in a baked
city tile, so the fetch of the area's tiles holds its points, or, in a strip, another
area's terrain tile does; the terrain fetch reads no city file.

- **Tiles**: the terrain bake finds the area's tiles itself, by the city bake's rule and
  the `[tiles]` settings of `bake.toml` (`citybake_cli.areas.area_tiles`), and reads of the
  city set only its anchors. A terrain tile covers its tile's closed square: (n / `cell_m` + 1)² points,
  201 × 201 for 1 km at 5 m, both borders included, so a border's points are held by both
  tiles. `cell_m` must divide the tile edge; the bake refuses otherwise before it reads
  anything. A point lies at x = I · `cell_m`, y = J · `cell_m` from its whole indices from
  the system's origin, never the tile's corner plus an offset; from there every step is per
  point, so a point on a shared border gets the same bits in both tiles, from any chunk,
  area or system.
- **One provider per area**, the first of `terrain.toml` whose boxes hold the box of the
  area's fetched region: GSI's elevation tiles for Japan (its extent rounded outward,
  122–154° E, 20–46° N), Mapterhorn's for the rest of the world. Another national provider
  is one more entry.
- **Fetched region**: per terrain tile the box in degrees of its border points at the grid
  spacing (through the inverse of the tile's system), widened by the sampling margin of
  max(50 m, 3 · `cell_m`); the elevation tiles of each level are the union over the
  terrain tiles. The manifest names the tiles it covers (`area_tiles`: mode, tile edge,
  per grid its system, strip and tiles). `fetch-terrain` skips an area fetched the same day
  only when that fetch names every tile the area now needs, and fetches it again otherwise.
- **GSI**: 256 px PNG tiles of every level the settings list (DEM1A at zoom 17, DEM5A,
  DEM5B and DEM5C at 15, DEM10B at 14) over the region; x = 2¹⁶R + 2⁸G + B at 0.01 m,
  (128, 0, 0) for no data. A 404 is recorded as absent: DEM1A is missing at Tokyo's palace
  and in all of Osaka, and DEM5A has holes (probe of 2026-11-24).
- **Mapterhorn**: 512 px Terrarium tiles in lossless WebP (h = 256R + G + B/256 − 32768)
  at zoom 15; for a 404 the tile of the next coarser zoom that holds it, down to 12. The
  version (`download_urls.json`) and, from the coverage index, the sources it lists for
  each zoom-12 tile over the region go into the manifest.
- **Requests**: the standard library's HTTP client, four at a time, User-Agent
  `citybake/<version>` and nothing else that identifies anyone; a timeout, a reset
  connection, HTTP 429 or 5xx is retried after the pauses of `[retries]` in `fetch.toml`
  (`type_retries` times); any other HTTP error stops the area.
- **Fetch output**: the tiles as received under `tiles/<level>/<z>/<x>/<y>.<png|webp>` and
  `manifest.json` (area, box, region, tiles covered, provider and version, date and time,
  tool, settings, every stored tile with its SHA-256, size, `ETag` and `Last-Modified`,
  every absent tile, the coverage, and the run's requests, seconds and retries). Written
  into `.<date>.partial/` and renamed when complete.
- **Bake** (`citybake bake-terrain`; `citybake.terrain` samples, `citybake_cli.terrain_bake`
  reads, decodes and writes): the newest terrain fetch, every tile checked against its
  SHA-256. The tiles go in the city bake's chunks (`[tiles] chunk`, 8 × 8 by default); per
  chunk every grid point of the chunk's tiles is sampled once and each tile's square cut
  out. A point goes back to longitude and latitude by the inverse transverse Mercator of
  the system, then to Web Mercator pixels at a level's zoom by gy = (½ − atanh(sin φ) / 2π)
  · 2^z · size − ½ on our own math, and its height is the bilinear mix of the four pixel
  centres around it. Levels finest first (GSI's in the settings' order, Mapterhorn's zooms
  from the highest): a point takes the first level whose four pixels all hold data; one no
  level covers gets height 0 and source 0. Heights are rounded to the unit, halves away
  from zero. Per chunk and level only the elevation tiles its points read are decoded
  (`LevelSource`), so the elevation tiles held at once depend on the chunk, not the area;
  tiles under a chunk border are decoded twice. A tile the fetch neither stored nor
  recorded as absent stops the bake, naming `citybake fetch-terrain <area> --force`.
- **Anchor points**: per chunk the four grid points of every anchor of its city tiles are
  sampled once, from their whole indices, as grid points are (the same function of the
  same point, so an anchor's points equal those of the terrain tile holding them), and
  written into the terrain tile beside the city tile in the order of its `cut_anchors`:
  `anchor_cells` (I and J per anchor), `anchor_heights` and `anchor_sources` (four each, as
  `heights` and `sources` hold them); a tile whose city tile holds no anchor holds none of
  the three. In a strip, the points of an anchor the fetch does not cover are taken, with
  their sources, from the terrain tile of the strip that holds them (another area's,
  `HeldTerrain`, which reads a tile when a cell asks for it and keeps the last 16); a source
  the fetch does not list comes with the header entry that tile gives it. Where no terrain
  tile holds them (that area's terrain is not baked), the four points are written as not
  baked, source −1 and height 0 (`NO_TERRAIN`); an anchor never stops the bake. As its last
  step, a terrain bake in a strip brings up to date every other terrain tile that no longer
  answers its city tile's anchors (the city bake of a neighbour completed that tile's seams)
  or holds an anchor in a tile this bake wrote, whose points it takes again
  (`refresh_other_tiles`, `anchor_header_changes`): an anchor keeps the points the header
  holds unless they lie in a tile of this bake or are not baked, a source only new points
  use is added after the others with `points` 0, and only its footer is written again; the
  index's entries are counted from the files as always. Points not baked are thus filled
  in by the terrain bake of the area holding them, whichever area is baked first. The
  report counts the anchor points (`points.around_anchors`), the anchor cells without
  terrain (`anchor_cells_without_terrain`) and the other areas' tiles rewritten
  (`tiles_brought_up_to_date`); the log names the tiles without terrain.
- **The city bake's last step in a strip**: after the seams, the terrain tile beside every
  city tile the bake wrote or rewrote, where the strip holds one that no longer answers that
  city tile's anchors, gets its header written again by the same rule
  (`answer_city_tiles`), the new anchors' points from the strip's terrain tiles or as not
  baked; it goes through the partial folder with the city tiles, and the strip index's
  terrain part gets those tiles' size, SHA-256 and credit line, and, when one lists a source
  more, the part's credit line and `terrain.NOTICE.txt` from the tiles' headers and the
  entries' point counts (`terrain_part_after_headers`). A city bake of a neighbour without
  terrain thus leaves no terrain tile that the viewer refuses. A point set's city bake
  leaves its terrain tiles alone: its own terrain bake follows it.
- **Shared borders compared**: after each chunk the bake compares the border rows of each
  new tile with those of every neighbour written, heights and source keys, and stops on a
  difference naming both tiles and the point, before anything is moved into place.
- **Sources and credits per tile**: a tile lists the sources of its own points and of its
  anchor points; a source only anchor points use is listed with `points` 0 and credited.
  GSI's points take their level's source; a level no point of the tile took is left out.
  Mapterhorn's tiles do not say which source gave a pixel, so each point takes the finest
  source the coverage index lists for its zoom-12 tile, and a tile credits every source
  listed for the zoom-12 tiles of its points (Copernicus GLO-30 is listed everywhere as the
  world's filler). Credit, licence, kind, datum and the page each wording follows come from
  `src/citybake_cli/terrain_sources.toml` (keys may end in `*` for a source split into
  parts). A source missing from it never stops the bake and its points are kept: it is
  credited from the provider's own listing (Mapterhorn's coverage index: name, producer,
  licence, resolution; its kind taken as bare earth, its datum as not stated), after the
  table's sources, and the notice says the table has no entry for it. The table holds GSI's
  levels, the USGS's 3DEP sources, the Environment Agency's LIDAR terrain model of England
  (`ukengland`), Copernicus GLO-30 and Portugal's LiDAR models (`pt`, credited as CC BY 4.0
  itself asks, since the listing gives no wording; Mapterhorn's attribution list names 151
  sources).
  The table's `read` is the date its pages were read; an entry read later gives its own
  `read`, which a notice prints beside the entry's page. The attribution is the sources'
  credits in the table's order, each once. Nothing in a tile's header depends on the area.
- **Outputs of a set**: `<i>_<j>.terrain.parquet` beside the city tiles
  (`data/baked/<area>/tiles/` in point mode, `data/baked/grid/<strip>/` in grid mode),
  written into `.terrain.partial/` and moved into place when every border agrees; the
  `terrain` part of the set's `index.json` (provider, version and fetch date, cell, height
  unit, settings, tool, the set's attribution, every terrain tile with its i, j, file,
  bytes, SHA-256, points per source key and without data, each point counted once, and
  credit; in point mode the area, in grid mode the areas of the strip), written with the
  common fields checked (another mode, anchor or strip, tile edge or unit stops it, naming
  the field) and the city part kept; `terrain.NOTICE.txt` (every source of the tiles with
  licence, credit, kind, datum, points each counted once and further duties, the points
  without data, provider, version and fetch date, mode, system and tile edge, the areas'
  boxes, tool, settings and where the tool's source is) and `terrain.report.json` (tiles,
  chunks, points per source, per level and without data counted once, lowest and highest
  height, elevation tiles decoded per level and held at most at once, bytes of the tiles,
  borders compared, step times, settings). A point is counted once by the first present
  tile holding it, taking tiles by i, then j, highest first.
- **Grid strips**: a strip's terrain tiles are shared by every area baked into it; a bake
  whose provider, provider version, fetch date, settings or tool version differ from the
  strip's terrain part stops, naming the field. The same grid tile from two areas has the
  same bytes.
- **Joined terrain file** (`citybake join`, or the bake with `[output] join`;
  `citybake_cli.terrain_join`): from the baked tiles alone, one grid over the smallest
  rectangle of whole tiles holding the area's tiles (the joined city file's `extent_m`) in
  the set's system, blocks of `[grid] block_m` (a whole multiple of the tile edge, else
  refused) counted from the origin, `tile_grid` in the header. Each point from the tiles
  holding it, which must agree; a point no tile holds gets height 0 and source 0 and is
  counted apart. It holds the anchor points of the joined city file's `cut_anchors`, in that
  order, each anchor's four points from a terrain tile holding an anchor in the same cell,
  else (the bake's join after `keep_tiles = false` removed the city tiles, so the terrain
  tiles hold none) sampled from the fetch as grid points are, or as not baked (source −1)
  where the fetch does not cover them either; `citybake join` of a set has its city tiles,
  and writes a joined anchor no terrain tile holds as not baked, never stopping. A cell's
  points from baked terrain come before those not baked. Sources are those the tiles and
  the anchor points list, in the table's
  order; counts and credits recomputed. Writes `<area>.terrain.parquet`, `<area>.terrain.NOTICE.txt` and
  `<area>.terrain.report.json`; with `keep_tiles = false` the bake then removes the set's
  terrain tiles, notice, report and index part. Joining across strips is refused. The join
  takes two passes over the tiles in (j, i) order: the first checks every tile (SHA-256,
  system), takes its sources in order of first appearance and compares every point it
  shares with a tile read before against the edges kept of those tiles (the north row of
  each tile of the row before, the east column of each tile of its own row), naming the
  first point that differs in the tile's row-major order; the second fills the joined grid
  one row of blocks at a time from the tiles that touch it and writes each block
  (`TerrainWriter`), summing the counts row by row. Held at once: one row of blocks and the
  edges kept (estimate for a 100 km wide set with blocks of 2 km at 5 m: 400 × 20 001
  points, about 140 MB, against the whole grid before).

## Base map

A coarse map of the whole world, kept on this machine, on which the bake panel of the viewer
shows where an area lies and takes a point by a click, without any map service on the
network. It is never baked, never in a city or terrain file and never in a screenshot of a
map.

- **Source**: Natural Earth's vector map in GeoJSON, from its repository at the tag of the
  version `basemap.toml` names (5.1.2 as shipped). Natural Earth is in the public domain
  and asks for no credit; its files give longitude and latitude (`CRS84`). Ten files: land,
  lakes, rivers with lake centre lines, country borders on land and populated places
  (`name`, `scalerank`, `pop_max` per place), each at 1:50 million (`50m`) and 1:10 million
  (`10m`). GeoJSON is read with Python's `json` and the page's `JSON.parse`, so no reader is
  added; Natural Earth's zipped shapefiles would need one.
- **`citybake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings fetch.toml]
  [--data-dir DIR]`** (`citybake_cli.basemap`): every file into
  `data/basemap/.<source>-<version>.partial/`, one request at a time with User-Agent
  `citybake/<version>` and nothing else that identifies anyone, a timeout, a reset
  connection, HTTP 429 or 5xx retried after the pauses of `[retries]` in `fetch.toml`
  (`type_retries` times), any other answer stopping the fetch naming the file. Each file is
  checked before the folder is renamed to `<source>-<version>/`: a GeoJSON feature
  collection, every position a longitude from −180 to 180 and a latitude from −90 to 90,
  polygons for land and lakes, lines for rivers and borders, points with a `name` for
  places. On any error the partial folder is removed, so no folder of that version is left.
  A folder whose manifest lists every file the settings name, with a SHA-256 its file still
  has, is kept and nothing is sent, unless `--force`.
- **Manifest** (`manifest.json`): source, version, address template, time of the fetch,
  tool, the settings and retry settings, per file its scale, kind, name, address, bytes,
  SHA-256, `ETag`, `Last-Modified` and features, and the run's requests, seconds and
  retries. Fetched on this machine on 2026-11-28: 34 676 536 bytes in 7.1 s, 4 950 458 of
  them at 1:50 million.
- **Through the server**: `GET /api/basemap` names the newest folder whose manifest is
  written and whose files have the bytes it lists, and per scale (coarse first) the file of
  each kind, or `null`; a run of the single step `fetch-basemap`, with no area, runs the
  command with the shipped `basemap.toml` copied into the run's record (see Runs).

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
- `bake.toml`: the bake settings, written into every city file's header except `[tiles]`
  and `[output]`: `[heights]` (the rules of the segment heights), `[format]` (unit 0.1 m,
  block edge 2 km, zstd level 19), `[tolerance_m]` per layer (`land_use` may be left
  out), `[buildings]` (minimum area and hole area, floor height, fallback height,
  `[buildings.class_height_m]`), `[segments]` (the road and rail classes to bake),
  `[green]` (forest source and land cover level, no other key), `[walls]` (tolerance and
  the height of each kind), `[tiles]`, `[output]` and `[tool].source`. `[tiles]`: `mode`
  (`point`, tiles counted from the area's anchor, or `grid`, tiles of the world's strips
  of 1°; default `point`), `size_m` (the tile edge, a whole number of coordinate units,
  default 1000), `margin_m` (around a chunk's tiles for the segment network, and around the
  area's tiles for the fetch; 0 or more, default 3000) and `chunk` (tiles per chunk side,
  a whole number above 0, default 8). `[output]`: `join` (also write the joined file,
  default false) and `keep_tiles` (keep the tile set beside the joined file, default
  false); with `join`, `[format] block_m` must be a whole number of tile edges. Both tables
  may be left out, and an unknown key in them stops the command, naming `tiles.<key>` or
  `output.<key>`. The margin, the chunk size and the output choice go into a set's index
  and report, never into a tile (`BakeSettings.header_dict()` is the header's form,
  `as_dict()` the full one). Starting values, revisited from pictures. The library checks
  them. `citybake fetch` reads the same file (`--bake-settings`) for `[tiles]` and the unit.
- `fetch.toml`: the retry settings of the fetch, read by `citybake fetch` (another file
  with `--settings`, which must then exist) and recorded in each manifest, never in a city
  file: `[retries]` (`client_attempts`, `type_retries`, `catalog_retries`, `pauses_s`)
  and `[timeouts]` (`catalog_s`, `s3_connect_s`, `s3_request_s`; 0 means no limit of our
  own). Every key may be left out, and without the file the defaults hold; a wrong value
  or an unknown key stops the fetch before any network access.
- The description of the settings, for programs: every key of `bake.toml`
  (`citybake.settings.BAKE_SETTINGS`), `fetch.toml` (`citybake_cli.retries.FETCH_SETTINGS`)
  and `terrain.toml` (`citybake_cli.terrain_settings.TERRAIN_SETTINGS`) as a
  `SettingInfo`: its place in the file, kind (number, whole number, true or false, one of a
  list, a list of names, a table of numbers by name, text, a list of numbers, the providers),
  unit, bounds, choices, the value the checks use when it is left out, whether the checks
  require it, whether it goes into a file's header, and a line of help; the rules that tie
  keys together as `SettingRule`s with the keys they tie. The options of the five commands
  that a run can set are described the same way in `citybake_cli.options`. The checks stay
  the only judges; tests drive every bound and choice through them and read the options'
  defaults from the parsers. `citybake_cli.setting_paths` names a key across the three
  files by a path with the file in front (`bake.tiles.margin_m`; a name of a table of
  numbers one step further, `bake.buildings.class_height_m.tower`), refuses a path no
  description knows (the checks of `[format]`, `[buildings]` and `[segments]` pass over
  unknown keys) and a value of the wrong kind, applies changes and keys left out to the
  parsed files, and gives every key with its value and whether the file gives it.
- Presets (`citybake_cli.presets`): `data/presets/<name>.toml` holds only what differs
  from the shipped files: keys set under the tables `bake`, `fetch` and `terrain` (their
  paths below the file, a name of a table of numbers a key of that table), `unset`, a list
  of paths of keys left out ("every class" is `bake.segments.road_classes` left out, never
  a list of every class, since the header writes the two differently), and command options
  under `options.<command>`. A run's settings are the shipped files, then the preset's
  changes, then the run's own, each later one replacing what it names; a key nothing names
  stays as the shipped file has it, given or left out. A preset is checked when it is saved
  and again when a run uses it. Names are lower-case letters, digits and hyphens. Presets
  are under `data/` and never committed.
- `citybake_cli.tomlwrite`: the writer of the TOML the project's files use (the standard
  library only reads TOML): tables, text, true and false, whole numbers, floats by `repr`,
  lists, inline tables in lists and arrays of tables. Every text written is read back with
  `tomllib` and compared, kind and value, before it replaces a file.
- `src/citybake_cli/attribution.toml`: the credit of every source dataset.
- `terrain.toml`: `[grid]` (spacing 5 m, height unit 0.1 m, block edge 2 km, zstd level),
  `[requests]` (requests at a time, timeout) and `[[providers]]` in order (name, coverage
  boxes, address template, and GSI's levels or Mapterhorn's zooms, coverage index and
  version list). Every key is required and checked before any network access. The grid
  goes into each terrain file's header, the whole file into each terrain manifest.
- `basemap.toml`: `[source]` (name, version, address template with `{version}` and
  `{file}`), `[requests]` (timeout) and `[scales.50m]` and `[scales.10m]`, each naming the
  file of the kinds land, lakes, rivers, borders and places. Every key is required, an
  unknown key or scale stops the command before any network access, naming it.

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
- A bake refuses, before reading any raw row and writing anything, with one line naming
  what and where: a fetch whose box does not hold the area's tiles widened by the margin
  (fetch again with `--force`); an index that holds another part (terrain) for another
  mode, anchor or strip, tile edge or unit; a strip whose city tiles differ from the bake in
  release, tile header settings, layers, tile edge, unit or tool version. A grid tile that
  would get other bytes than the strip holds stops the bake before anything is moved into
  place, naming the tile and both SHA-256. A failure in any chunk leaves the set or strips
  as they were and removes the partial folder.
- The report of a set (Bake, Report) gives the size warning's figures (km², tiles, chunks,
  estimated memory per chunk and time, distortion, with their source) under `estimate`,
  beside `measured`: the process's peak resident memory (and with `--trace-memory` the
  largest chunk's tracemalloc peak, the figure the estimates were calibrated from) and the
  total time; and every chunk's estimate beside its own time and memory.
- **The size warning** (`citybake_cli.warning`). Before a fetch's first request and before
  a bake reads its first raw row, the command prints for each area one line to standard
  error, `citybake: warning: area <name>: ...`, and goes on; no area is refused for its
  size. The line gives the area's km² (width times height, or the polygon projected in
  the anchor's system); its tiles and their edge; its chunks (on each axis the range of
  tiles, per strip in grid mode, split into the fewest runs of at most `chunk` tiles,
  longer runs first and differing by at most one; only runs that hold a tile count); the
  estimated memory of the largest chunk and the estimated time of all chunks one after the
  other, both said to be estimates and with their source; and the scale distortion
  x² / (2R²), R = 6 371 km, in centimetres per kilometre at the tile corner farthest east
  or west of the central meridian, with a note when it exceeds half the coordinate unit
  per kilometre (5 cm at 0.1 m). The estimates are per km², from the bake of the densest
  test area, Osaka (100 km², release `2026-11-18.0`, measured on an Intel Core Ultra 9
  275HX with 31.4 GB): the whole bake of 2026-11-24 took 26.9 s with peaks of 0.68 GB in
  Python's `tracemalloc` and 0.13 GB in Arrow's allocator; its segment layer alone, on
  2026-11-25, 12.3 s and 0.18 GB. Segments: 1.79 MB and 0.123 s per km² of a chunk's
  tiles widened by the margin, the network it reads; every other layer: 6.29 MB and
  0.146 s per km² of the chunk's tiles. Computed with them at the shipped settings: Tokyo
  100.0 km², 100 tiles in 4 chunks, about 0.37 GB per chunk and 74 s, 0.03 cm per km at
  5.0 km; an area of 100 × 100 km, 10 000 tiles in 169 chunks, about 0.75 GB per chunk
  and 89 minutes, 3.1 cm per km at 50.0 km. Where an area is less dense than central
  Osaka they are upper bounds.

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
  whole-map block, an unknown code and an unknown layer (code 99), and
  `terrain.city.parquet`, written by the writer: a peak with an elevation and a saddle
  without one in the whole-map block, a cliff in the wall layer and a land use polygon of
  each of the kinds rock, scree and glacier, with a damaged variant in `testdata/damaged/`
  whose terrain point holds two elevations. A test fails when the writer's
  bytes for a golden city change: that is a format change and goes through the spec.
- Golden tile files in `testdata/golden/`, each with its dump written by hand:
  `tile_point.city.parquet` (the point-mode tile (−2, −3) of 1 000 m) and
  `tile_grid.city.parquet` (the grid-mode tile (3, −4) of 500 m in strip 139, south of the
  equator, at 0.25 m), written by the writer, and `tile_handmade.city.parquet` (the
  point-mode tile (−2, 3)), assembled by `tests/handmade_parquet.py`, which writes optional
  INT32 and INT64 columns with definition levels and the unsigned integer types. Together
  they hold every line layer with cut and uncut lines, cut ends of codes 1 and 2, spans of
  one vertex at a code-2 end (a tunnel that begins in the next tile, a bridge that begins
  on the border), keys above 2^63 (2^63 and 2^64 − 1 among them, one stored as a signed
  64-bit pattern), polygons with edges on the tile's border and a building wider than its
  tile. A test fails when the writer's bytes for `tile_point` or `tile_grid`, or the
  assembled bytes of `tile_handmade`, change. Besides the damage every golden file gets, each has three variants in
  `testdata/damaged/`, derived from it by `tests/golden_cities.py`: a row with a key and no
  distance, a header whose `tile.i` is 2 while its corner stays, and an `extent_m` that
  reaches one tile edge past the tile's east border; both readers refuse each with their
  format error, and the conformance test compares both readers' dumps of the three files.
- The golden joined file in `testdata/golden/`, with its dump written by hand:
  `joined.city.parquet`, written by the writer, the point-mode set of 1 000 m tiles around
  its anchor at 0.1 m with `extent_m` [−5000, −5000, 5000, 5000] and blocks of two tiles
  (`block_min` [−3, −3], `blocks_x` 6). It holds a `tile_grid`, a road leaving the set at
  an added point on its east border and a rail line entering at its south border (keys,
  distances and cut codes kept), a road with a bridge and a stream joined at every cut
  (null key and distance, both codes 0), a river leaving the set and coming back as two
  rows of one key, a building across a tile border, a lake on the set's south-west corner
  in the whole-map block and a forest with a clearing, both with edges on the set's
  border. A test fails when the writer's bytes for it change. Besides the damage every
  golden file gets, it has three variants in `testdata/damaged/`, derived from it by
  `tests/golden_cities.py`: a header with both `tile` and `tile_grid`, an `extent_m` whose
  east edge is not on a tile border, and a tile edge of 1 500 m with blocks of 2 000 m;
  both readers refuse each with their format error, the same message in both, and the
  conformance test compares both readers' dumps of the joined file.
- The golden tile with anchors, `tile_anchors.city.parquet`, and the terrain tile beside
  it, `tile_anchors.terrain.parquet`, each with its dump written by hand: the point-mode
  tile (0, 0) of 10 m at 0.1 m beside the golden terrain tiles `tile_west` (the same grid)
  and `tile_east`; a deck cut off the ground at both ends, its end's anchor in the east
  tile, whose four points the terrain tile holds as `tile_east` holds them; a road whose
  end at a vertex on the north border (code 2) lies off the ground; a rail line cut inside
  a tunnel with no anchor beyond (−1, 0, 0); a road cut on the ground; a rail line in a
  tunnel all the way, its row listed in `anchorless_rows`, its cut end's anchor the line's
  last vertex in the east tile; and an anchor north of the tile whose two outer points come
  from a coarser source listed with `points` 0. Its damaged variants in `testdata/damaged/`
  (`tests/golden_cities.py`): `cut_anchors` three integers too few, a distance of −2, −1
  with a point other than 0, 0, the field in a file without a cut end off the ground,
  `anchorless_rows` out of order, naming a row past the layer and naming a row cut at both
  ends; of the terrain tile, derived by
  `tests/golden_terrains.py`: `anchor_heights` without `anchor_sources`, lists of different
  lengths, a length not a multiple of four, cells not two per anchor, a source past the
  header's list and a point of source 0 with a height. Both readers refuse each with their
  format error. `testdata/anchors/lines.json` holds lines with their ground anchors that the
  bake's tests and the viewer's tests both check the anchor rule against.
- Anchors (`tests/test_cut_anchors.py`, `tests/test_join_anchors.py`, the anchor tests of
  `tests/test_terrain_bake.py` and the viewer's): the anchors the seams give decks crossing
  borders, across three tiles, leaving the baked tiles (−1, 0, 0), into a tunnel to their
  end, a tunnel all the way (its ends, its rows listed), two pieces off the ground in one
  tile, cut ends on the ground only, a deck across a chunk border (any split of the pieces
  into two groups resolved apart gives the anchors of the whole); a point the cut adds where
  its edge leaves the ground taking ±1 dm; a header written again with the bytes of the file
  written whole; a grid tile baked for two areas in other chunks the same but for its
  seams; two areas baked into one strip in either order with the same bytes, the first
  area's edge tile completed by the second; a viaduct leaving a set, one leaving and coming
  back and a tunnel leaving it, through the join; anchor points equal to the neighbour's
  grid points, taken from another area's terrain tile in a strip past the fetch with its
  sources (a source the fetch does not list credited), of source −1 where no terrain is
  baked and filled in by that area's terrain bake, past the fetch of a point set as not
  baked, brought up to date in that area's terrain tile by a neighbour's terrain bake and by
  a neighbour's city bake without terrain (a source it adds credited in the strip's index and
  notice), in the joined terrain file with and without the city tiles; an anchor not baked
  read as none by the viewer, one of source 0 at 0 m; the source −1 refused for some points of
  an anchor only, below −1 or with a height. On every set in
  `data/baked/` with terrain tiles
  (`tests/test_baked_anchors.py`): each terrain tile's anchor cells are its city tile's,
  every anchor lying in a tile of the set has that tile's four points, and every city
  tile's `cut_anchors` and `anchorless_rows` are those of the lines through the set's tiles.
- Damaged input: every truncation of the golden files, a changed byte in each row group,
  absurd counts, an oversized header, seeded random damage and arbitrary bytes; both
  readers must give a value or their format error, nothing else.
- Conformance: `tests/test_conformance.py` dumps with both readers every golden file,
  every city file in `data/baked/` (the joined files among them) and the city tiles of
  every tile set there: of each point set `data/baked/<area>/` and grid strip
  `data/baked/grid/<strip>/` whose index has a city part, every tile when the index lists
  at most 100, otherwise 100 drawn with a fixed seed (the same on every run), and compares
  the bytes, naming the file by its path from the repository's root and the first
  differing line. Shown on a temporary folder (a set of 100 tiles, one of 10 000, a strip,
  a folder of terrain only) and on a planted difference of one vertex.
- The join (`tests/test_join.py`): lines, parts and polygons cut by the tile rules from
  synthetic layers and joined back (a road with a bridge across three tiles, a bridge
  starting on a border, a river leaving the set and coming back, a water line of two
  parts, a lake across four tiles, a forest past the set's border, two kinds meeting at a
  border); and synthetic sets baked from synthetic fetches and joined by the command
  (Tokyo's area in 1 km tiles, small areas with `[output] join`, a grid area, an area
  across a strip border, two lakes of two datasets merged across a border, with and
  without id files): the header, extent and blocks, buildings, credits and their counts,
  pieces accounted for, ids, the stats against the report, the same bytes on a second
  join, the refusals, and the files kept or removed after a join in the bake.
- Seams (`tests/test_seams.py`, checks in `tests/seam_checks.py`). On every set and strip
  in `data/baked/` (marked `realdata`; its tiles read one after the other and summed up,
  so that a set of 10 000 tiles is never held whole): every border two tiles share pairs
  (line pieces ending on it from one side start on it from the other at the same point,
  with the same key, cut code, height and spans of one vertex and a distance not smaller
  than the ending piece's; the polygons of each layer and kind cover the same stretches of
  it from both sides, but for what the grid's rounding leaves by construction: a stretch
  within one unit of a tile corner, or, checked on the layer's whole polygons of the two
  tiles baked again from the area's fetch, an outline lying on the border line or an edge
  passing within one unit of the corner and crossing the line at the stretch's end; on
  Bangkok's 100 km set 7 such stretches in 19 800 borders, 2026-11-26), chunk borders
  included, a failure naming the two tiles, the layer and the point; and no building, tree or road point in two tiles (compared by a 64-bit
  fingerprint of kind, columns, parts and vertices), the buildings adding up to the
  report's written count. A failure of the byte comparisons below names the file and the
  first line of the two canonical dumps that differs, without the header's row group list,
  with its layer and feature. Per fetched area, the five test areas and Kobe (marked
  `realdata`, baked into a temporary folder from the area's own fetch; skipped when the
  area has no complete fetch or its fetch does not hold the region a check needs): the
  6 × 6 km area around the anchor at 1 km with margins of 3 and 6 km gives tiles and side
  files of equal SHA-256; the 4 × 4 km area at 500 m, 1 km and 2 km, each joined, gives
  equal buildings, points and lines with equal distances, and its joined water, green and
  land use polygons lie per kind within the layer's tolerance plus 0.15 m of the
  unsimplified ones (the polygons the layers give the tiles, clipped to the set's extent),
  measured both ways between the filled shapes, each kind unioned exactly: every point of
  either within the bound of the other (`within_filled`, by buffers), and the largest
  distance from outline samples every 0.5 m printed per kind. Not between the outlines: a
  gap between two polygons narrower than the tolerance may close in a tile, which moves no
  area (Bangkok's commercial land use, 2026-11-26); and not on the unit grid, where a
  sliver narrower than a unit collapses (a wedge's tip in Boston's grass);
  in grid mode a diamond inside the 6 km area gives the same tiles as the 6 km area. Each
  check is shown on a synthetic set to pass, and to fail on a set broken on purpose: a cut
  point moved by one unit, a building copied into a second tile, one changed byte of a
  tile, one changed vertex of a joined line, the reference polygons moved by 5 m.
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
| 2026-11-23 | Water polygons are clipped, then merged with `union_all`, then split (replaced on 2026-11-25: each tile clips and merges its pieces by a union on the unit grid) | Clipping first keeps large sea pieces small and gives the same result; `coverage_union` would fail on overlapping water |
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
| 2026-11-25 | Tiles of n × n metres in one transverse Mercator: point mode counted from the area's anchor, grid mode in strips of 1° whose system is the anchor system at (k + 0.5°, 0°); the edge a whole number of units, ownership by integer floor division | The owner's decision; every border lies on the integer grid of the coordinates, and grid mode needs no projection of its own |
| 2026-11-25 | Strip borders cut nothing; a strip's border tiles are whole squares and a band along each border is held by both strips | The meridian is a curve in both systems: cut points on it would lie on neither integer grid, and joining across strips would convert vertices; about 1.1 % of a strip's width per side at 1 km tiles (computed) |
| 2026-11-25 | The tiles of an area are those whose interior meets the outline's interior | A 10 × 10 km area centred on its anchor gets 100 tiles at 1 km instead of 121 with every tile the closed outline touches (computed) |
| 2026-11-25 | One cut function in exact integers, halves away from zero, for lines and polygon rings alike | The exact crossing is the same from either end, so both tiles get the same point; GEOS's fixed precision rounds halves upward (measured with Shapely 2.2.0 and GEOS 3.14.1) |
| 2026-11-25 | Lines simplified whole, then cut; one row per piece with the line's key (8 bytes of the SHA-256 of its Overture id), its distance in decimetres (a running sum of correctly rounded edge lengths) and cut codes 0, 1, 2 | Cut first, each side would simplify its piece alone and leave the border at another point; a flag could not tell an added point from a vertex lying on the border, and joining must remove the one and keep the other once |
| 2026-11-25 | Equal spans merged on every line before cutting; a span of one vertex in both pieces at a cut of code 2 | Leaves at most one span of each kind and value at a vertex, so pairing when joining is unique; each tile knows whether a bridge or tunnel begins at its border |
| 2026-11-25 | Polygon rings clipped in our own integer code, each crossing from the ring's own edge; GEOS repairs, takes holes out and merges on the unit grid | The cut function's points cannot come from GEOS's clip; from an edge an earlier border line shortened, two tiles could compute points a unit apart (found in the tests) |
| 2026-11-25 | A merge in a tile that changes the border stretches its pieces cover is not used; the pieces of that kind stay unmerged and are counted | GEOS's union at grid 1 snapped a crossing lying half a unit from a border onto it and changed one side of the seam (found with random polygons); the bake likewise keeps the clipped polygons when a merge fails |
| 2026-11-25 | Simplification in a tile keeps every vertex on the border and never reduces a stretch between two vertices on one border line to an edge along it | Douglas–Peucker laid such stretches along the border on one side of a seam (found with random polygons) |
| 2026-11-25 | Buildings whole in the tile of their box centre, with the largest overhang reported; road points and trees in the tile of their vertex | The centre rule of blocks: a tile's buildings are exactly those a block of the same square holds; the largest overhang was 165.5 m in Tokyo and 278.0 m in Osaka at 1 km (measured on the city files baked on 2026-11-25) |
| 2026-11-25 | Every bake works by tiles; one file of an area only by joining its tiles | One bake path for every area, whose memory per chunk does not grow with the area; a bake of one file beside it would differ at the area's edge (heights with and without the network beyond, polygons simplified whole or per tile) |
| 2026-11-25 | Layers give whole features; no clipping to the area | A tile's content must depend on its square alone; the tiles cut lines, clip and merge polygons and place buildings and points by their own rules |
| 2026-11-25 | Chunks are balanced runs of the area's tiles, at most `chunk` a side, baked one after the other | Fewer and squarer chunks read less network (computed: a 4 km area as one chunk reads 100 km² of network, as four chunks counted from the origin 256 km²); parallel chunks would multiply the peak |
| 2026-11-26 | `--workers N` bakes chunks in N processes, one by default; results taken in baking order | Measured: 5.8 times faster on the 100 × 100 km Bangkok set with 8 processes, the same bytes; the memory of N chunks is the owner's choice per run |
| 2026-11-26 | The fetch keeps its Morton order and row groups of 16 384 rows | Measured: no copy in Morton or Hilbert order at 16 384, 8 192 or 4 096 rows a group read the 100 × 100 km Bangkok chunks faster (the fetch 34.5 s, the copies 42 to 150 s), though the smallest groups decode 2.6 times fewer rows; every group read costs a call and a filter |
| 2026-11-26 | The running lengths and positions of the height rules are computed for all lines of a chunk at once, lines of one vertex count summed as the rows of one table | Each line's lengths are added in its own order, so the same bits and files as one call per line (one running sum over the chunk minus each line's start would round otherwise); measured: the heights step 29 % shorter in Tokyo and 34 % in Kobe, the whole bake 10 and 11 %; the owner's decision: small gains add up |
| 2026-11-25 | A chunk reads segments over its tiles widened by the margin, every other type over its tiles, and sorts the rows by id | Only the heights need the network beyond the tiles; reading buildings over the margin would read about three times the buildings for nothing (196 against 64 km² for an 8 × 8 chunk, computed); the sort makes the raw order irrelevant |
| 2026-11-25 | Heights are set per chunk on the network widened by the margin, a segment in two chunks set in both | One pass over the whole area grows with the area; heights stored per segment would not make grid tiles of two areas equal; the margin's checks measure that heights are local |
| 2026-11-25 | Raw features accounted by a 64-bit key over the chunks; a whole feature's figures from the first chunk that writes it | A feature read by several chunks counts once; medians and percentiles over the whole set |
| 2026-11-25 | A tile's header holds the settings without `[tiles]` and `[output]` | The margin, the chunk size and the output choice must not change a byte of a tile |
| 2026-11-25 | A set is written through a partial folder and replaces only its city files and the index's city part | A failed bake leaves the set as it was; terrain tiles in the same folder stay |
| 2026-11-25 | Grid tiles of every area share one folder per strip, which refuses another release, settings, layers, edge or tool version, and a tile with other bytes | A strip holds tiles that are the same from every area; a difference is a fault to find, not to hide |
| 2026-11-25 | A side file of sources per tile | The city file holds neither ids nor sources; a join from the tiles alone must recompute the credits and their counts |
| 2026-11-25 | The join holds the whole set in memory and runs one layer after the other | A 10 × 10 km area's single file was 5.65 MB (Tokyo, measured 2026-11-24); the 100 km set is not joined in this change |
| 2026-11-26 | The join goes through disk in three passes, a tile, the waiting pieces and a block at a time; the terrain join a row of blocks at a time | The join's memory grew with the set (the 100 × 100 km Bangkok set was never joined); the order keys reproduce the join in memory, so every file keeps its bytes |
| 2026-11-25 | Polygons are merged across tiles by one union per group of pieces sharing a border stretch, then cleaned with grid-line vertices protected and not simplified again | Pieces only touch along borders and every vertex is a whole unit, so the union adds and moves no vertex; simplifying again could move a polygon up to twice the tolerance from the unsimplified one and make it depend on the tile size beyond the bound |
| 2026-11-25 | A merged polygon or joined line is counted under the first source of its piece of smallest Overture id when the tiles' id files give the ids, else under its first piece in the order of the tiles; the report and notice name the rule | The side files hold no ids, and ids are written only on request; the rule changes the notice's counts only, never the city file |
| 2026-11-25 | Ties of the joined file's order are broken by the first piece in the order of the tiles, not by Overture id | The joined file must not depend on whether the set was baked with `--ids`; for buildings and points the two orders are the same, since features of one box centre lie in one tile whose order breaks ties by id |
| 2026-11-25 | A joined line loses its key only when its key gives one row from the line's start to an own end | A part of a line wholly outside the set cannot be seen in the tiles; a row that does not begin at distance 0 keeps its key and distance |
| 2026-11-25 | After a join in the bake without `keep_tiles`, a grid strip keeps the tiles other areas list | Grid tiles are shared by every area of a strip |
| 2026-11-26 | Python's allocations are traced only with `--trace-memory`; the reports always give the process's memory as the operating system counts it | The tracer slowed Tokyo's bake from 37.8 to 131.5 s and sees Python's allocator only; a flag rather than a setting, as `bake.toml` goes into the notice and the index |
| 2026-11-26 | The two height searches stay on NumPy arrays, and the JSON copies of a segment are parsed row by row | Measured without the tracer: on lists copied from the arrays the eight searches of Tokyo's set took 1.7 to 1.8 s against 1.2 s, as they visit few nodes; one parse per column saved at most 0.2 s of Tokyo's 38 s and raised the peak of a segments bake by about 0.07 GB, the parsed connectors of a chunk held at once |
| 2026-11-28 | A source or dataset the credit tables lack no longer stops a bake: it is credited from the provider's listing or by its name, and none of its data is dropped | The owner's rule: the credit is what the licence or the provider gives; a missing table entry is no reason to bake nothing |
| 2026-11-28 | The bake panel is a page mode of the viewer on a 2D canvas over Natural Earth's GeoJSON, fetched once by the command line | No map service sees the places looked at; GeoJSON needs no reader; the 3D scene stays as it is |
| 2026-11-28 | The ground anchor rule of road and rail lines belongs to the city file format; a cut end off the ground carries, in the header's `cut_anchors`, the distance in centimetres and the offset of the nearest anchor beyond it, and the terrain tile beside it the four grid points around that anchor with their sources and cell | A tile read alone and the loaded tiles' edge drew decks dipping to the ground at the cut; a game reading the files must take the same anchors; header fields are free where absent, so tiles without such a cut end keep their bytes; four points, not one height, give the same height as a loaded neighbour's grid by the same bilinear rule; the cells catch a terrain tile older than its city tile; decimetres left Kobe's steep decks 1.65 cm off |
| 2026-11-28 | The anchors are those of the line the tiles of the output folder hold, completed after the chunks; only the header of a tile is written again when they change, also another bake's tile in a strip | A chunk knows exact heights only on its tiles and 200 m around: anchors from its own network made Tokyo's tiles differ between one chunk and four (43 tiles, 140 cut ends); a limit on the distance kept a tile reproducible but left its worst errors (Tokyo 39.5 m at 5 km); a list beside the tiles would leave a tile unable to draw itself, and anchors from the loaded tiles would change a deck as neighbours load; measured on a model of the seams, a tile alone met its set's bases within 1.0 mm in the six areas |
| 2026-11-28 | A line without any ground anchor in the baked tiles lists its rows with an end of their own in `anchorless_rows`; a point the cut adds where its edge leaves the ground takes ±1 dm | A piece cannot tell alone whether the rest of its line touches the ground (Boston kept 298 vertices up to 8.4 m off without the list); a cut point at 0 between a vertex on the ground and one off it anchored the piece while the joined line, which drops the point, did not (1.43 m in Tokyo) |
| 2026-11-28 | A file without `cut_anchors` or `anchorless_rows` reads as before, its cut ends without an anchor beyond; a set whose tiles hold neither joins without them | Files baked before the fields existed stay readable; only a file holding a field is checked against its cut ends and rows |
| 2026-11-29 | An anchor never stops a bake: points from another area's terrain keep their source, credited; where no terrain is baked they hold the source −1, read as no anchor beyond; every bake ends by bringing the strip's terrain tiles up to date | A neighbour without terrain, or with a source this fetch lacks, is no reason to bake nothing; source 0 is a point the provider has no data for, drawn at 0 m (Kobe's 9 anchors over its port), so terrain not baked needs a mark of its own |
