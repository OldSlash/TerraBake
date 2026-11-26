## ADDED Requirements

### Requirement: Views on tile corners

Each test area SHALL have named views aimed at a corner of its 1 000 m tiles where a
landmark crosses a tile border, written by `tools/find_views.py` from the fetched data:
Tokyo `seam-expressway` (the Inner Circular Route), Boston `seam-river` (the Charles
River) and `seam-harbour` (Fort Point Channel), Bangkok `seam-river` (the Chao Phraya),
Osaka `seam-river` (the Dojima River) and Kamikōchi `seam-switchback` (a switchback
trail), each recording its landmark as the other views do.

#### Scenario: Corner views exist

- **WHEN** `views.json` is read by its test
- **THEN** the target of each of these views, projected with its area's system, lies
  within 0.1 m of a corner of the area's 1 000 m tiles that is shared by four of its tiles,
  and its camera lies between 550 and 650 m from its target

#### Scenario: Landmark across a border

- **WHEN** the landmark of a corner view is read from the fetched data by its test
- **THEN** it crosses a tile border less than 500 m from the view's corner

### Requirement: Screenshots of tile sets

`node viewer/tools/shoot.mjs --set` SHALL shoot each requested view on its area's tile
set, the `set` that `viewer/views.json` names for the area, skipping areas without a baked
set, under the same picture names as without it; `--tiles` SHALL open each view with
`&tiles=1`. For a set, `shots.json` SHALL record the index's link, its SHA-256 and the
tiles loaded, and `--compare` SHALL leave out the counters box as well as the credit strip.

#### Scenario: Views of the sets

- **WHEN** `node viewer/tools/shoot.mjs --all --set --run 27/set` runs with the sets of the
  test areas baked
- **THEN** one PNG per named view is written under `data/screens/27/set/`, and
  `shots.json` names each view's index, its SHA-256 and its 100 tiles

#### Scenario: Compared with the joined file's shots

- **WHEN** the same run is given `--compare data/screens/27/joined`
- **THEN** each record counts the pixels that differ from the joined file's picture of the
  same name outside the credit strip and the counters box, and any such pixel fails the
  view

### Requirement: Tile sets against joined files

Every named view of every test area SHALL be shot on its tile set and on its joined file,
plain, with markings and in the height-source colouring, and each set's picture compared
with its joined file's. A pixel that differs outside the credit strip and the counters box,
or a difference in draw calls, SHALL fail the view until its cause is found and removed.

#### Scenario: Difference along a border

- **WHEN** a set's picture differs from its joined file's along a tile border
- **THEN** the view fails, and the record names the border, the layer and the cause

### Requirement: Seam items

Each view of a set SHALL be judged, besides the general checks and its area's items, on
its pictures with and without `&tiles=1`: no line, gap, step or overlap along a tile
border; ribbons, markings, water lines and walls continuous across it; no portal, end face
or cap at a border; decks and trenches continuous across it; buildings that reach past
their tile whole and once; trees continuous, none on a neighbouring tile's road or
building; the borders where the view's corner puts them.

#### Scenario: Portal at a border

- **WHEN** a picture of a set shows a dark portal or a wall end face where a road, trench
  or wall crosses a tile border
- **THEN** the view fails and the record names the place

#### Scenario: Dashes broken at a border

- **WHEN** a picture of a set with markings shows a centre line whose dashes start anew at
  a tile border
- **THEN** the view fails and the record names the place

### Requirement: Tile sets in the record

The change's `acceptance.md` SHALL hold one row per view of every test area for its set
and its joined file, with the differing pixels and, for both, the tiles loaded, draw
calls, triangles, geometry bytes and time to the ready mark; per area the set's tiles and
bytes against the joined file; for a set larger than the window, the tiles held, draw
calls, triangles, geometry and frame time where it was looked at, and the time to load new
tiles.

#### Scenario: Record complete

- **WHEN** `acceptance.md` is read after the sets are judged
- **THEN** it has a row for every view on its set and on its joined file, and the per-area
  figures listed above

#### Scenario: Local areas by address

- **WHEN** Kobe's set and the 100 × 100 km Bangkok set are looked at
- **THEN** the record gives the address of every view looked at, its verdict against the
  seam items, and for the Bangkok set the figures listed above
