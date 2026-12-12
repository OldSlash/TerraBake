# Packages and library API

The three packages of the distribution, what each may import, the modules in each,
the public functions of the two libraries, and where a new subcommand, layer, field,
output or fetched type goes.

One installable distribution, `citybake`, holds three packages under `src/`. They import
each other in one direction only, `citybake_cli` → `citybake` → `citymap`, which a test
checks by reading the imports of every module.

## `citymap`: the city file format

- Responsibility: the types of the format, the writer, the reader and the canonical dump.
- Inputs and outputs: arrays in memory to bytes, and back.
- Depends on: NumPy and pyarrow (Parquet).
- Must not depend on: `citybake`, `citybake_cli`, Shapely, DuckDB, the network.
- Modules: `schema` (names, layer codes, columns, limits, defaults), `types`
  (`LayerArrays`, `CityFile`, `RowGroupInfo`), `writer` (`CityWriter`, which writes a
  file into a stream one row group at a time, and `city_bytes` and `write_city` over it),
  `footer` (the footer checked and rebuilt before pyarrow reads it, and one key-value entry
  of a footer replaced), `reader` (`read_city`), `dump` (the canonical dump), `errors`
  (`CitymapError`, `CityFileError`),
  and `terrain` (the terrain file: constants, writer, reader and dump; it shares the
  footer checks and raises `CityFileError` for any damage).

## `citybake`: the bake rules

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
  arrays), `blocks` (the block grid, Morton order), `heights` (the heights of road and rail
  vertices from the data's levels and flags by the rules of `[heights]`), `graph` (the road
  graph: nodes on the segments' vertices, their numbers in a file and their identities
  across tiles), `terrain` (grid points sampled from
  elevation tiles through the inverse projection, from their whole indices; per level only
  the elevation tiles the points read are loaded), `settings` (the
  checked values of `bake.toml`, `[tiles]` and `[output]` among them), `timing` (step
  times), `figures` (figure trees that add up over the chunks of a set: counts, sums,
  per-feature values summarised once over the set, exact areas), `pipeline` (the bake of one
  chunk: every layer, the tile rules, each tile's header, credit and side file rows, and each
  raw row's outcome by key), `spans` (rules along a segment as spans: boundary placement),
  `tiles/` (`grid`, `cut`, `clip`, `tiling`: the two tile grids and the rules per layer;
  `seams`: the ground anchors of cut road and rail lines and the anchor beyond every cut end
  off the ground, the headers' `cut_anchors` and `anchorless_rows`; `join`: the tiles of
  one system joined back into one layer each, line pieces by key and distance, polygons
  merged along the tile borders, buildings and points copied, and the joined features put
  into blocks, [join.md](join.md)),
  `layers/` (`base`: what a layer module declares and gives, `RawLayer`, `LayerOutput`;
  one module per layer: `buildings`, `segments`, `water_areas` and `water_lines`, the last
  two sharing their rules in `water`; `green_areas`; `trees`; `walls`; `land_use`;
  `road_points`; `terrain_points`; `infrastructure`; `whole` holds the steps that finish
  lines and polygons whole), `errors`. A
  layer gives whole features: lines simplified, rounded and cleaned whole with their spans
  and heights; polygons repaired and rounded at full detail, unsimplified and unmerged;
  buildings and points finished. It gives, for every raw row, its outcome (not taken, given
  whole, or dropped with a reason), labels for the figures that count rows, and a function
  that gives its figures for any subset of its features. A layer module may read several raw
  types (`RAW_TYPES` with `COLUMNS_BY_TYPE`; the command line concatenates them with a
  `raw_type` column). No layer is switched by the settings but one: `--layers` chooses the
  layers of a bake, and the infrastructure layer is in the default layers only when
  `[infrastructure] types` names a type.

## `citybake_cli`: the command `citybake`

- Responsibility: arguments, configuration files, the fetch, reading raw Parquet, writing
  city files, reports and notices.
- Inputs: the command line, area and bake settings, raw Parquet files. Outputs: files in
  `data/`, messages and an exit code.
- Depends on: `citybake`, `citymap`, DuckDB, pyarrow, the standard library (`argparse`,
  `tomllib`, `urllib`); Shapely and `geographiclib` for the inspection's area and length
  figures.
- Must not depend on: anything that the libraries would need to import back.
- Commands: `--version`, `--help`, `--debug` and these subcommands:
  - `--areas-dir DIR` (default `areas`) and `--data-dir DIR` (default `data`) of the
    commands that read areas or data; `--baked-dir DIR` of `bake`, `join` and
    `bake-terrain` (default `<data-dir>/baked`): the folder every baked file is read from
    and written to; the raw data stays in `<data-dir>/raw`, shared by every output folder.
    Every `data/baked/` below is that folder.
  - `python -m citybake_cli` runs the command line as `citybake` does (`__main__.py`).
  - `citybake bake <area>... | --all [--layers L,...] [--ids] [--settings bake.toml]
    [--trace-memory] [--workers N] [--baked-dir DIR]`: the area's newest fetch, checked against its manifest (every file's SHA-256, every
    column the layers read, and a fetched box that holds the area's tiles widened by the
    margin), baked by tiles, chunk after chunk, into the area's tile set: in point mode
    `data/baked/<area>/` (`tiles/<i>_<j>.city.parquet`, `tiles/<i>_<j>.sources.parquet`,
    with `--ids` `tiles/<i>_<j>.ids.tsv`, and `set.json`, `NOTICE.txt`, `report.json`); in
    grid mode the strip folders `data/baked/grid/<strip>/` with the run's report
    `data/baked/grid/<area>.report.json`, and the grid's one `set.json` and `NOTICE.txt`
    ([data-layout.md](data-layout.md)). No file lists the tiles. With
    `[output] join = true` the bake then joins the set it baked into the area's joined file, as `citybake join`
    does, and the joined report holds the set's report; without `keep_tiles` it then removes
    a point set's city files (tiles, side files, id files, notice, report) and the city part
    of its `set.json`, keeping every other file and part (terrain tiles), and removes a folder
    that is left empty. In grid mode such a bake is refused before reading when the area's
    tiles lie in more than one strip, and it removes no tile, since grid tiles are shared by
    every area of a strip and nothing lists which area a tile belongs to. With `--trace-memory` the
    bake traces Python's allocations (`tracemalloc`) and its report gives their peaks, per
    chunk and for the set; a join in the bake is traced too. The tracer hooks every
    allocation and slows the bake about 3.5 times (Tokyo's set from release `2026-11-18.0`,
    measured on this machine: 131.5 s against 37.8 s); no file but the report depends on
    it. With `--workers N` (default 1) up to N chunks are baked at once in separate
    processes ([bake.md](bake.md)); no file but the report's run figures depends on N.
  - `citybake join <area>... | --all [--ids] [--settings bake.toml] [--terrain-settings
    terrain.toml] [--trace-memory] [--baked-dir DIR] [--areas-dir DIR]`: the tiles of an
    area already baked, from every city tile of its point set (`data/baked/<area>/`) or from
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
    whole number of tile edges; with `--ids`, a tile without its id file. With
    `--trace-memory` the join's report also gives Python's allocation peak.
  - `citybake stats <file>`: the size figures of a city file (the report's `sizes`).
  - `citybake dump <file>`: the canonical dump.
  - `citybake fetch <area>... | --all [--force] [--source DIR] [--catalog URL] [--settings
    fetch.toml] [--bake-settings bake.toml] [--margin M]`: reads the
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
    ([terrain.md](terrain.md)).
  - `citybake bake-terrain <area>... | --all [--settings terrain.toml] [--bake-settings
    bake.toml]`: the area's terrain tiles beside its city tiles, with the terrain notice
    and report and the terrain part of `set.json`; with `[output] join` also the joined
    terrain file ([terrain.md](terrain.md)). `citybake join` joins an area's terrain tiles
    too when its `set.json` has a terrain part (`--terrain-settings terrain.toml` for the
    joined file's blocks).
  - `citybake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings
    fetch.toml] [--data-dir DIR]`: the coarse map of the world for the bake panel into
    `data/basemap/<source>-<version>/` ([bake-server.md](bake-server.md)).
  - `citybake world plan <name> [--box W,S,E,N]... [--country CODE]... [--cells FILE]
    [--tiles FILE] [--skip-tiles FILE] [--release ID] [--force]` and `citybake world run
    <name> [--pieces N] [--keep-raw] [--again] [--workers N] [--baked-dir DIR]`, both with
    `[--world world.toml] [--settings bake.toml] [--data-dir DIR]`: the tiles of the world
    chosen and grouped into pieces, and a plan run piece by piece ([world.md](world.md)).
  - `citybake serve [--port P] [--bind ADDRESS]`: the repository and the bake API
    ([bake-server.md](bake-server.md)).
- Modules: `areas` (area files, their outlines and the tiles of an area), `overture`
  (catalogue, bucket, the ten types), `fetch`, `raw_read` (the rows of a fetched file whose
  box overlaps a region, by row group statistics and then by row, one group at a time,
  sorted by id, with each row's last reading chunk), `figure_store` (the per-feature values
  of a bake's figures in files while the chunks are baked), `warning`
  (the size warning and the chunks it counts), `tile_bake` (the bake of an area by chunks:
  the partial folder, the outcomes, figures, credits and sizes put together over the chunks,
  `set.json`, notice and report, the strip folders), `tile_set` (the files of a set or strip
  and how to read them back: paths, the tiles of a folder, `set.json`, side files of sources,
  id files), `join`
  (the join of a set: finding and checking its tiles, the credits of the joined features
  from the side files, the joined header, report, notice and id file, and the removal of a
  set's city files after a join in the bake), `anchors` (the anchors beyond the cut ends of
  a city file as points and terrain grid cells, for the terrain bake), `bake`
  (the command's entry: the settings, the input checks, the size figures of a file),
  `inspect_data`, `commands` (the subcommand list), `command` (`Command`, the shape of one
  subcommand), `main`, `__main__`, `errors` (`CliError`), `retries` (`fetch.toml` checked,
  and the retry of network drops only), `process_memory` (the process's memory as the
  operating system counts it, [reports.md](reports.md)), `tomlwrite` (the TOML writer,
  [configuration.md](configuration.md)), `terrain_settings`
  (`terrain.toml`), `terrain_fetch`, `pmtiles` (a reader of PMTiles version 3 for
  Mapterhorn's coverage index), `terrain_bake` (terrain tiles by chunks, shared borders,
  the set's terrain part, notice and report) and `terrain_join` (the joined terrain file
  from the tiles, and the removal of terrain tiles after a join), `basemap` (the base map's
  settings, fetch, checks and newest folder), `world` (`world.toml`, the world outline,
  cells, the release's footers, the plan's tiles and pieces, the run of a plan,
  [world.md](world.md)), `options`, `setting_paths`, `presets`,
  `runs` and `serve` (the bake server); the SQL of the fetch (one
  file per type, `fetch_<type>.sql`, and the place key's macros, `place_key.sql`) and of the
  inspection (`inspect.sql`) lives in `citybake_cli/sql/`.

## Library API

- `citymap.CitymapError`, `citybake.CitybakeError`: the base class of every error each
  library raises on purpose.
- `citymap.__version__`, `citybake.__version__`: the version of the distribution.
- `citybake_cli.main.main(argv, commands)`: runs the command line and returns the exit
  code; `commands` replaces the list of subcommands, which tests use.
- `citybake_cli.main.Command` (defined in `citybake_cli.command`): one subcommand, with
  its name, help, argument setup and run function.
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
  `citymap.writer.rewrite_header(data, changes)` sets header fields of a written file and
  writes only its footer again ([city-file.md](city-file.md)).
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
