# Design: 37 bake server

## Context

See `proposal.md` for why. What the code does today:

- `citybake_cli.commands` defines the five commands on `argparse`. Each takes area keys or
  `--all`, one `--areas-dir` (default `areas`) and one `--data-dir` (default `data`); its
  settings file comes from `--settings` or `--bake-settings` (`bake.toml`, `fetch.toml`,
  `terrain.toml` at the repository root). There is no `__main__` module; `citybake` is a
  console script.
- `run_bake`, `run_join` and `run_terrain_bake` take a settings path, not settings, and
  each computes the output folder as `data_dir / "baked"` (`bake.py`, `join.py`,
  `terrain_bake.py`). The fetch and the terrain fetch write under `data_dir / "raw"`.
- `BakeSettings.from_mapping` checks `bake.toml`. It refuses unknown keys in `[tiles]`,
  `[output]`, `[green]`, `[heights]`, `[walls]` and `[tolerance_m]`, and passes over unknown
  keys in `[format]`, `[buildings]` and `[segments]`. `header_dict` writes `"all"` for a
  class list left out and the list itself when given, so a list of every class and a list
  left out give different header bytes. `load_fetch_settings` and `load_terrain_settings`
  check the other two files.
- `citybake_cli.warning` gives `warning_line` from `estimate`; `fetch.fetch_region` with
  `fetch.covers`, and `terrain_fetch.fetched_region` with `terrain_fetch.covers`, say
  whether a manifest's box holds a region.
- A bake with workers uses a `spawn` pool (`tile_bake.SetBake._in_workers`). The workers
  return their chunks' tiles, and the parent writes every file.
- Every step clears its partial folder when it starts: the fetch (`.<release>.partial`,
  `.work-<release>`), the bake (`.<area>.partial`), the join (`.<area>.join-partial`), the
  terrain fetch (`.<date>.partial`) and the terrain bake (`.terrain.partial`).
- The viewer's folder list (`viewer/folders.js`) reads the HTML listing that Python's
  `http.server` writes.

## Goals / Non-Goals

**Goals:** everything the five commands can be told, settable through one API and kept as
presets; a run that equals the typed commands byte for byte; a record from which every run
can be repeated by hand; no new dependency.

**Non-Goals:** a server for more than one person or machine; running two runs at once;
resuming a stopped run; any change to what a command writes when `--baked-dir` is not given.

## Decisions

1. **The server is Python's own `http.server`.** `ThreadingHTTPServer` with a handler
   derived from `SimpleHTTPRequestHandler`, rooted at the repository root. Outside `/api/`
   the parent class answers, so files, listings and status codes are those of
   `python -m http.server`, which `folders.js` already reads. Read to decide: the standard
   library's `http.server` (threads, listing, ranges of files it serves), and the viewer's
   folder parser. Alternative: a web framework; it adds a dependency the owner has not
   chosen, and the API needs nothing it lacks.

2. **Every step is a child process of the command line.** The server runs
   `<python> -m citybake_cli <command> ...` (a new `__main__` module). The command line
   stays the only path that bakes, so a run and the typed command cannot differ, a step that
   crashes does not take the server down, its memory goes back to the system when it ends
   (a bake's report gives peaks of hundreds of MB), and stopping is ending a process. The
   output is the command's own standard output and error, joined in order into the run's
   log. Read to decide: `run_bake` and its siblings, and the spawn pool, which a thread in
   the server could not stop. Alternative: calling `run_bake` in a thread; no way to stop
   it, and its memory stays in the server.

3. **A run's settings are files in its record.** The server merges the shipped files, the
   preset and the run's changes (`bake-presets`), checks the result with the libraries'
   checks, and writes `bake.toml`, `fetch.toml` and `terrain.toml` into `data/runs/<run>/`;
   the steps get them through `--settings`, `--bake-settings`, `--fetch-settings` and
   `--terrain-settings`. A key nothing names is copied as the shipped file has it, given or
   left out, which keeps the header bytes of decision 6. The run's area files are copied
   into the record too, and the commands take the area's own folder.

4. **A writer of our own for the TOML the project uses.** The standard library reads TOML
   but does not write it. The files written are the three settings files, presets and area
   files: tables, strings, booleans, whole numbers, floats, arrays of those, and the
   `[[providers]]` array of tables with inline tables in `levels`. Floats are written by
   `repr`, which reads back to the same double; strings with the escapes TOML and JSON share.
   Every file written is read back with `tomllib` and compared with what was meant before
   it replaces anything. Read to decide: the TOML 1.0 grammar for floats and basic strings,
   and every key of the three shipped files. Alternative: a TOML writing package; a new
   dependency.

5. **The description lives beside each check.** The bake settings' description is a table
   in `citybake.settings`, next to `from_mapping`; the fetch's in `citybake_cli.retries`,
   the terrain's in `citybake_cli.terrain_settings`, the command options' in a new module of
   `citybake_cli` checked against the parsers' defaults. Tests drive every bound and choice
   through the checks (`bake-settings-description`), so the two cannot drift apart. The
   server refuses a path the description does not know before merging, which closes the
   tables whose checks pass over unknown keys, without changing those checks. Rules between
   settings (margin and reach, block and tile edge with `join`, terrain cell and tile edge,
   terrain block and tile edge) are listed with the paths they tie; the checks stay the ones
   that refuse.

6. **"Every class" is a key left out.** A preset or a run says it with `unset`, never with a
   list of every class, because `header_dict` writes the two differently. The values given
   with the description say for every key whether the shipped file gives it.

7. **Presets are change sets, not copies.** `data/presets/<name>.toml` with the tables
   `bake`, `fetch`, `terrain` (keys by their paths below the file), `unset` and
   `options.<command>`. A copy of a settings file goes out of date when the shipped file
   gains a key or a comment; a change set does not. The server checks a preset when it is
   saved and again when a run uses it, since the shipped files may have changed between.

8. **`--baked-dir` on the three commands that write baked files.** Default
   `<data-dir>/baked`, passed down where `data_dir / "baked"` is computed today. The fetches
   keep one raw folder per area key, which every output folder shares, so a variant never
   fetches again. A run's output folder must lie under `data/`, which git ignores.

9. **One run at a time, in order.** A bake with workers already uses the cores, and two
   bakes of one strip or one area would write the same partial folder. Runs wait in a queue
   in the server's memory; their records exist from the moment they are asked for, so a
   restart finds them and marks them interrupted.

10. **A stop ends the process tree.** On Windows `taskkill /PID <pid> /T /F`, a program of
    the system; on other systems the step runs in a session of its own and the stop sends
    `SIGKILL` to its process group. The tree matters for `workers` above 1: the pool's
    processes would otherwise go on with their chunks. They write no file (read in
    `_in_workers`: the parent writes), so a stop leaves at most partial folders, which the
    next run of the same step removes (read in the five modules above). A stop while a
    point set's tiles are moved into place can leave tiles the index does not list by their
    SHA-256; the join and the viewer refuse such a set, naming the tile. The owner chose a
    hard stop over a stop between chunks.

11. **Requests only from the server's own page.** The server binds to a loopback address
    only. It refuses a `Host` that is not `localhost`, `127.0.0.1` or `[::1]` with its port,
    which stops a page of another site from reaching it through a name that resolves to the
    loopback address. It refuses a changing request without the server's own `Origin` or
    without `Content-Type: application/json`, which a page of another site cannot send
    without asking the browser first; the server never answers that question, since it
    sends no CORS headers. Names of areas and presets are limited to lower-case letters,
    digits and hyphens, folders to the server's list, and writes to `data/`.

12. **The check answers what a run would do.** An area comes from its file or inline, checked
    by `area_from_mapping` without being written, so a page can show an area before saving
    it. Per area: the outline, the tiles' squares and the fetch region in degrees (through
    the inverse of the tiles' system, as the fetch takes them), so that a page draws them
    without a projection of its own; the tiles (`area_tiles`), the
    chunks and the size warning line (`warning.estimate` and `warning_line`), the newest
    fetch's release and whether its manifest covers the region (`fetch.fetch_region` and
    `covers`), the same for the terrain fetch, and the outputs of the output folder the run
    would replace (the area's set folder or the strips its tiles lie in, its joined files).
    The check reads no network: whether a newer Overture release exists is known only when
    the fetch step asks the catalogue.

13. **Output by polling.** `GET /api/runs/<run>/log?from=<offset>` answers the bytes of the
    log from the offset and the next offset. One page follows one run; polling once a second
    needs no extra protocol in the standard library's server.

14. **England's credit from its producer, with its own date.** The entry `ukengland` takes
    its credit word for word from the Environment Agency's dataset page (its "attribution
    statement"), its licence and duties from the Open Government Licence v3.0 (read on The
    National Archives' page: commercial use allowed, the provider's statement as the
    credit, a link to the licence where possible, no suggestion of endorsement), its kind
    and datum from the same dataset page (a terrain model with surface objects removed;
    heights "referenced to Ordinance Survey Newlyn" through OSTN15). The table's `read`
    date stays the date the other pages were read; the entry gives its own, which a
    notice prints beside its page, so no other notice changes. Mapterhorn's coverage index
    names the source; its `LICENSE.pdf` for it is a print of the licence's page.

15. **Sources without credit named by the check.** A terrain fetch's manifest names its
    sources (Mapterhorn's coverage index over the region; GSI's levels in its settings);
    the check runs each through the table's own lookup (`table_entry`) and lists those it
    lacks. The check does not refuse the run: the sources of a fetch the run has not made
    yet are unknown, and the bake's own refusal stays the rule.

The API, all JSON:

| Method and path | What it does |
|---|---|
| `GET /api/info` | tool version, area folders and which are writable, shipped settings files |
| `GET /api/settings` | the description with the shipped values |
| `GET /api/areas`, `GET/PUT/DELETE /api/areas/<folder>/<key>` | area files (`<folder>` the folder's place in the list) |
| `GET /api/presets`, `GET/PUT/DELETE /api/presets/<name>` | presets |
| `POST /api/check` | a run checked, not started |
| `POST /api/runs`, `GET /api/runs`, `GET /api/runs/<run>` | start, list, one run's state and steps |
| `GET /api/runs/<run>/log?from=N` | the run's output from byte N |
| `POST /api/runs/<run>/stop` | stop a running or waiting run |

A run is named `<UTC date>-<UTC time>-<n>`, for example `20261127-153012-1`, and its record
is `data/runs/<run>/`: `run.json` (request, state, steps with command, start, end, seconds,
exit code and the outputs written, which a page opens), `bake.toml`, `fetch.toml`, `terrain.toml`, `areas/<folder>/<key>.toml`,
`commands.txt`, `log.txt` and `reports/<step>/<area>/` with every report the step wrote.

## Risks / Trade-offs

- [The server killed by the system leaves a step's process running] → On start, the server
  marks the run interrupted; the step's process ends by itself or by hand, and its partial
  folder is removed by the next run of the step. Ctrl+C stops the run before the server
  ends.
- [`taskkill` is a program of Windows, not of Python] → It is present on every Windows
  system Python supports; the other systems use the process group. Both paths are tested on
  Windows only; the Linux check stays postponed.
- [The TOML writer must handle every value a setting can hold] → Each written file is read
  back and compared before it replaces anything; the tests write the three shipped files,
  every area file of the repository and presets with every kind of the description.
- [A run's output folder may hold strips of other header settings] → The bake refuses such a
  strip as it does today, naming the field; the check names the strips a run would write to.
- [The page sees every file of the repository, as with `http.server`] → Same as today; the
  server listens on the loopback address only.
- [A run with a stale preset] → The preset is checked again when the run starts, against the
  shipped files of that moment.
