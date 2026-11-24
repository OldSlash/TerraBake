## ADDED Requirements

### Requirement: Terrain files in the data licence statement

`DATA-LICENSE.md` SHALL state that a terrain file holds no Overture data, carries the
licences and credits of its elevation sources as listed in its header and notice, and is
handed on with its notice next to it; and that a map shown with terrain credits both the
city file's sources and the terrain file's.

#### Scenario: Statement covers terrain

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it describes terrain files as above and names where their credits are found

### Requirement: Elevation credits from one table

The wording, licence, kind and datum of every elevation source SHALL come from one table
in the tool, each entry naming the page of its producer that it follows. GSI's entries
SHALL name GSI as the source and say that its tiles were processed; Copernicus entries
SHALL carry the notice its licence requires.

#### Scenario: Tokyo's credit

- **WHEN** the terrain of Tokyo is baked from GSI
- **THEN** its attribution names GSI's elevation tiles as the source and says they were
  processed, worded as the table gives it

### Requirement: Notice file next to each terrain file

The terrain bake SHALL write `<area>.terrain.NOTICE.txt` with each source used, its
licence, its credit and its point count, the provider and its version, the date of the
fetch, the map box, and how the file was made: tool name and version, settings, and where
the tool's source is.

#### Scenario: Terrain notice complete

- **WHEN** a terrain notice is read
- **THEN** it holds every item listed above, and its point counts per source plus the
  points without data equal the grid's points
