# Runs, the bake server and the base map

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
- **Checked as a whole first** (`Runner.prepare`): steps, areas (the area checks, in the
  tile mode of the run's settings; no area named twice), the merged settings (the
  libraries' checks, and with a terrain step the rule that the terrain spacing divides the
  tile edge), the options and the output folder. A refusal names its cause, and nothing is
  written.
- **Every step is the command itself** (`Runner.steps_of`): `<python> -m citybake_cli <step>
  <area>` with the run's settings files, the area's folder, the output folder and the
  options, in the repository root, as a child process with its output (standard output and
  error together) appended to the run's log, Python's output unbuffered and in UTF-8. On
  Windows a step runs in a process group of its own, so that Ctrl+C in the server's console
  does not reach it; on other systems in a session of its own. The command line stays the
  only path that bakes: a run and the recorded command give the same files, a step that
  crashes leaves the server running, and a step's memory goes back to the system when it
  ends.
- **The record**, `data/runs/<run>/` (`<UTC date YYYYMMDD>-<UTC time HHMMSS>-<n>`):
  `run.json` (the request, the state, and per step the command as a person types it, its
  arguments, state, start, end, seconds, exit code, the outputs it wrote, the reports it
  wrote and, when it failed, the last 20 lines of its output), `bake.toml`, `fetch.toml` and
  `terrain.toml` as merged, the area files under `areas/<folder>/`, `commands.txt`,
  `log.txt` (each command after a `$ ` line, each end as `[exit <code> after <s> s]`) and
  `reports/<step>/` with copies of every report and fetch manifest the step wrote, taken
  when it ended (a later bake of the area replaces the originals). Outputs and reports are
  the known files of the step's area written since the step started (`Runner._collect`): a
  point-mode bake's output is its `<baked dir>/<key>/set.json`, a grid-mode bake's one entry
  per strip it wrote tiles in, the strip's folder `<baked dir>/grid/<strip>`, and a join's
  the joined files. The panel links a `set.json` with `?file=`, a strip with `?file=` the
  grid's `set.json` and `&strip=<strip>`, each with `&terrain=1` when it has terrain.
  `run.json` is written through a partial file and renamed, so a reader never sees half of
  it.
- **One run at a time**, in the order asked for, by one worker thread; a failed step ends
  its run as failed and the steps after it are skipped. When the server starts, a run its
  records show as waiting or running is marked interrupted (its running step interrupted,
  its waiting steps skipped) and does not start again.
- **Stop** (`Runner.stop`): a waiting run is taken out of the queue; a running one has its
  step's process tree ended (`kill_tree`: `taskkill /PID <pid> /T /F` on Windows; on other
  systems the step's process group gets `SIGKILL`), so that the worker processes of
  `--workers` end too. Workers write no file (the parent writes every tile), so a stop leaves
  at most a step's partial folder, which the next run of that step removes; a stop while a
  point set's tiles are moved into place leaves its `set.json` without the city part the
  bake removed first, which a join and the viewer refuse, saying the set has no city tiles,
  until the area is baked again. When the server exits it stops the running run and every
  waiting one (`Runner.close`).

## The bake server

`citybake serve [--port N] [--bind ADDRESS] [--areas-dir DIR]... [--data-dir DIR]`
(`citybake_cli.serve`) serves the repository root on `127.0.0.1:8000` by default and prints
the viewer's address. The area folders are `areas/` and `data/areas-extra/` unless
`--areas-dir` is given (once per folder); a folder under the data folder is writable, any
other read only. The data folder must lie in the repository root.

- **Files as the standard server serves them.** The handler is Python's
  `SimpleHTTPRequestHandler` with the checks below and the API; outside `/api/` the parent
  class answers, so files, listings and status codes are those of `python -m http.server`
  (a test compares them) and the viewer works the same under both.
- **Loopback only.** Any address that is not a loopback address is refused at start, exit
  code 2. Every request whose `Host` is not `localhost`, `127.0.0.1` or `[::1]` with the
  server's port (or without a port when it is 80) is answered 403 (`refusal`), which keeps
  a page of another site from reaching the server through a name that resolves to the
  loopback address. A request that changes anything (any method but `GET` and `HEAD`) needs
  `Origin` of the server itself and `Content-Type: application/json`, which a page of
  another site cannot send without asking the browser first; the server sends no CORS
  header, so it never agrees. A request body is at most 2 000 000 bytes (413 otherwise).
  Names of areas and presets are lower-case letters, digits and hyphens; writes go under
  the data folder only.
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
  | `POST /api/runs/<run>/stop` | stop a waiting or running run (409 for a run that is neither) |

- **The settings description** (`GET /api/settings`, from `citybake_cli.setting_paths.values`,
  `all_rules` and `citybake_cli.options.description`): per file, every described key under
  its path `<file>.<key>` with its kind, unit, limits and line of help, its value, and
  whether the file gives it (a key left out shows the value the command uses without it);
  the rules that tie keys together; and the options of the five commands with their kinds,
  choices and defaults. The viewer's bake panel builds its form from this answer (see
  [viewer-panel.md](viewer-panel.md)). A setting of the kind `number` (and every number of a
  table of numbers by name) is written as a float into a run's or a preset's file, as the
  shipped files write it, since JSON gives a page's 60.0 as 60.
- **The check** also names the elevation sources of the newest terrain fetch (Mapterhorn's
  sources over the region, or GSI's levels) and those of them the table of elevation
  credits lacks, which the terrain bake credits from the provider's listing. The check reads
  no network: whether a newer Overture release exists is known only when the fetch step
  asks the catalogue.
- **The console** logs every request but the `GET` requests of the API, which the page
  sends while it polls.
- **Ctrl+C** stops the running run (see [Runs](#runs)) and ends the server.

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
  [--data-dir DIR]`** (`citybake_cli.basemap.fetch_basemap`): every file into
  `data/basemap/.<source>-<version>.partial/`, one request at a time with User-Agent
  `citybake/<version>` and nothing else that identifies anyone, a timeout
  (`[requests] timeout_s`, 120 s), a reset connection, HTTP 429 or 5xx retried after the
  pauses of `[retries]` in `fetch.toml` (`type_retries` times), any other answer stopping
  the fetch naming the file. Each file is checked (`check_geojson`) before the folder is
  renamed to `<source>-<version>/`: a GeoJSON feature collection with at least one feature,
  every position a longitude from −180 to 180 and a latitude from −90 to 90, polygons for
  land and lakes, lines for rivers and borders, points with a `name` for places. On any
  error the partial folder is removed, so no folder of that version is left. A folder whose
  manifest lists every file the settings name, with a SHA-256 its file still has
  (`is_complete`), is kept and nothing is sent, unless `--force`.
- **Manifest** (`manifest.json`): source, version, address template, time of the fetch,
  tool, the settings and retry settings, per file its scale, kind, name, address, bytes,
  SHA-256, `ETag`, `Last-Modified` and features, and the run's requests, seconds and
  retries. Version 5.1.2 fetched on this machine: 34 676 536 bytes in 7.1 s, 4 950 458 of
  them at 1:50 million.
- **Through the server**: `GET /api/basemap` names the newest folder (by the manifest's time
  of the fetch) whose manifest is written and whose files have the bytes it lists
  (`newest_basemap`), and per scale (coarse first) the file of each kind, or `null`; a run of
  the single step `fetch-basemap`, with no area, runs the command with the shipped
  `basemap.toml` copied into the run's record (see [Runs](#runs)).
