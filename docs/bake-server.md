# Runs, the bake server, the base map and the towns

## Runs

`native/panel/jobs.rs` runs the five steps for chosen areas and settings, for the bake server.

- **A run** names its areas, each by its area folder and key (folders of the server's list,
  so areas of `areas/` and of `data/areas-extra/` go in one run); its steps, any of fetch,
  fetch-terrain, bake, bake-terrain and join, always in that order, each step for every area
  before the next step; a preset or none; changes and keys left out on top of it; command
  options; and an output folder under the data folder (`data/baked/` by default). The
  base map's fetch is a run of its own: the single step `fetch-basemap` with no area, its
  record holding the shipped `basemap.toml` beside the three settings files and its
  output the base map's folder; any other step or an area beside it is refused. So is the fetch
  of the towns, `fetch-towns` with `towns.toml` (`ALONE` of `native/panel.rs`).
- **Checked as a whole first** (`prepare` of `native/panel/preview.rs`): steps, areas (the area checks, in the
  tile mode of the run's settings; no area named twice), the merged settings (the
  libraries' checks, and with a terrain step the rule that the terrain spacing divides the
  tile edge), the options and the output folder. A refusal names its cause, and nothing is
  written.
- **Every step is the command itself**: `terrabake <step> <area>` with the run's settings
  files, the area's folder, the output folder and the options, parsed and run by the same
  function as the command line (`run` of `native/lib.rs`), in the server's own process, one
  step at a time, its messages appended to the run's log; a stop cancels it through the
  cancellation flag that function checks. The command line stays the only path that bakes:
  a run and the recorded command give the same files.
- **The record**, `data/runs/<run>/` (`<UTC date YYYYMMDD>-<UTC time HHMMSS>-<n>`):
  `run.json` (the request, the state, and per step the command as a person types it, its
  arguments, state, start, end, seconds, exit code, the outputs it wrote, the reports it
  wrote and, when it failed, the last 20 lines of its output), `bake.toml`, `fetch.toml` and
  `terrain.toml` as merged, the area files under `areas/<folder>/`, `commands.txt`,
  `log.txt` (each command after a `$ ` line, each end as `[exit <code> after <s> s]`) and
  `reports/<step>/` with copies of every report and fetch manifest the step wrote, taken
  when it ended (a later bake of the area replaces the originals). Outputs and reports are
  the known files of the step's area written since the step started (`collect` of
  `native/panel/jobs.rs`): a point-mode bake's output is its `<baked dir>/<key>/set.json`, a
  grid-mode bake's one entry per strip folder `<baked dir>/grid/<strip>` (every strip folder
  of the grid once the step wrote its report there), and a join's the joined files. The panel links a `set.json` with `?file=`, a strip with `?file=` the
  grid's `set.json` and `&strip=<strip>`, each with `&terrain=1` when it has terrain.
  `run.json` is written through a partial file and renamed, so a reader never sees half of
  it.
- **One run at a time**, in the order asked for, by one worker thread; a failed step ends
  its run as failed and the steps after it are skipped. When the server starts, a run its
  records show as waiting or running is marked interrupted (its running step interrupted,
  its waiting steps skipped) and does not start again.
- **Stop** (`Queue::stop` of `native/panel/jobs.rs`): a stop is cooperative cancellation in
  the server's process; no process is started for a step, and none is ended. A waiting run
  is marked stopped and its steps are skipped; a running one has its cancellation flag set,
  which its step checks as it works (between chunks, batches and terrain rows, and while it
  waits on the network; the threads of `--workers` are threads of the same process), so the
  step ends at its next check, removes its partial folder and lock as any cancelled command
  does ([native.md](native.md); a fetch keeps its finished types for the next one), and the run
  ends as stopped. The stop answers the run's
  state at once; the worker sets the final one, so the panel polls until the run ends. A step
  already moving its files into place finishes the move. When the server's own work is
  cancelled (the desktop client's window closed, the C ABI's `tb_cancel` of a `serve` job),
  it sets the flag of the running run and of every waiting one (`Queue::stop_all`) and waits
  for its worker.

## The bake server

`terrabake serve [--port N] [--bind ADDRESS] [--areas-dir DIR]... [--data-dir DIR]`
(`native/panel.rs`) serves the repository root on `127.0.0.1:8000` by default and prints
the viewer's address. The area folders are `areas/` and `data/areas-extra/` unless
`--areas-dir` is given (once per folder); a folder under the data folder is writable, any
other read only. The data folder must lie in the repository root.

- **Files as a static file server serves them.** Outside `/api/` the server answers with
  the files, folder listings (one link per entry) and status codes of a static file server,
  with the checks below, so the viewer works the same under any static file server.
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
- **The API**, all JSON. A refusal answers 400 or above with a `code`, its `values` and, when it
  concerns settings, their `paths`, and with no sentence: the page words it in its language. For a margin
  too small: `{"code": "margin", "values": {"margin": 2000, "reach": 1400, "held": 200}, "paths": […]}`.
  The codes stand in `native/refusal.rs`, with the names of their values also in
  `testdata/viewer/refusals.json`. `request` is a request that no page of the project sends; `internal`
  is what the system or a library refused, with its own words as `reason`. An area, a preset or a terrain
  fetch that cannot be used holds the same object as its `error`. The command line and the console
  give each refusal as an English sentence. What is there:

  | Method and path | What it does |
  |---|---|
  | `GET /api/info` | tool and version, data folder, area folders and which are writable, shipped settings files (`basemap.toml` and `towns.toml` among them), the five steps and the two that run alone |
  | `GET /api/basemap` | the newest complete base map and the file of each kind at each scale, coarse first, or `null`; the shipped base map settings |
  | `GET /api/towns`, `?name=<text>&countries=<GB,US>` | whether there is a list of [towns](#towns), its source, licence and time; with a name up to eight towns, in all countries or in those given |
  | `GET /api/settings` | every key of the three files with its description, value and whether the file gives it; the rules; the command options |
  | `GET`/`PUT /api/viewer` | what the viewer keeps on this computer, `{"language": "ko"}` in `viewer.json` of the data folder; `null` while nothing is kept or the file cannot be read; a short code of letters, digits and hyphens is taken, whether the viewer has the language or not |
  | `GET /api/areas`, `GET`/`PUT`/`DELETE /api/areas/<folder>/<key>` | area files (`<folder>` the folder's place in the list); a written area is checked by the area checks and read back to the same area |
  | `GET /api/presets`, `GET`/`PUT`/`DELETE /api/presets/<name>` | presets, a saved one checked against the shipped files |
  | `POST /api/check` | a run checked, not started: per area (from its file, or given inline and not written) the outline, the tiles' squares and the fetch region in degrees through the inverse of the tiles' system, tiles, chunks, the figures of the size warning (`expected`: the workers, the memory at the peak, the seconds, the distortion and how far from the central meridian it holds), whether the join loses the extras (`extras_lost`), whether the newest fetch and terrain fetch cover it and which they are, and the outputs the run would replace |
  | `POST /api/runs`, `GET /api/runs`, `GET /api/runs/<run>` | start a run, list the runs newest first, one run's record |
  | `GET /api/runs/<run>/log?from=N` | the run's output from byte N, cut at a whole UTF-8 character, and the next offset |
  | `POST /api/runs/<run>/stop` | stop a waiting or running run (409 for a run that is neither) |

- **The settings description** (`GET /api/settings`, from `native/panel/config.rs` and
  `native/panel_schema.json`): per file, every described key under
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
- **Ctrl+C** in the console ends the process at once, the running step with it; the lock of
  its partial folder ends with the process, so the next run of that step removes the folder
  or, for a fetch, goes on from its finished types ([native.md](native.md)), and the run's record shows it as interrupted when the server
  starts again (see [Runs](#runs)).

## Base map

A coarse map of the whole world, kept on this machine, on which the bake panel of the viewer
shows where an area lies and takes a point by a click, without any map service on the
network. Zoomed in, the page draws [detail from such a service](viewer-panel.md#panel-behaviour)
over it, without the server; this map is what is left without the network or with the detail
turned off. It is never baked, never in a city or terrain file and never in a screenshot of a
map.

- **Source**: Natural Earth's vector map in GeoJSON, from its repository at the tag of the
  version `basemap.toml` names (5.1.2 as shipped). Natural Earth is in the public domain
  and asks for no credit; its files give longitude and latitude (`CRS84`). Ten files: land,
  lakes, rivers with lake centre lines, country borders on land and populated places
  (`name`, `scalerank`, `pop_max` per place), each at 1:50 million (`50m`) and 1:10 million
  (`10m`). GeoJSON is read with `serde_json` and the page's `JSON.parse`, so no reader is
  added; Natural Earth's zipped shapefiles would need one.
- **`terrabake fetch-basemap [--force] [--settings basemap.toml] [--fetch-settings fetch.toml]
  [--data-dir DIR]`**: every file into
  `data/basemap/.<source>-<version>.partial/`, one request at a time with User-Agent
  `terrabake/<version>` and nothing else that identifies anyone, a timeout
  (`[requests] timeout_s`, 120 s), a reset connection, HTTP 429 or 5xx retried after the
  pauses of `[retries]` in `fetch.toml` (`type_retries` times), any other answer stopping
  the fetch naming the file. Each file is checked (`geojson` of `native/web.rs`) before the folder is
  renamed to `<source>-<version>/`: a GeoJSON feature collection with at least one feature,
  every position a longitude from −180 to 180 and a latitude from −90 to 90, polygons for
  land and lakes, lines for rivers and borders, points with a `name` for places. On any
  error the partial folder is removed, so no folder of that version is left. A folder whose
  manifest lists every file the settings name, with a SHA-256 its file still has, is kept
  and nothing is sent, unless `--force`.
- **Manifest** (`manifest.json`): source, version, address template, time of the fetch,
  tool, the settings and retry settings, per file its scale, kind, name, address, bytes,
  SHA-256, `ETag`, `Last-Modified` and features, and the run's requests, seconds and
  retries. Version 5.1.2 fetched on this machine: 34 676 536 bytes in 7.1 s, 4 950 458 of
  them at 1:50 million.
- **Through the server**: `GET /api/basemap` names the newest folder (by the manifest's time
  of the fetch) whose manifest is written and whose files have the bytes it lists
  (`Api::basemap` of `native/panel.rs`), and per scale (coarse first) the file of each kind, or `null`; a run of
  the single step `fetch-basemap`, with no area, runs the command with the shipped
  `basemap.toml` copied into the run's record (see [Runs](#runs)).

## Towns

The list in which the bake panel finds a town by its name, kept on this computer like the base map and
searched by the server, so that no other site is told what is looked for. Never baked: a town chosen gives a
latitude and a longitude and nothing else.

- **Source**: GeoNames, under CC BY 4.0: `cities500.zip`, every town of more than 500 people and the seats
  of districts, and `admin1CodesASCII.txt`, the names of their regions. In the edition of 2026-12-27 that is
  237 961 towns lived in, in 246 countries and territories. No list says which countries count. The source
  makes the files anew every day under the same address and gives them no version.
- **`terrabake fetch-towns [--force] [--settings towns.toml] [--fetch-settings fetch.toml] [--data-dir DIR]`**
  (`native/web/towns.rs`): both files into `data/towns/<source>/` with a `manifest.json` (source, licence,
  addresses, time, and per file its bytes, SHA-256, `ETag`, `Last-Modified` and rows), staged, retried and
  replaced as the base map is. A list that is whole is kept without a request; `--force` fetches the newest
  edition, and the one before stays when that fails. 14.1 MB, 4 s on this machine.
- **Checked** (`native/towns.rs`): the ZIP archive holds one deflated file with the size and CRC-32 it states
  (read with `flate2` and some lines of our own), every town has 19 columns, a name, a country of two
  letters, a position in range and a number of people, every region a code and a name.
- **The search** (`List`): names are folded alike in the list and in the text typed. Small letters, letters
  without their marks (`PLAIN`: Latin, Greek, Cyrillic), nothing between them, and Korean syllables taken
  apart into their letters, so that one half typed finds its town. Codes of airports (three or four capitals)
  and transcriptions made by machine (beginning small) are left out; every alphabet of the source is there.
  All names are gone through for each text; the number of people puts the towns in order, ten times it for a
  name typed whole and a fifth of it for a name other than the one shown.
- **Kept in memory** (`Kept`) from the first search on, and read again when the files of the folder are others,
  so that nothing is started anew after a fetch. A file whose SHA-256 is not the manifest's counts as no list.
  Measured on this machine over HTTP: 0.8 s for the first search, 15 to 26 ms for the next ones, 36 MB of
  memory kept and 113 MB at the peak while the list is read.
