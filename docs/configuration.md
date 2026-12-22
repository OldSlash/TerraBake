# Configuration and platform

## Configuration

- `Cargo.toml` and `Cargo.lock` (and those of `reader/` and `client/`): the crates, their
  direct dependencies and every crate's exact version.
- `licences.toml`: the allowed licences and the library files the package holds beside the
  crates.
- `bake.toml`: the bake settings, written into every city file's header except `[tiles]`,
  `[output]`, `[run]`, `[extras]` and `[tool]`: `[heights]` (the rules of the segment heights and `reach_m`), `[format]`
  (unit 0.1 m, block edge 2 km, zstd level 1 to 19, 19 by default), `[tolerance_m]` per
  layer (`buildings`, `segments`, `water` and `green` required, `land_use` may be left out,
  2 m), `[buildings]` (minimum area and hole area, floor height, fallback height,
  `[buildings.class_height_m]`), `[segments]` (the road and rail classes to bake, every
  class when a key is left out; `graph`, the road graph, off when left out), `[green]`
  (forest source and land cover level), `[walls]` (tolerance and the height of each kind),
  `[infrastructure]` (`types`, the infrastructure types to bake, none by default, and
  `tolerance_m`, 0.5 m; the shipped file holds it commented out), `[tiles]`, `[output]`,
  `[run]`, `[extras]` and `[tool].source`. `[extras]` holds nine switches, each `false` by default,
  of the optional fields a bake writes into an `.extras.parquet` file beside each city tile
  (`native/extras.rs`): `street_names`, `places`, `roof_shape`, `facade_material`,
  `num_floors`, `building_names`, `speed_limits`, `prohibited_transitions` and
  `operating_status`; a joined city file holds none of them
  ([interim-release.md](interim-release.md)). Read and checked by the baker
  (`validate_settings` of `native/lib.rs`): a key left out takes its default; an unknown key
  in `[tolerance_m]`, `[heights]`, `[walls]`, `[green]`, `[infrastructure]`, `[tiles]`,
  `[output]`, `[run]` or `[extras]` stops the command, naming it, while `[format]`, `[buildings]` and
  `[segments]` pass over unknown keys; an `[extras]` value that is not true or false is
  refused; a class or type name outside the format's tables is refused; `[tiles] margin_m`
  must be at least twice `[heights] reach_m`, since a vertex's height depends on the network
  within twice the reach. The header names `segments.graph` only when it is on and
  `[infrastructure]` only when a type is chosen, so a bake without them keeps its bytes;
  classes left out are written as `"all"`. `[tiles]`: `mode`
  (`point`, tiles counted from the area's anchor, or `grid`, tiles of the world's strips
  of 1°; default `point`), `size_m` (the tile edge, a whole number of coordinate units,
  default 1000), `margin_m` (around a chunk's tiles for the segment network, and around the
  area's tiles for the fetch; 0 or more, default 3000) and `chunk` (tiles per chunk side,
  a whole number above 0, default 8). `[output]`: `join` (also write the joined file,
  default false) and `keep_tiles` (keep the tile set beside the joined file, default
  false; it matters only with `join = true`, since without the join the tiles are the
  bake's only output); with `join`, `[format] block_m` must be a whole number of tile
  edges. Both tables may be left out, and an unknown key in them stops the command, naming
  `tiles.<key>` or `output.<key>`. `[run]`, which may be left out too: `workers` (how many
  chunks a bake takes at once, 1 to 64, default 4; at most one per processor is taken from
  here, and `--workers` goes before it, [bake.md](bake.md)). It goes into no file: the report
  gives the workers a bake took, and another number never makes a tile count as baked with
  other settings. The margin, the chunk size and the output choice go into
  a point set's `set.json` and the report, never into a tile (`header_settings` of
  `native/pipeline.rs` gives the header's form, `report_settings` the report's).
  `citybake fetch` reads the same file (`--bake-settings`) for `[tiles]`, the unit, the
  workers its size warning names and the two fields that need the type `place` (`places`,
  `operating_status` of `[extras]`); its `--margin` replaces `margin_m` for one fetch.
- `fetch.toml`: the settings of the fetch, read by `citybake fetch` (another file
  with `--settings`, which must then exist) and recorded in each manifest, never in a city
  file: `[types]` (`extra`, the types fetched beside those the bake needs, any of
  `building_part`, `connector` and `place`; none by default), `[download]`, `[retries]`
  (`client_attempts`, `type_retries`, `catalog_retries`, `pauses_s`, the last pause repeating
  when there are more retries than pauses) and `[timeouts]` (`catalog_s`, `s3_connect_s`,
  `s3_request_s`; 0 means no limit of our own). `[download]` changes no row and no order:

  | Key | Default | Bounds | What |
  |---|---|---|---|
  | `footers_at_a_time` | 12 | 1 to 64 | footers of source files requested at a time |
  | `groups_at_a_time` | 8 | 1 to 64 | row groups requested at a time |
  | `batch_mib` | 32 | 1 to 1024 | MiB of row groups held at a time, or one larger group |
  | `sort_memory_mb` | 384 | 128 or more | MB of memory of the sort of a type's rows |
  | `sort_memory_retry_mb` | 768 | not below `sort_memory_mb` | MB of its second try, when the first does not fit |
  | `region` | `us-west-2` | lower-case letters, digits, hyphens | region of the bucket an `s3://` source names |

  Every key may be left out, and without the file the defaults hold; a wrong value, named by
  its key, or an unknown key stops the fetch before any network access
  (`fetch_settings` of `native/web.rs`, which also judges a request of the bake panel).
- The description of the settings, for programs (`native/panel_schema.json`): every key of
  `bake.toml`, `fetch.toml` and `terrain.toml` with its place in the file, kind (number, whole number, true or false, one of a
  list, a list of names, a table of numbers by name, text, a list of numbers, the providers),
  unit, bounds, choices, the value the checks use when it is left out, whether the checks
  require it, whether it goes into a file's header, and a line of help; the rules that tie
  keys together with the keys they tie. The options of the five commands that a run can set
  are described the same way. The checks stay the only judges. `native/panel/config.rs`
  names a key across the three
  files by a path with the file in front (`bake.tiles.margin_m`; a name of a table of
  numbers one step further, `bake.buildings.class_height_m.tower`), refuses a path no
  description knows (the checks of `[format]`, `[buildings]` and `[segments]` pass over
  unknown keys) and a value of the wrong kind, applies changes and keys left out to the
  parsed files, and gives every key with its value and whether the file gives it.
- Presets (`native/panel/config.rs`): `data/presets/<name>.toml` holds only what differs
  from the shipped files: keys set under the tables `bake`, `fetch` and `terrain` (their
  paths below the file, a name of a table of numbers a key of that table), `unset`, a list
  of paths of keys left out ("every class" is `bake.segments.road_classes` left out, never
  a list of every class, since the header writes the two differently), and command options
  under `options.<command>`, one given as none left out. A run's settings are the shipped files, then the preset's
  changes, then the run's own, each later one replacing what it names; a key nothing names
  stays as the shipped file has it, given or left out. A preset is checked when it is saved
  and again when a run uses it. Names are lower-case letters, digits and hyphens. Presets
  are under `data/` and never committed.
- `resources/attribution.toml`: the credit of every source dataset of Overture data
  ([reports.md](reports.md)); `resources/terrain_sources.toml`: the credit of every
  elevation source ([terrain.md](terrain.md)). Both are compiled into the baker and are not
  settings: a run cannot change them. `resources/sql/` holds the SQL of the fetch and the
  inspection, compiled in the same way.
- `areas/<name>.toml`: the area files ([data-layout.md](data-layout.md)).
- `terrain.toml`: `[grid]` (spacing 5 m, height unit 0.1 m, block edge 2 km, zstd level),
  `[requests]` (requests at a time, timeout) and `[[providers]]` in order (name, coverage
  boxes, address template, and GSI's levels or Mapterhorn's `min_zoom`, `max_zoom` (the
  finest zoom it serves, 16), the optional `zoom` that sets the zoom to fetch at by hand,
  coverage index and version list; Mapterhorn needs `zoom`, `max_zoom` or both, and the
  fetch chooses the zoom when `zoom` is left out, [terrain.md](terrain.md)). Every other key
  is required and checked before any network access, and an
  unknown key stops the command, naming it. The grid
  goes into each terrain file's header, the whole file into each terrain manifest.
- `basemap.toml`: `[source]` (name, version, address template with `{version}` and
  `{file}`), `[requests]` (timeout) and `[scales.50m]` and `[scales.10m]`, each naming the
  file of the kinds land, lakes, rivers, borders and places. Every key is required, an
  unknown key or scale stops the command before any network access, naming it.
- `world.toml` (`citybake world plan` and `run`, another file with `--world`): `[tiles]`
  (the grid's tile edge), `[cells]` (cell edge in degrees, coast margin), `[land]` (the
  outline's source, version, address template and three files, the property holding a
  country's code, the excluded countries, the timeout), `[pieces]` (the download limit and
  the block sizes), `[run]` (chunks per step, space kept free, raw bytes per byte
  downloaded) and `[estimate]` (bytes per km² of the output, low and high). Every key is
  required, an unknown key stops the command before any network access, naming it
  (`native/world.rs`); [world.md](world.md).

## Platform and running

- A Rust MSVC toolchain with the Visual C++ build tools; Node 24 for the viewer's tests.
- Install: `tools/get-native-deps.ps1` fetches DuckDB and the licence texts of the code
  compiled into it into `.tools/`, from DuckDB's release and source, checked by SHA-256; `. tools/native-env.ps1` sets the build's environment; then
  `cargo build --workspace --locked --release` ([native.md](native.md)).
- The command `citybake` is the program `target/release/citybake.exe` of the build.
