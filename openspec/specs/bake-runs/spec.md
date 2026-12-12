# bake-runs Specification

## Purpose

Runs the five steps of the bake for chosen areas and settings as the commands a person
would type, one run at a time, and keeps a record of each run.

## Requirements

### Requirement: What a run is

A run SHALL name one or more areas, each by its area folder and key; the steps it takes,
any of `fetch`, `fetch-terrain`, `bake`, `bake-terrain` and `join`, always in that order; a
preset or none; changes on top of it; command options; and an output folder under `data/`,
`data/baked/` by default.

#### Scenario: Two folders in one run

- **WHEN** a run names `tokyo` of `areas/` and `kobe` of `data/areas-extra/` with the steps
  `bake` and `join`
- **THEN** it bakes Tokyo, then Kobe, then joins Tokyo, then Kobe, each from its own area
  file

### Requirement: Steps are the commands themselves

Each step of each area SHALL be one `citybake` command run as a child process with the
server's own Python interpreter, with the run's settings files, the area's folder, the
output folder and the options, so that typing the recorded command gives the same result.

#### Scenario: Same bytes as typed by hand

- **WHEN** Tokyo is run through the server with the steps `bake` and `join`, the shipped
  settings and the output folder `data/baked-api/`, and the same commands are typed by hand
  into `data/baked/`
- **THEN** `tools/compare_bakes.py` finds every file of the set and the joined file equal
  by SHA-256 (reports without their run figures)

#### Scenario: Grid mode with a preset

- **WHEN** the grid test areas are run with a preset that sets `bake.tiles.mode = "grid"`
  into another output folder
- **THEN** the strips written equal, file by file, those baked by hand with a copy of
  `bake.toml` that sets the same key

### Requirement: Checked before anything runs

A run SHALL be refused before its first step, naming the cause, when its settings or
options are refused by the description or the checks, an area file is missing or refused
by the area checks, or the output folder lies outside `data/`.

#### Scenario: Polygon without an anchor in point mode

- **WHEN** a run in point mode names an area file that gives a polygon without an anchor
- **THEN** the run is refused with the area check's message and no step starts

### Requirement: A failed step ends the run

When a step exits with a code other than 0, the run SHALL end as failed, the steps after it
SHALL not run, and the record SHALL name the step, its exit code and the last lines of its
output.

#### Scenario: Fetch does not cover the area

- **WHEN** a run's `bake` step stops because the newest fetch does not hold the area's
  tiles widened by the margin
- **THEN** the run is failed at that step, its `join` step does not run, and the record
  holds the command's message naming `citybake fetch <area> --force`

### Requirement: Record of a run

Every run SHALL keep a folder `data/runs/<run>/` holding the request, the settings and
area files it used, every command as a person types it, the output of every command in
order, each step's start, end, seconds and exit code, the run's state, the outputs each
step wrote (set indexes, joined files, strips), and a copy of every report a step wrote,
taken when that step ends.

#### Scenario: Report kept after a later bake

- **WHEN** Tokyo is baked by one run and then by another
- **THEN** the first run's folder still holds the `report.json` of its own bake

#### Scenario: Recorded command typed by hand

- **WHEN** a recorded command is typed at the repository root
- **THEN** it runs with the run's settings files and gives the same files

### Requirement: One run at a time

The server SHALL run one run at a time; a run asked for while another runs SHALL wait,
and waiting runs SHALL start in the order they were asked for.

#### Scenario: Two runs asked for

- **WHEN** a second run is asked for while the first is in its `bake` step
- **THEN** the second is waiting, and starts when the first has ended

### Requirement: Stopping a run

A running run SHALL be stoppable: the stop SHALL end the step's process and every process
it started, the run SHALL end as stopped, and the steps after it SHALL not run. A waiting
run that is stopped SHALL not start.

#### Scenario: Bake with workers stopped

- **WHEN** a run baking with `workers` 8 is stopped
- **THEN** within 10 s no process of that step is left, as the operating system's process
  list shows, and the record says stopped and names the step

### Requirement: What a stop leaves

A stop SHALL leave every finished output as it was. A step stopped before it moves its
output into place SHALL leave only its partial folder, which the next run of that step
removes; a stop while a point set is moved into place SHALL leave a set without the city
part of `set.json`, which a join and the viewer refuse until the area is baked again; in
grid mode the same bake run again completes the strip.

#### Scenario: Bake stopped between chunks

- **WHEN** a bake of an area that has a set is stopped after its second chunk
- **THEN** the set is as it was before the run, and the next bake of the area runs and
  leaves no partial folder

### Requirement: A run interrupted by the server's end

When the server is ended by its user (Ctrl+C), it SHALL stop the running run first. When
the server starts, a run that its records show as running or waiting SHALL be marked as
interrupted, and SHALL not start again by itself.

#### Scenario: Server ended with Ctrl+C during a bake

- **WHEN** Ctrl+C is pressed in the server's console during a run's bake
- **THEN** the run is stopped as a stop would stop it, and then the server exits

#### Scenario: Server killed during a bake

- **WHEN** the server process is killed during a run's bake and started again
- **THEN** that run's record says interrupted, and no step of it runs
