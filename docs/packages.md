# Crates and library API

The crates of the repository, what each may depend on, the modules in each, their public
functions, and where a new command, layer, field, output or fetched type goes.

The root crate `terrabake-native` builds the program `terrabake` and the plugin
`terrabake_native.dll`; `devkit/` is the developer kit of the same workspace; `reader/`
(`terrabake-reader`), `client/` (`terrabake-client`) and `glb/` (`terrabake-glb`) are crates of
their own, with their own lock files and build folders. The baker and the GLB export depend on
the reader, never the reverse; the client depends on the baker; nothing depends on `devkit` or
on the GLB export.

## `terrabake-reader`: the city file format, read

- Responsibility: the layouts of the city and terrain files, their checks, and the reads of
  a whole file, of chosen layers, of the companion files and of a published snapshot.
- Depends on: the Parquet and Arrow crates, `serde_json`; no geometry crate or DuckDB.
- Must not depend on: the baker, the network.
- Modules: `codec` (the Parquet envelope of both file kinds shared with the baker: header,
  footer and row group checks, the row decoder, `place` naming a row group in a message),
  `select` (the read of a file or of bytes: the framing read once, only verified row groups
  handed to Parquet), `extras` (the companion files of optional fields), `snapshot` (a
  published directory pinned by its manifest), `jobs` (the bounded asynchronous jobs of the
  C interface), `abi` (the C interface of `terrabake_reader.dll`,
  [terrabake_reader.h](../reader/terrabake_reader.h)).
- Public functions: `read_file(path, mask, cancel)`, `read_memory(bytes, mask, cancel)`,
  `verify_file`, `verify_open_file`, `verify_city(bytes)` (a `Selection` of the layers in
  `mask`, `ALL` for every layer); `extras::file`, `extras::memory`, `extras::verify_file`;
  `snapshot::pin(root, id)`, `snapshot::validate_id`; `layer_name(code)` and `LAYERS`.

## `terrabake-native`: the bake and the program `terrabake`

- Responsibility: fetch, inspection, the bake of tiles, the join, the terrain, the world
  plans, publication, the dump and size figures, the local server with its panel; the
  program's command line and the plugin's C interface.
- Depends on: `terrabake-reader`; the crates `geo` and `i_overlay` (the geometry),
  DuckDB (the fetch, through its C interface), the `parquet` crate (the writer), the Rust
  crates of `Cargo.toml`. The browser build has no DuckDB and none of the crates of the
  network, the server and the file locks, which `Cargo.toml` lists for the other targets alone;
  it takes `arrow-select`, which the tests take too.
- Modules, by step:
  - shared: `model` (rows, parts and roads, the credit table `CREDITS` read from
    `resources/attribution.toml`, the class table), `codec` (the writer's side of the file
    envelope), `canonical` (the JSON form of headers, sets and reports), `math` (the
    project's own transcendental functions), `grid` (the tile grids of point and grid mode,
    their transverse Mercator, the cut of coordinates into tiles, the tiles of an outline),
    `settings` (the values and checks of `bake.toml`, `terrain.toml` and `fetch.toml`),
    `areas` (area files and their outlines), `notice` (credit lines and notice files),
    `workers` (a step's work shared among threads, its results and its first error in the order
    of the items), `arrow_writer` (the Parquet writer, on the `parquet` crate's `ArrowWriter`), `planar` (shapes read from WKB and
    GeoJSON, their validity, repair, and the overlays: in integers on the unit grid, in
    floating point elsewhere);
  - fetch and inspection: `acquire` (the Overture catalogue, the choice of source files by
    its boxes and the ten types a fetch can take, with the SQL of `resources/sql/`), `db` (the DuckDB adapter, and
    `Statements`, which runs a type's SQL over the work file), `web` (HTTP retries
    and the publication of a complete download folder, with the request itself in
    `web/request`, the base map in `web/basemap` and the list of towns in `web/towns`), `towns` (that
    list checked, read and searched), `analysis` (the
    inspection, the canonical dump and the size figures), `figures` (the inspection's
    measures);
  - bake: `raw` (the fetched rows a chunk reads, and each layer's rules of what it takes
    and drops), `geometry` (decode, densify, project, simplify, round, clean and validate,
    polygons repaired and merged), `network` (spans, heights of road and rail vertices, the
    road graph), `lines` (lines cut at tile borders, line pieces, ground anchors and seams),
    `extras` (the optional fields joined to the written rows), `pipeline` (the bake of an
    area chunk after chunk: the partial folder, the tiles' headers, `set.json`, the strip folders),
    `estimate` (the size warning: the memory and the time of a bake by its chunks and
    workers), `verify` (the check of the written tiles at a chosen depth, for a bake and a
    publication), `report` (the figures of a set and its report);
  - after the bake: `join` (the tiles of a set or strip joined into one file),
    `elevation` (the elevation providers, the PMTiles index, the terrain fetch),
    `terrain` (terrain tiles sampled from the elevation tiles: `decode` for the pixels of an
    elevation tile, `sample` for the height of a point, `sources` for the open fetch and the
    credits, `raster` for a file's grid of points, `bake`, `notice`, and `join` for the points
    around anchors and the joined file),
    `world` and `world/regions` (world plans and their runs by pieces), `publish` (a
    published snapshot of a selection);
  - `refusal` (why a request or a setting is refused: a cause with its values for the API, a sentence for
    the command line);
  - front ends: `panel` (the local server, the static files and the bake API: `config`
    for the settings description and presets, `jobs` for the runs, `preview` for the check
    of a run, `world_grid` for the world selection), `ffi` (the C interface of the plugin,
    [terrabake.h](../native/terrabake.h));
  - the browser build ([browser-bake.md](browser-bake.md)): `browser` (the page's functions, the
    commands offered, a file read through one handle, the caller's thread in the place of a
    pool; in the module with threads `browser::threads`, the helpers and the files read and written for
    them, and `browser/memory`, the allocator), `web/page` (a request through the page, in the place of `web/request`) and `ordered`
    (`Statements` without DuckDB, also compiled for the tests, which compare both). It has no
    `db`, `figures`, `panel`, `world`, `publish`, `ffi`, base map, towns or inspection.
- Public functions: `Args` (the command line, parsed with `clap`) and
  `run(args, cancel) -> Result<Vec<u8>>` (one command run in the calling process, its
  standard output returned); `read_city(bytes)` (the header and the rows of a city file);
  `DesktopPanel` (the panel inside the desktop client); the exports `tb_start`, `tb_poll`,
  `tb_size`, `tb_copy`, `tb_release` and `tb_cancel` of the plugin; and, for the developer
  kit only, the module `dev` (the canonical JSON, the file envelope, the elevation choice,
  the grids, seams and math functions).
- Commands of `terrabake`: `--version`, `--help`, `--debug` and these subcommands. Each lists
  every flag it reads and refuses any other as a usage error, exit code 2, before it reads or
  writes anything (`READS` and `Args::read` of `native/lib.rs`), in the plugin and in a run of
  the bake panel too:
  - `--areas-dir DIR` (default `areas`) and `--data-dir DIR` (default `data`) of the
    commands that read areas or data; `--baked-dir DIR` of `bake`, `join`, `bake-terrain`,
    `publish` and `world run` (default `<data-dir>/baked`, of a world plan
    `<data-dir>/world/baked`): the folder every baked file is read from and written to; the
    raw data stays in `<data-dir>/raw`, shared by every output folder. Every `data/baked/`
    below is that folder.
  - `terrabake bake <area>... | --all [--release VERSION] [--layers L,...] [--ids]
    [--settings bake.toml] [--verify full|fast|crc] [--trace-memory] [--workers N]
    [--baked-dir DIR] [--areas-dir DIR] [--data-dir DIR]`: the area's newest fetch, or that
    of `--release`, checked
    against its manifest (every file's SHA-256, every column the layers read, and a fetched
    box that holds the area's tiles widened by the margin), baked by tiles, chunk after
    chunk, into the area's tile set: in point mode `data/baked/<area>/`
    (`tiles/<i>_<j>.city.parquet`, `tiles/<i>_<j>.sources.parquet`, with `--ids`
    `tiles/<i>_<j>.ids.tsv`, and `set.json`, `NOTICE.txt`, `report.json`); in grid mode the
    strip folders `data/baked/grid/<strip>/` with the run's report
    `data/baked/grid/<area>.report.json`, and the grid's one `set.json` and `NOTICE.txt`
    ([data-layout.md](data-layout.md)). No file lists the tiles. With `[output] join = true`
    the bake then joins the set it baked into the area's joined file, as `terrabake join`
    does, and the joined report holds the set's report; without `keep_tiles` it then removes
    a point set's city files (tiles, side files, id files, notice, report) and the city part
    of its `set.json`, keeping every other file and part (terrain tiles), and removes a
    folder that is left empty. In grid mode such a bake is refused before reading when the
    area's tiles lie in more than one strip, and it removes no tile, since grid tiles are
    shared by every area of a strip and nothing lists which area a tile belongs to. `--verify`
    (default `full`) is the depth of the check of the written tiles
    ([interim-release.md](interim-release.md)). With
    `--trace-memory` the report also gives the process's peak working set. One chunk is
    baked at a time, its work shared among N threads ([bake.md](bake.md)), N being `--workers`, else
    `[run] workers` of the settings, else 8, the last two at most one per processor; no file but the report's run
    figures depends on N. The size warning goes to standard error first
    ([reports.md](reports.md)).
  - `terrabake enhance <file>... [--out DIR] [--force] [--workers N]`: joined city files whose data are not enhanced, of version 0 or 1, enhanced as a join
    does it (`native/enhance.rs`), each written under its own name into `DIR`, `enhanced` beside it without the flag, with copies of its
    terrain, notices and reports. The file given stays; the fetched data and the tiles are not needed. An id file is not copied, for trees may be
    left out and stand in another order. Refused: a tile by itself, a map that is enhanced, one that is there already without `--force`, and the folder of
    the map itself. Boston takes 4 s.
  - `terrabake enhance <folder of a set>... [--out DIR] [--force] [--workers N]`: every tile of a point set or of the grid, written with its `set.json` into
    `DIR/<name>`, `enhanced/<name>` beside the set without the flag. The set stays, for joins and later bakes need its tiles as the data stand. The pieces of a
    line are joined, corrected as a whole and given their share (`native/pieces.rs`), so that they meet at the border of two tiles. A set up to 14 km wide is
    done at once, a larger one in windows of 8 km, each with the tiles 3 km around it: a chain of streets longer than that can still
    get another place in the next window (in 100 km of Bangkok 4 of the 11 913 cuts at such borders, by up to 1 m). That set of 10 000 tiles takes 136 s, one of 100 tiles some 2 s. Terrain tiles and notices are copied, the side files of ids and sources are
    not. `set.json` gets `data_enhancement: true`.
  - `terrabake join <area>... | --all [--ids] [--settings bake.toml] [--terrain-settings
    terrain.toml] [--trace-memory] [--baked-dir DIR] [--areas-dir DIR] [--data-dir DIR]`:
    the tiles of an area already baked, from every city tile of its point set (`data/baked/<area>/`) or from
    the tiles of its outline in its grid strip (`data/baked/grid/<strip>/`, by `[tiles]
    mode` of the settings; the outline comes from the area file in `--areas-dir`, which a
    grid join needs, else from the outline its latest fetch recorded), joined into
    `data/baked/<area>.city.parquet` with `<area>.NOTICE.txt`, `<area>.report.json` and,
    with `--ids`, `<area>.ids.tsv` ([join.md](join.md)). It changes no tile. Refused
    before anything is written, naming the area and the cause: no set, or a point set whose
    `set.json` has no city part (bake it again); grid tiles in more than one strip; a tile of
    the outline that is missing; a set of another tool version; a tile or side file that is
    missing or damaged; a tile header naming another tile, system, release or tile header
    settings than the set (a grid area's: than its first tile); a block edge that is not a
    whole number of tile edges; with `--ids`, a tile without its id file.
  - `terrabake stats <file>`: the size figures of a city file (the report's `sizes`).
  - `terrabake dump <file>`: the canonical dump. `terrabake load <file>`: the file decoded
    whole, its bytes written out.
  - `terrabake fetch <area>... | --all [--release VERSION] [--source PATH_OR_URL] [--catalog
    URL] [--force] [--size-only] [--settings fetch.toml] [--bake-settings bake.toml] [--margin M]
    [--workers N] [--areas-dir DIR] [--data-dir DIR]`: reads the current release id from
    Overture's STAC catalogue (`--catalog`, by default Overture's; `latest`) unless
    `--release` names one, then fetches the seven types the bake reads (building, segment,
    water, land, land_cover, land_use, infrastructure), `place` when `--bake-settings` turns
    `places` or `operating_status` on, and those `[types] extra` of `--settings` names, for
    the areas, with DuckDB on `--workers` threads (default 1), from `--source` (Overture's S3
    bucket by default, or a local folder in the release layout), into
    `data/raw/<area>/<release>/`; the size warning of each area's bake goes to standard error
    before the first request;
    `--force` fetches every type again, over a complete fetch of the same release too; without
    it a fetch goes on from the types a broken one finished; `--size-only` fetches nothing and
    prints the bytes and row groups of each type instead. From a remote source
    it reads the footers of the files near the areas only, by the boxes of the type's
    collection beside `--catalog` ([fetch.md](fetch.md)).
  - `terrabake inspect <area>... | --all [--workers N] [--areas-dir DIR] [--data-dir DIR]`:
    runs the inspection over the newest complete fetch of each area, with DuckDB on
    `--workers` threads (default 1), and writes `inspection.json` next to its manifest;
    `--areas-dir` gives the areas of `--all`.
  - `terrabake fetch-terrain <area>... | --all [--force] [--settings terrain.toml]
    [--fetch-settings fetch.toml] [--bake-settings bake.toml] [--areas-dir DIR]
    [--data-dir DIR]`: the elevation tiles over
    each area's fetched region (its tiles by `[tiles]` of `bake.toml`), from the first
    provider of `terrain.toml` whose boxes hold it, into `data/raw/<area>/terrain/<date>/`
    ([terrain.md](terrain.md)).
  - `terrabake bake-terrain <area>... | --all [--settings terrain.toml] [--bake-settings
    bake.toml] [--workers N] [--baked-dir DIR] [--areas-dir DIR] [--data-dir DIR]`: the
    area's terrain tiles beside its city tiles, sampled, encoded and written on `--workers`
    threads (default 6, at most one per processor), with the terrain notice and report and the terrain part of `set.json`; with `[output] join` also the joined
    terrain file ([terrain.md](terrain.md)). `terrabake join` joins an area's terrain tiles
    too when its `set.json` has a terrain part (`--terrain-settings terrain.toml` for the
    joined file's blocks).
  - `terrabake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings
    fetch.toml] [--data-dir DIR]`: the coarse map of the world for the bake panel into
    `data/basemap/<source>-<version>/` ([bake-server.md](bake-server.md)).
  - `terrabake fetch-towns [--force] [--settings towns.toml] [--fetch-settings fetch.toml]
    [--data-dir DIR]`: the list in which the bake panel finds a town by its name into
    `data/towns/<source>/` ([bake-server.md](bake-server.md#towns)).
  - `terrabake world plan <name> [--box W,S,E,N]... [--country CODE]... [--cells FILE]
    [--tiles FILE] [--skip-tiles FILE] [--release ID] [--source PATH_OR_URL] [--catalog URL]
    [--world world.toml] [--settings bake.toml] [--fetch-settings fetch.toml] [--force]
    [--data-dir DIR]`: the tiles of the world chosen and grouped into pieces.
    `terrabake world run <name> [--pieces N] [--keep-raw] [--again] [--recheck] [--workers N]
    [--verify full|fast|crc] [--fetch-settings fetch.toml] [--margin M] [--force]
    [--layers L,...] [--ids] [--trace-memory] [--baked-dir DIR] [--data-dir DIR]`: a plan
    run piece by piece, the world and bake settings, the release and its source taken from
    the plan ([world.md](world.md)).
  - `terrabake publish <root> <id> (--area NAME | --plan NAME) [--baked-dir DIR] [--settings
    bake.toml] [--areas-dir DIR] [--data-dir DIR] [--verify full|fast|crc] [--workers N]
    [--skip-credit-check]`: a published snapshot of a selection
    ([game-map-data.md](game-map-data.md)): an area's tiles, baked with the `--settings` and
    `--areas-dir` of its bake, or a world plan's, with the settings saved under
    `<data-dir>/world/plans` (a plan refuses `--settings` and `--areas-dir`); `--verify`
    (default `full`) the depth of the check of each staged tile, `--workers` (default 4) the
    tiles checked at a time, and `--skip-credit-check` leaves out the detailed comparison of
    sources and notices. It refuses an `<id>` that exists.
  - `terrabake serve [--port P] [--bind ADDRESS] [--areas-dir DIR]... [--data-dir DIR]`: the
    repository and the bake API ([bake-server.md](bake-server.md)).

## `terrabake-devkit`: the developer kit

- Responsibility: the synthetic inputs of the tests (Overture releases, elevation tiles,
  world outlines, the committed fixtures of `testdata/`), the bake cases and their recorded
  outputs, the integration tests, and the developer program `terrabake-dev`; never packaged.
- Modules: `release` (synthetic Overture releases), `elevation` (synthetic elevation tiles
  and their server), `world` (the synthetic Natural Earth outline), `towns` (a list of three towns), `golden`, `handmade`,
  `citymap` and `files` (the committed fixtures), `cases`, `case`, `edits`, `runner`,
  `expected` and `situations` (the bake cases, their steps and recorded outputs), `server`
  (a local HTTP server for the fetch tests), `ordered`, and `tools` (`seams`, `compare`,
  `views`, `mask`, [native.md](native.md)).

## `terrabake-client`: the desktop client

The window of `TerraBake.exe` around the panel of the baker ([native.md](native.md)).

## `terrabake-glb`: the GLB export

The baker uses its library too, for the corrections of the data (`corrections`), which are worked out from the same net of lines as the export
draws; the parts `street_widths`, `openings::Corrected` and `road_room::fitted` serve the bake alone.

- Responsibility: a city file and its terrain file made into a GLB that shows what the viewer's
  plain look shows ([glb.md](glb.md)); the program `terrabake-glb` and the library
  `terrabake_glb.dll`.
- Depends on: `terrabake-reader`, the Arrow crate `arrow-array` for the terrain file's columns,
  `serde_json`; no DuckDB, no network, no thread pool. It takes in one source file of the baker by
  its path, `native/math.rs`, for the longitude and latitude of the map's middle.
- Must not depend on: the crate of the baker, the viewer. The widths, heights and colours of the plain look
  stand in both the viewer and this crate; a test holds the two equal.
- Modules: `city` (both files read and checked against each other, places counted from the middle
  of the map), `drape` (the height of the ground), `rules` (the plain look's widths, heights,
  colours and drawing order), `outline` (an outline cut into triangles), `ground` (the one ground
  surface, cut in the drawing order), `lines` (roads and rail as ribbons), `decks` (bridges,
  ramps, piers, trenches, portals), `buildings`, `walls`, `structures`, `trees` (what stands),
  `mesh` (triangles by 2 000 m square or by visible feature), `meta` (counts, place, credits,
  notices), `write` (the GLB), `jobs` and `abi` (the C interface of `terrabake_glb.dll`,
  [terrabake_glb.h](../glb/terrabake_glb.h)).
- Public functions: `export(city, terrain, options, cancel)` gives an `Export` (the bytes, the
  report, the notices); `Options` (`small`, `trees`, `editable`, `style`, `source`, `threads`) and `Cancel`.

## Extension points

- **A subcommand:** its name in the `command` values of `Args`, its arm in `run`, and its
  help in `after_help`.
- **A layer:** its code in `LAYERS` of the reader, its rules in `raw` and `geometry`, its
  columns in the reader's and the writer's codec and in `viewer/reader.js`, its codes in the
  format spec, and a golden file with a hand-written dump.
- **A field of a layer:** a column in the writer's codec, declared in both readers and the
  spec; older readers skip it.
- **An output:** written by `pipeline` next to the city file.
- **A raw column the bake reads:** its name in `columns` of `raw` or `extras`; the browser
  build's fetch takes its columns from there, and the tests of `ordered` need it in their
  synthetic files.
- **A fetched type:** an entry in `TYPES` of `acquire` and its
  `resources/sql/fetch_<type>.sql`; for a type fetched only on request also its name in
  `OPTIONAL` and in the choices of `fetch.types.extra` in `native/panel_schema.json`. A type
  added later means fetching every type of the area again, from the release current then, so
  that all layers come from one release.
