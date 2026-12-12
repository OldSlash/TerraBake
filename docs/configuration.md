# Configuration and platform

## Configuration

- `pyproject.toml`: the distribution, its pinned direct dependencies, and the settings of
  ruff, pyright and pytest.
- `requirements-lock.txt`: every installed package with its exact version, written by
  `pip freeze --exclude-editable`.
- `licences.toml`: the licence of every package and of the components bundled inside them.
- `bake.toml`: the bake settings, written into every city file's header except `[tiles]`
  and `[output]`: `[heights]` (the rules of the segment heights and `reach_m`), `[format]`
  (unit 0.1 m, block edge 2 km, zstd level 1 to 19, 19 by default), `[tolerance_m]` per
  layer (`buildings`, `segments`, `water` and `green` required, `land_use` may be left out,
  2 m), `[buildings]` (minimum area and hole area, floor height, fallback height,
  `[buildings.class_height_m]`), `[segments]` (the road and rail classes to bake, every
  class when a key is left out; `graph`, the road graph, off when left out), `[green]`
  (forest source and land cover level), `[walls]` (tolerance and the height of each kind),
  `[infrastructure]` (`types`, the infrastructure types to bake, none by default, and
  `tolerance_m`, 0.5 m; the shipped file holds it commented out), `[tiles]`, `[output]`
  and `[tool].source`. Read by `citybake.settings.BakeSettings.from_mapping`: a key left
  out takes its default; an unknown key in `[tolerance_m]`, `[heights]`, `[walls]`,
  `[green]`, `[infrastructure]`, `[tiles]` or `[output]` stops the command, naming it, while
  `[format]`, `[buildings]` and `[segments]` pass over unknown keys; a class or type name
  outside the format's tables is refused; `[tiles] margin_m` must be at least twice
  `[heights] reach_m` (`check_reach`), since a vertex's height depends on the network within
  twice the reach. The header names `segments.graph` only when it is on and
  `[infrastructure]` only when a type is chosen, so a bake without them keeps its bytes;
  classes left out are written as `"all"`. `[tiles]`: `mode`
  (`point`, tiles counted from the area's anchor, or `grid`, tiles of the world's strips
  of 1°; default `point`), `size_m` (the tile edge, a whole number of coordinate units,
  default 1000), `margin_m` (around a chunk's tiles for the segment network, and around the
  area's tiles for the fetch; 0 or more, default 3000) and `chunk` (tiles per chunk side,
  a whole number above 0, default 8). `[output]`: `join` (also write the joined file,
  default false) and `keep_tiles` (keep the tile set beside the joined file, default
  false); with `join`, `[format] block_m` must be a whole number of tile edges. Both tables
  may be left out, and an unknown key in them stops the command, naming `tiles.<key>` or
  `output.<key>`. The margin, the chunk size and the output choice go into a point set's
  `set.json` and the report, never into a tile (`BakeSettings.header_dict()` is the header's form,
  `as_dict()` the full one). Starting values, revisited from pictures. The library checks
  them. `citybake fetch` reads the same file (`--bake-settings`) for `[tiles]` and the unit;
  its `--margin` replaces `margin_m` for one fetch.
- `fetch.toml`: the retry settings of the fetch, read by `citybake fetch` (another file
  with `--settings`, which must then exist) and recorded in each manifest, never in a city
  file: `[retries]` (`client_attempts`, `type_retries`, `catalog_retries`, `pauses_s`, the
  last pause repeating when there are more retries than pauses) and `[timeouts]`
  (`catalog_s`, `s3_connect_s`, `s3_request_s`; 0 means no limit of our own). Every key may be left out, and without the file the defaults hold; a wrong value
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
- `src/citybake_cli/attribution.toml`: the credit of every source dataset of Overture data
  ([reports.md](reports.md)); `src/citybake_cli/terrain_sources.toml`: the credit of every
  elevation source ([terrain.md](terrain.md)). Both ship inside the package and are not
  settings: a run cannot change them.
- `areas/<name>.toml`: the area files ([data-layout.md](data-layout.md)).
- `terrain.toml`: `[grid]` (spacing 5 m, height unit 0.1 m, block edge 2 km, zstd level),
  `[requests]` (requests at a time, timeout) and `[[providers]]` in order (name, coverage
  boxes, address template, and GSI's levels or Mapterhorn's `min_zoom`, `max_zoom` (the
  finest zoom it serves, 16), the optional `zoom` that sets the zoom to fetch at by hand,
  coverage index and version list; Mapterhorn needs `zoom`, `max_zoom` or both, and the
  fetch chooses the zoom when `zoom` is left out, [terrain.md](terrain.md)). Every other key
  is required and checked before any network access, and an
  unknown key stops the command, naming it (`citybake_cli.terrain_settings`). The grid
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
  (`citybake_cli.world`); [world.md](world.md).

## Platform and running

- Python 3.14 in a virtual environment `.venv/` in the repository root; Node 24 for
  pyright, installed with npm into `.tools/pyright/`.
- Install: `pip install -r requirements-lock.txt`, then `pip install --no-deps -e .`.
  setuptools builds the project in pip's temporary build environment and is not installed
  into `.venv/`.
- The command `citybake` is a console script of the distribution.
