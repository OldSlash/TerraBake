# bake-server Specification

## Purpose

A local HTTP server that serves the repository's files as the viewer needs them and an API
through which a page reads the settings, the area files and the presets, checks a run,
starts it, follows it and stops it.

## Requirements

### Requirement: Serve command

`terrabake serve [--port N] [--bind ADDRESS] [--areas-dir DIR]... [--data-dir DIR]` SHALL
start the server at the repository root, port 8000 and address 127.0.0.1 by default, and
print the address of the viewer. `--areas-dir` may be given more than once; the area
folders are `areas/` and `data/areas-extra/` by default.

#### Scenario: Default start

- **WHEN** `terrabake serve` is run at the repository root
- **THEN** it prints `http://127.0.0.1:8000/viewer/index.html` and answers there

### Requirement: Loopback address only

The server SHALL listen only on a loopback address; any other address SHALL be refused at
start, naming it, with exit code 2.

#### Scenario: Address of the network card

- **WHEN** `terrabake serve --bind 0.0.0.0` is run
- **THEN** it exits with code 2 and a message that the server listens on a loopback
  address only

### Requirement: Files served as the standard server serves them

Outside `/api/`, the server SHALL answer every request as a static file server at the
repository root: a file's bytes, a folder's listing as an HTML page with one link per entry,
the form the viewer reads, and 404 for a path that does not exist, so that the viewer works
the same under it and under any static file server.

#### Scenario: Folder listing

- **WHEN** `/data/baked/` is asked of the server
- **THEN** its listing links every file and folder in `data/baked/`, and the viewer lists
  the maps among them

#### Scenario: Screenshots unchanged

- **WHEN** every named view is shot with the page served by `terrabake serve` and compared
  with the accepted pictures of the last change that drew them
- **THEN** no pixel differs

### Requirement: Requests only from the server's own page

A request SHALL be refused with status 403, naming the cause, when its `Host` is not a
loopback name or address with the server's port, or when it asks to change anything (any
method but `GET` and `HEAD`) with an `Origin` that is not the server's own or without
JSON as its content type. The API SHALL send no header that lets other sites read it.

#### Scenario: Another site posts a run

- **WHEN** a page of another site in the same browser sends a run to the API
- **THEN** the server answers 403, and no run starts

#### Scenario: A name that points to the loopback address

- **WHEN** a request arrives with `Host: example.test:8000`
- **THEN** the server answers 403

### Requirement: Answers of the API

Every answer of the API SHALL be JSON. A refused request SHALL answer with a status of 400
or above and an object holding the refusal's code, the values that belong to it and the paths
of the settings it concerns, and no sentence. A cause that has no code of its own SHALL have the
code `internal`, with the system's reason as a value. The same refusals on the command line SHALL
stay sentences.

#### Scenario: Refused setting

- **WHEN** a check asks for `bake.tiles.chunk = 0`
- **THEN** the answer is 400 with a code for a value that is not allowed and the path
  `bake.tiles.chunk`

#### Scenario: Rule between settings

- **WHEN** a check asks for `bake.tiles.margin_m = 2000` with the shipped heights
- **THEN** the answer has a code of its own, the margin, the reach and the held length as numbers, and
  the paths of all three settings

#### Scenario: Same refusal on the command line

- **WHEN** `terrabake bake` reads a settings file with that margin
- **THEN** it ends with the English sentence it had before

#### Scenario: Refusal inside an answer

- **WHEN** an area file, a preset or a terrain fetch in a list or a check cannot be used
- **THEN** its entry holds the code and the values in the place of a sentence

### Requirement: Settings in the API

The API SHALL give the description of every setting and command option with the values of
the shipped files, as `bake-settings-description` defines them.

#### Scenario: Settings read

- **WHEN** the page asks for the settings
- **THEN** it gets every key of the three files and every option of the five commands,
  each with its description and value

### Requirement: Area files in the API

The API SHALL list the area files of every area folder (folder, key, name, outline as the
file gives it, and the area's box), give one, and write or remove one in a folder under
`data/`. An area SHALL be written only when the area checks accept it, as a file those
checks read back to the same area. A key SHALL be lower-case letters, digits and hyphens.
`areas/` SHALL be read only.

#### Scenario: New area from a point

- **WHEN** the page writes the area `lisbon-centre` of `data/areas-extra/` with the anchor
  -9.139, 38.722 and the size 6000 × 6000 m
- **THEN** `data/areas-extra/lisbon-centre.toml` holds `anchor = [-9.139, 38.722]` and
  `size_m = [6000, 6000]`, and reading it back gives the same area

#### Scenario: Test area written

- **WHEN** the page asks to write `tokyo` of `areas/`
- **THEN** the answer is 403 and the file is unchanged

### Requirement: Presets in the API

The API SHALL list the presets, give one, and save or remove one, saving only a preset that
`bake-presets` accepts.

#### Scenario: Preset saved and listed

- **WHEN** the page saves the preset `graph` with `bake.segments.graph = true`
- **THEN** `data/presets/graph.toml` holds it and the list of presets names `graph`

### Requirement: Check before a run

The API SHALL check a run without starting it, for area files or for an area given in the
request and not yet written, and answer per area: its outline, its tiles' squares and the
fetch region in degrees, its tiles per grid, its chunks, the figures of the size warning the
commands print, whether the join leaves out the extras the run bakes, whether the newest fetch
and terrain fetch cover the region and which release and date they are, and which outputs the
run would replace.

#### Scenario: Wider margin than fetched

- **WHEN** Tokyo, fetched with the shipped margin of 3000 m, is checked with
  `bake.tiles.margin_m = 6000`
- **THEN** the answer says that the newest fetch does not cover the region and that the
  fetch step needs `force`

#### Scenario: Area not yet written

- **WHEN** a check gives an area inline with the anchor -9.139, 38.722 and the size
  2000 × 2000 m, and 1 km tiles in point mode
- **THEN** the answer holds its outline, the four squares of its tiles and its fetch region
  in degrees, and no area file is written

#### Scenario: Set that would be replaced

- **WHEN** Tokyo is checked with the output folder `data/baked/` that holds its set
- **THEN** the answer names `data/baked/tokyo/` as an output the run replaces

### Requirement: Elevation sources without credit named

The check of a run SHALL name, per area with a terrain fetch, the elevation sources that
fetch names (Mapterhorn's sources over the region, or the sources of GSI's levels) and those
of them that the table of elevation credits lacks, which a terrain bake credits from the
provider's listing.

#### Scenario: Elevation source without credit

- **WHEN** an area's newest terrain fetch names the sources `glo30`, `ukengland` and one the
  table does not hold, and a run with `bake-terrain` is checked
- **THEN** the answer lists the three sources and names the third as without an entry in
  the table

### Requirement: Runs in the API

The API SHALL start a run as `bake-runs` defines it and answer with its name, list the
runs, give a run's state and steps, give its output from a byte offset on, and stop a run.

#### Scenario: Output followed

- **WHEN** the page asks for a running run's output from offset 0 and then from the offset
  the answer gave
- **THEN** the second answer holds only the output written since the first

### Requirement: Recommended terrain spacing in the check

The check of a run SHALL give, per area with a terrain fetch, the recommended spacing for
the run's tile edge, the source it comes from with its resolution, and whether the run's
`cell_m` is finer; per area without a terrain fetch, that the recommendation comes with
the first terrain fetch. A `cell_m` finer than the recommendation SHALL never refuse a run.

#### Scenario: Boston at one metre

- **WHEN** Boston, with a terrain fetch, is checked with `terrain.grid.cell_m` 1 m and
  tiles of 1 000 m
- **THEN** the answer gives 1 m from `us1lb` (1 m) and says the spacing is not finer

#### Scenario: Bangkok at the shipped spacing

- **WHEN** Bangkok, with a terrain fetch, is checked with the shipped settings
- **THEN** the answer gives 40 m from `glo30` (30 m), says the spacing of 5 m is finer, and
  the run can start

#### Scenario: Area without a terrain fetch

- **WHEN** an area given inline, never fetched, is checked
- **THEN** the answer gives no recommended spacing for it and says that the terrain fetch
  gives one

### Requirement: Terrain fetch too coarse for the spacing in the check

The check SHALL say, per area whose newest terrain fetch is Mapterhorn's and asked for a
coarser zoom than a fetch with the run's settings would, that the terrain fetch step needs
`force`.

#### Scenario: Spacing made finer than the fetch

- **WHEN** Boston, fetched with `cell_m` 5 m, is checked with `terrain.grid.cell_m` 1 m
- **THEN** the answer says that the terrain fetch asked for zoom 15, that the run's
  settings give zoom 16, and that the `fetch-terrain` step needs `force`

### Requirement: Zoom of the run in the check

The check SHALL give, per area that Mapterhorn covers, the zoom the run's settings would
fetch at, whether it is set by hand, and the zoom the rule of the terrain fetch gives where
`max_zoom` is set.

#### Scenario: Zoom set by hand

- **WHEN** Boston, with a terrain fetch, is checked with `cell_m` 1 m, `zoom = 15` and
  `max_zoom = 16`
- **THEN** the answer gives zoom 15 set by hand and zoom 16 by the rule, and the run can
  start

### Requirement: Settings of the viewer kept by the server

The API SHALL read and write what the viewer keeps on this computer: its language, in `viewer.json` in the data
folder. Without the file, or with one that cannot be read, it SHALL answer that nothing is kept. It SHALL refuse
with status 400, and leave the file as it was, a body with any other field or a language that is not a short code of
letters, digits and hyphens.

#### Scenario: Language kept

- **WHEN** the page sends the language `ko`
- **THEN** `viewer.json` in the data folder holds it, and the next answer gives `ko`

#### Scenario: Nothing kept yet

- **WHEN** the settings are asked for before any was sent
- **THEN** the answer is 200 with no language in it, and no file is made

#### Scenario: Not a code

- **WHEN** the page sends the language `../x`
- **THEN** the answer is 400 and the file is as before

#### Scenario: Another site sends a language

- **WHEN** a page of another site in the same browser sends a language to the API
- **THEN** the server answers 403 and nothing is written

### Requirement: Figures of the size warning

The check SHALL give, per area, the figures of the size warning as numbers and no line of text: the workers, the memory
at the peak, the time, the distortion and the distance from the central meridian at which it holds.

#### Scenario: Same figures as the command's line

- **WHEN** an area is checked, and then baked by a command with the same settings
- **THEN** the numbers in the line the command prints are the figures of the check, rounded
