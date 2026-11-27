# Proposal: 37 bake server

## Why

Baking an area is five commands in a fixed order (`fetch`, `fetch-terrain`, `bake`,
`bake-terrain`, `join`), each with its own settings file, flags, area folder and data
folder, and a new area starts with a TOML file written by hand. The viewer, which is where
the result is looked at, cannot start any of it. The next change gives the viewer a panel
that bakes; this change builds what that panel calls: a local server with an API, and the
pieces the command line lacks for it.

Problems it solves:

1. **Nothing describes the settings for a program.** Types, units, bounds, choices and
   defaults live in the checks of three modules and in the comments of `bake.toml`; a form
   cannot be built from them, and a key left out of `[format]`, `[buildings]` or
   `[segments]` under a misspelt name is ignored without a word.
2. **Variants of the settings are whole copies.** The only way to bake with one key
   changed is a copy of `bake.toml` passed with `--settings`; copies made for earlier runs
   no longer match the file they were copied from.
3. **The output cannot be put apart from the raw data.** `--data-dir` moves both, so a run
   with other settings either replaces `data/baked/` or needs folders moved by hand; a grid
   strip holds one set of tile header settings, so grid strips were moved out and back by
   hand around runs with the road graph.
4. **A run leaves no record.** What settings, commands, times, exit codes and reports a run
   had was kept by hand-written scripts; a later bake of the same area replaces its
   `report.json`. Of the 36 changes so far, 13 ran several areas in a fixed order by such
   scripts, and 15 needed a second command for the areas outside `areas/`.
5. **No step can be started or stopped from the browser.** The viewer is static files
   behind Python's `http.server`.

## What Changes

1. **A description of every setting.** Every key of `bake.toml`, `fetch.toml` and
   `terrain.toml` and every option of the five commands, with its type, unit, bounds,
   choices, value when left out, whether it goes into a file's header, and one line of help;
   given with the value the shipped files hold. The libraries' own checks stay the only
   checks; a path the description does not know is refused.
2. **Presets.** A preset is a named set of changes on top of the shipped settings files:
   keys set, keys left out, and command options. Presets live in `data/presets/` and are
   not committed.
3. **Runs.** A run is one or more areas from any area folder, the steps chosen of the five,
   a preset or none, changes on top of it, command options and an output folder. Each step
   is the `citybake` command a person would type, run as a child process. Every run keeps a
   record in `data/runs/<run>/`: the settings files it used, the area files, the commands,
   the log, each step's times and exit code, and copies of the reports it wrote. One run at
   a time; others wait in order. A run can be stopped; the stop kills the step's process
   and its worker processes.
4. **An output folder apart from the raw data.** `bake`, `join` and `bake-terrain` take
   `--baked-dir` (default `<data-dir>/baked`); the raw data stays where it is.
5. **`citybake serve`.** A local HTTP server on the loopback address: the repository's
   files as `python -m http.server` serves them (the viewer and its folder list unchanged),
   and an API under `/api/` for the settings description, the area files (read, and written
   in folders under `data/`), presets, a check before a run (tiles, chunks, the size
   warning, whether the newest fetches cover the area, which outputs a run would replace),
   runs, their logs, and stopping a run. Requests from another site or host are refused.
6. **`python -m citybake_cli`** runs the command line, so the server starts the steps with
   its own interpreter.
7. **England's elevation source credited, and commercial use stated.** The first area baked
   through the server outside Japan and the United States (central London) stopped in its
   terrain bake: Mapterhorn takes London's heights from the Environment Agency's LIDAR
   terrain model (`ukengland`), and the table of elevation credits had no entry for it.
   The entry is added, worded after the Environment Agency's page and the Open Government
   Licence v3.0, with the date it was read. `DATA-LICENSE.md` states what commercial use
   the files allow and what is still open (Mapterhorn gives no licence of its own for its
   tiles). The check of a run names the elevation sources of the newest terrain fetch that
   the table lacks, so such a stop is seen before a run.

No format change: no city or terrain file gains or loses a byte. A run through the server
with the shipped settings writes the same files as the same commands typed by hand
(compared file by file by SHA-256 with `tools/compare_bakes.py`, in point mode and grid
mode).

## Capabilities

### New Capabilities

- `bake-settings-description`: what describes each setting and command option, the values
  given with it, and the refusal of paths it does not know.
- `bake-presets`: the form of a preset, where presets live, and how a preset and changes on
  top of it make the settings files of a run.
- `bake-runs`: runs of the five steps as child processes, their order, the record of a run,
  one run at a time, and stopping a run.
- `bake-server`: `citybake serve`, the files it serves, the API, and the checks on every
  request.

### Modified Capabilities

- `citybake-cli`: the subcommand `serve`, the option `--baked-dir` of `bake`, `join` and
  `bake-terrain`, and `python -m citybake_cli`.
- `licensing`: commercial use in the data licence statement, and the date of reading of an
  elevation credit entry read after the rest of the table.

## Impact

- Code: new modules in `src/citybake_cli/` for the server, the runs, the presets, the
  description of command options and a writer of the TOML subset the settings and area files
  use; the description of the bake settings beside their checks in `src/citybake/settings.py`,
  of the fetch settings in `src/citybake_cli/retries.py` and of the terrain settings in
  `src/citybake_cli/terrain_settings.py`; `src/citybake_cli/commands.py`, `bake.py`,
  `join.py` and `terrain_bake.py` for `--baked-dir`; `src/citybake_cli/__main__.py`; tests.
- Dependencies: none added; the server uses Python's standard library.
- Files: city and terrain files unchanged. New folders written by the tool:
  `data/presets/`, `data/runs/`, and area files in `data/areas-extra/`.
- Docs: `docs/ARCHITECTURE.md`.
- The branch: `change/37-bake-server` from `lean-bake`, merged back into it.

## Out of scope

- The viewer's bake panel and the way a point is picked on it: change 38. The viewer is not
  changed here.
- New settings for values that are fixed in code: the format does not change.
- Comparing a run with an earlier one, the cost table of a format change, snapshots of
  `data/baked/`, the five checks as one command and the screenshot tools: a later change.
- Choosing an Overture release or a fetch other than the newest: the commands cannot do it
  either.
- Credits for Mapterhorn's other national sources (its attribution list names 151): each
  needs its wording read from its licence, a change of its own. Mapterhorn's confirmation
  for commercial use of its tiles.
- Access from another machine, and accounts: the server listens on the loopback address only.
- The Linux check, which stays postponed.
