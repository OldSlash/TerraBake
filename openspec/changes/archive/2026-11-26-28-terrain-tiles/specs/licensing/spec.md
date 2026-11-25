## MODIFIED Requirements

### Requirement: Terrain files in the data licence statement

`DATA-LICENSE.md` SHALL state that a terrain file or terrain tile holds no Overture data,
carries the licences and credits of its elevation sources as listed in its header and
notice, and is handed on with its notice next to it, a tile with its set's terrain
notice; and that a map shown with terrain credits both the city files' sources and the
terrain files'.

#### Scenario: Statement covers terrain

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it describes terrain files and terrain tiles as above and names where their
  credits are found

### Requirement: Notice file next to each terrain file

The terrain bake SHALL write `terrain.NOTICE.txt` beside a set's `index.json`, covering
every terrain tile the index lists, and `<area>.terrain.NOTICE.txt` beside a joined
terrain file, each with every source used, its licence, its credit and its point count
(each point once), the provider and its version, the date of the fetch, the set's mode,
system and tile edge, the area's box, and how the files were made: tool name and version,
settings, and where the tool's source is.

#### Scenario: Terrain notice complete

- **WHEN** a terrain notice is read
- **THEN** it holds every item listed above, and its point counts per source plus the
  points without data equal the points it covers, each counted once

#### Scenario: Notice of a grid strip

- **WHEN** two areas have been baked into the same grid strip
- **THEN** the strip's terrain notice covers the terrain tiles of both, and credits every
  source any of them lists
