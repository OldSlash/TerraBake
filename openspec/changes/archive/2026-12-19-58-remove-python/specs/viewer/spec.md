# Spec Delta

## MODIFIED Requirements

### Requirement: Separate and without a build step

The viewer SHALL live in `viewer/`, SHALL import nothing from outside `viewer/`, and SHALL
run as static files served by any static web server, with no build step and no package
installation.

#### Scenario: Served by the standard library

- **WHEN** a static file server without `/api/` serves the repository root and
  `/viewer/index.html?file=/data/baked/tokyo.<ext>` is opened
- **THEN** the page loads the file and draws it

### Requirement: Folder list from a folder link

Opened without `?file=`, the viewer SHALL list the folder whose link `?dir=` gives, or
the default folder when `?dir=` is not given, read from the folder listing the server
answers with. A link that is not a full link SHALL be taken relative to the viewer page.
The page SHALL show the folder link, draw no map, and mark itself `list` once the list is
shown.

#### Scenario: Default folder

- **WHEN** `citybake serve` serves the repository root, `data/baked/` holds
  `tokyo.city.parquet` and `osaka.city.parquet`, `viewer/settings.json` is as shipped,
  and `viewer/index.html` is opened with no parameters
- **THEN** the page shows the list of `../data/baked/` with the maps `osaka` and `tokyo`,
  draws no map, and is marked `list`

#### Scenario: Another folder

- **WHEN** `viewer/index.html?dir=../data/` is opened
- **THEN** the page shows the list of `../data/`, with `baked` among its folders

#### Scenario: Repository served under a path

- **WHEN** the repository is served under a path, so that the viewer page lies at
  `/<prefix>/viewer/index.html`, and the page is opened with no parameters
- **THEN** the list shows the city files of the repository's `data/baked/`, and each of
  them opens

### Requirement: Pieces of a cut line joined

In each line layer the viewer SHALL join the loaded pieces of one `line_key`, in order of
`piece_start_dm`, where a piece ends on a cut (code 1 or 2) and the next starts on one at
the same point: a point the cut added (1) dropped, a vertex on the border (2) kept once,
spans of that vertex alone dropped, equal spans meeting there merged, heights kept. A
piece ending at its line's own end and the next starting at its own start SHALL become
two parts of one line.

#### Scenario: Road across three tiles

- **WHEN** a road with a bridge span, cut into three pieces in three loaded tiles, is drawn
- **THEN** it is drawn as one line with the vertices, spans and heights of the road before
  cutting

#### Scenario: Bridge starting on a border

- **WHEN** a bridge span begins at a vertex of a road lying on the border between two
  loaded tiles
- **THEN** the joined road holds that vertex once and the bridge span from it, and no span
  of one vertex

#### Scenario: Water line of two parts

- **WHEN** a water line of two parts, each crossing a tile border, is loaded from its tiles
- **THEN** it is drawn as one line of two parts equal to the line before cutting

#### Scenario: Same lines as the joined file

- **WHEN** a baked set loaded whole and its joined file are printed by
  `node viewer/tools/dump.mjs --merged`
- **THEN** their segment, water line and wall layers, their buildings, road points and
  trees are equal feature by feature, as the test suite checks for a baked case and for
  every set in `data/baked/`

### Requirement: Buttons that open the bake panel

Under `citybake serve`, the folder list SHALL show a button that opens the bake panel, and a
shown map SHALL show a button "New area here" that opens it with the camera's target as the
point. Neither SHALL be drawn with `?still=1` or under another server, and neither SHALL
cover the back button, the counters or the switches.

#### Scenario: Map under the bake server

- **WHEN** Tokyo is shown under `citybake serve` without `?still=1`
- **THEN** the back button, the counters, the switches and the "New area here" button are
  all fully visible, none covering another

#### Scenario: Map under the standard server

- **WHEN** Tokyo is shown under a static file server without `/api/`
- **THEN** no "New area here" button is drawn, and the page looks as before this change
