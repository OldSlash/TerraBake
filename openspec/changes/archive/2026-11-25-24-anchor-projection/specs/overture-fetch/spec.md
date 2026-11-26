## MODIFIED Requirements

### Requirement: Areas are defined in files

Each area SHALL be defined by one TOML file with its name, its box in WGS84 degrees (west,
south, east, north), which the fetch takes, and optionally `anchor` (longitude, latitude)
and `size_m` (width, height in metres of the area centred on the anchor). Without them the
anchor SHALL be the box's centre and the size the box's width and height through it,
rounded to whole metres. An empty, inverted or over 50 km box or size, or an anchor
outside the box, SHALL be refused.

#### Scenario: Unknown area

- **WHEN** `citybake fetch nowhere` is run and `areas/nowhere.toml` does not exist
- **THEN** the command exits with code 1 and names the missing file

#### Scenario: Inverted box

- **WHEN** an area file has its west edge east of its east edge
- **THEN** the fetch refuses it before any network access and names the area

#### Scenario: Test areas

- **WHEN** the area files of the five test areas are read
- **THEN** each has its box's centre as `anchor` and `size_m` [10000, 10000]

#### Scenario: Defaults from the box

- **WHEN** an area file holds a name and a box only
- **THEN** its anchor is the box's centre, and its size is the projected distance between
  the box's west and east edges along the anchor's parallel and between its south and
  north edges along the anchor's meridian, each rounded to whole metres

#### Scenario: Anchor outside the box

- **WHEN** an area file's anchor lies west of its box
- **THEN** every command that reads it refuses it before any network access and names the
  area and `anchor`
