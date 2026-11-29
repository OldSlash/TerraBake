# Tasks

## 1. Branch and reference

- [x] 1.1 Create the branch `change/37-bake-server` from `lean-bake`; verify `git log -1`
  shows the tip of `lean-bake` and `git status` lists nothing changed besides the OpenSpec
  change not yet committed.
- [x] 1.2 Copy `data/baked/` to `data/baked-before/37-bake-server/`; verify the copy with
  `tools/compare_bakes.py`.
- [x] 1.3 With the current code and the shipped settings, bake and join the five test areas
  and Kobe into `data/baked/` (with `--ids`), bake their terrain tiles and join them, and
  bake the grid test areas into `data/baked/grid/` with a copy of `bake.toml` that sets
  `mode = "grid"`; record the commands and their seconds in `acceptance.md`. These files are
  the reference of every comparison below.

## 2. Module entry and output folder

- [x] 2.1 Add `src/citybake_cli/__main__.py`; verify a test that `python -m citybake_cli
  --version` prints what `main(["--version"])` prints and exits with code 0, and that a
  usage error exits with code 2.
- [x] 2.2 Add `--baked-dir` (default `<data-dir>/baked`) to `bake`, `join` and
  `bake-terrain` and pass it where `data_dir / "baked"` is computed; verify tests on a
  synthetic set that a bake, a join and a terrain bake with the option write only into
  that folder and give the same bytes as without it, and that the existing tests pass
  unchanged; describe the option in `docs/ARCHITECTURE.md`.

## 3. Description of the settings

- [x] 3.1 Add the description of every `bake.toml` key beside `BakeSettings.from_mapping`
  in `citybake.settings` (design decision 5), with the rules between settings; verify tests
  that every key the checks accept is described and no other, and that every bound and
  choice is accepted or refused by `from_mapping` as described (scenario "Grade above 0").
- [x] 3.2 Add the descriptions of `fetch.toml` in `citybake_cli.retries` and of
  `terrain.toml` in `citybake_cli.terrain_settings`; verify the same two kinds of tests
  against `load_fetch_settings` and `load_terrain_settings`.
- [x] 3.3 Add the description of the options of the five commands in a new module of
  `citybake_cli`; verify a test that every described option exists in its command's parser
  with the same default (parsed from an empty argument list), and the scenario "Layers and
  workers of the bake".
- [x] 3.4 Give the values with the description from the shipped files (given or left out,
  and the value used when left out), and refuse a path the description does not know;
  verify tests for the scenarios "Classes given in the file" and "Misspelt key in the
  format table"; describe the description in `docs/ARCHITECTURE.md`.

## 4. Writing TOML

- [x] 4.1 Add the TOML writer of design decision 4; verify tests that the three shipped
  settings files, every area file in `areas/` and in the test fixtures, and a mapping with
  every kind of the description are written and read back by `tomllib` to the same values,
  floats bit for bit, and that a value the writer cannot write is refused before any file is
  replaced.

## 5. Presets

- [x] 5.1 Add presets: reading, checking, saving and removing `data/presets/<name>.toml`,
  and merging the shipped files, a preset and a run's changes into a run's settings
  (`bake-presets`); verify tests for every scenario of the `bake-presets` delta, among
  them that a run without preset and change gives settings files whose mappings equal the
  shipped files'.
- [x] 5.2 Write the presets `grid`, `graph` and `grid-graph` into `data/presets/` from the
  copies of `bake.toml` used for the grid strips and the road graph; verify that each
  merged `bake.toml` reads to the same mapping as its copy, and that `git status` lists no
  preset; describe presets in `docs/ARCHITECTURE.md`.

## 6. Runs

- [x] 6.1 Add the checks of a run before its first step (`bake-runs`, "Checked before
  anything runs"); verify tests for an unknown area, an area file refused by the area
  checks, settings refused by the checks, a step name not among the five, and an output
  folder outside `data/`, each refused with nothing written.
- [x] 6.2 Add the runner: each step of each area as `<python> -m citybake_cli` with the
  run's settings files, area folder, output folder and options; the record folder with
  `run.json` with the outputs each step wrote, the settings and area files, `commands.txt`,
  `log.txt` and the reports copied when each step ends; a failed step ending the run. Verify a test that runs `fetch`,
  `bake` and `join` on a synthetic release (`--source` and `--catalog` of the test
  fixtures) for two areas from two folders, compares every file written with the same
  commands run by the test itself, byte for byte, and checks the record; and a test for the
  scenario "Fetch does not cover the area".
- [x] 6.3 Add the queue: one run at a time, waiting runs in order, waiting and running runs
  marked interrupted when the server starts; verify tests for the scenarios "Two runs asked
  for" and "Server killed during a bake".
- [x] 6.4 Add the stop of design decision 10 and the stop on Ctrl+C; verify a test whose
  step is a child process that starts a grandchild, that a stop leaves neither running,
  marks the run stopped and does not start its next step, and a test that a stopped waiting
  run never starts; describe runs in `docs/ARCHITECTURE.md`.

## 7. Server and API

- [x] 7.1 Add `citybake serve` with the files served as `http.server` serves them and the
  refusal of an address that is not a loopback address; verify tests that a file, a folder
  listing and a missing path get the same status and bytes from both servers over a
  temporary folder, and the scenario "Address of the network card".
- [x] 7.2 Add the checks of every request (design decision 11); verify tests for a foreign
  `Host`, a changing request from another `Origin`, without `Origin`, and without JSON as
  its content type, each answered 403 with nothing changed, and that no answer carries an
  `Access-Control-Allow-Origin` header.
- [x] 7.3 Add `info`, `settings`, `areas` and `presets` of the API; verify tests for the
  scenarios "Settings read", "New area from a point", "Test area written", "Preset saved and
  listed" and "Refused setting".
- [x] 7.4 Add the check of a run (design decision 12); verify tests on synthetic fetches for
  the scenarios "Wider margin than fetched", "Area not yet written" and "Set that would be
  replaced", that the warning line equals the one `citybake bake` prints for the same area,
  and that the tiles' squares projected back lie on the tiles' corners within 1 mm.
- [x] 7.5 Add the runs of the API: start, list, state, output from an offset, stop; verify
  tests for the scenario "Output followed" and a run started, followed and stopped through
  the API alone; describe the server and the API in `docs/ARCHITECTURE.md`.

## 8. On real data

- [x] 8.1 Bake and join Tokyo with `--baked-dir data/baked-api`, and bake the grid test areas
  with `--baked-dir data/baked-api`; verify with `tools/compare_bakes.py` that the set, the
  joined file and the strips equal the reference of task 1.3, and record both results in
  `acceptance.md`.
- [x] 8.2 Through the API: run Tokyo and Kobe (two folders) with the steps `bake` and `join`
  into `data/baked-api-run/`; run Kamikōchi with `bake`, `bake-terrain` and `join`; run the
  grid test areas with the preset `grid`; verify each output equals the reference of task
  1.3 with `tools/compare_bakes.py`, and that typing one recorded command at the repository
  root gives the same files.
- [x] 8.3 Through the API: run Tokyo with the preset `graph` into its own folder and compare
  it with a bake by hand with a copy of `bake.toml` that sets `graph = true`; verify they are
  equal and that the reference strips in `data/baked/grid/` were not touched.
- [x] 8.4 Through the API, from the network: write a new area of 2 × 2 km in central London
  and run all five steps; then run its `fetch` and `fetch-terrain` again; verify the first
  run writes a set, terrain tiles and joined files that the conformance tests accept, and
  the second run fetches nothing again; record the seconds of every step in `acceptance.md`.
- [x] 8.5 Through the API: start the bake of the 100 × 100 km Bangkok area with `workers` 8
  and stop it after its first chunk; verify with the system's process list that no
  `citybake_cli` process is left within 10 s, that its set (if any) is as before, and that a
  following bake of Kobe through the API runs to the end.
- [x] 8.6 Shoot every named view with the page served by `citybake serve`, `--compare`
  against the accepted pictures of the last change that drew them; verify no pixel
  differs, and record the result and every view not taken in `acceptance.md`.
- [x] 8.7 Add `citybake serve`, `--baked-dir`, presets and the run records to the commands
  that `AGENTS.md` points to; verify the commands run as written.

## 9. Verification

- [x] 9.1 Run the five checks of `AGENTS.md`: `ruff format --check`, `ruff check`,
  `pyright`, `pytest` and `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and
  record the results in `acceptance.md`.
- [x] 9.2 Verify `openspec validate 37-bake-server --strict --no-interactive` passes.
- [x] 9.3 List in `acceptance.md` what was not tested (at least: Linux and its stop through
  the process group; any machine other than this one; any browser other than the one the
  screenshots use; a server killed by the system while a step runs, beyond the test of task
  6.3; the viewer's panel, which is change 38).

## 10. England's elevation credit and commercial use

- [x] 10.1 Add the entry `ukengland` to `src/citybake_cli/terrain_sources.toml` from the
  Environment Agency's dataset page and the Open Government Licence v3.0, with its own
  `read` date, and print an entry's own date beside its page in the terrain notice; verify
  that London's terrain bakes and joins, that `pytest tests/test_conformance.py -k london`
  passes, that its notice gives the credit, licence, duties and date, and that Boston's
  terrain baked again has the same notice and tiles byte for byte.
- [x] 10.2 Name the elevation sources of the newest terrain fetch and those the table lacks
  in the check of a run; verify a test for the scenario "Elevation source without credit".
- [x] 10.3 State commercial use in `DATA-LICENSE.md` (`licensing` delta) and describe the
  entry's date and the check in `docs/ARCHITECTURE.md`; verify the five checks again.

## Workflow follow-up

- When the owner accepts the change, `data/baked-before/37-bake-server/` is removed.
- One commit on the branch with the code, the docs and this change archived, then
  `git merge --no-ff --log change/37-bake-server` into `lean-bake`.
