# licensing Specification

## Purpose

Keeps the licence duties of the code and of the map data met from the first commit:
what licence the code has, what applies to files baked from map data, and what is owed
to third-party components.

## Requirements

### Requirement: Code licence

The repository SHALL carry a `LICENSE` file with the MIT licence text for the project's
own code.

#### Scenario: Licence file present

- **WHEN** the repository root is listed
- **THEN** `LICENSE` exists and holds the MIT licence with the copyright holder and year

### Requirement: Data licence statement

`DATA-LICENSE.md` SHALL state that the code is under the code licence, that every file
the tool bakes from Overture Maps data is a database under ODbL 1.0 carrying the credits
of its sources, and that the repository holds no map data. It SHALL also state that a
city file is never encrypted or locked and is handed on with its notice next to it, and
where a map drawn from a baked file is credited when shown to other people.

#### Scenario: Statement complete

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it names ODbL 1.0 with its link, says that the credit line of each baked file
  is built from the data's own sources, and says that no map data is in the repository

#### Scenario: Open files and where credit goes

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it says that city files are never encrypted or locked, that whoever hands one
  on hands it on open with its notice, and that a shown map is credited where its viewers
  look for credits (a corner of the map, a start or credits screen, a menu)

### Requirement: Readme states both licences

`README.md` SHALL say in two lines which licence covers the code and which covers baked
files, and SHALL show the form of the credit line.

#### Scenario: Readme read

- **WHEN** `README.md` is read
- **THEN** both licences and the credit line form are given near the top

### Requirement: Third-party notices

`THIRD-PARTY-NOTICES.md` SHALL list every runtime dependency and every bundled component
with its licence. For GEOS, under LGPL-2.1, it SHALL state what is owed whenever GEOS is
handed on with the tool.

#### Scenario: GEOS duties stated

- **WHEN** the notices are read
- **THEN** GEOS is listed with LGPL-2.1, and the duties are stated: the licence text goes
  with it, its version and the place of its source are named, it stays a separate
  library file that can be replaced, and the terms given to the receiver allow changing
  the work for their own use and reverse engineering to debug such changes

### Requirement: Licence fields built from the data

The bake SHALL set every city file's licence to `ODbL-1.0` and build its attribution line
from the datasets named in the `sources` of the features that file holds: a tile from its
own features, a joined file from the joined features. The wording and licence of each
dataset SHALL come from one table in the tool that mirrors Overture's attribution page. No
credit line SHALL be written by hand.

#### Scenario: Two datasets

- **WHEN** the kept buildings of an area come from OpenStreetMap and from a second
  dataset in the table
- **THEN** the attribution line credits both, worded as the table says

#### Scenario: Credit of one tile

- **WHEN** one tile of a set holds only buildings from OpenStreetMap and its neighbour
  also buildings from a second dataset
- **THEN** the first tile's attribution credits OpenStreetMap alone and the second's both

### Requirement: Notice file next to each city file

The bake SHALL write a notice with the ODbL notice and its link, each source with its
licence and feature count, the release, the fetched box, the area, and how the files were
made (tool name and version, settings, where the tool's source is): `NOTICE.txt` per point
set over all its tiles, saying that each tile's credit is in its header, and
`<area>.NOTICE.txt` beside a joined file; the grid's notice is as 'One notice for the
grid' says.

#### Scenario: Notice complete

- **WHEN** a notice file is read
- **THEN** it holds every item listed above, and its feature counts per source add up to
  the features in the files it covers

#### Scenario: Notice of a strip

- **WHEN** a second area is baked into a grid strip folder
- **THEN** the grid's `NOTICE.txt` credits the datasets of both, and the strip folder
  holds no notice

### Requirement: Land cover credit

When a city file holds features from Overture's land cover data, its attribution SHALL
include that dataset's own credit as the attribution table words it: ESA WorldCover under
CC BY 4.0, naming the Copernicus Sentinel data it was made from.

#### Scenario: Forest from land cover

- **WHEN** an area's forest comes from `land_cover`
- **THEN** the file's attribution line and its notice file both carry the ESA WorldCover
  credit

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

The terrain bake SHALL write `terrain.NOTICE.txt` beside a point set's `set.json`,
covering every terrain tile of the set, and `<area>.terrain.NOTICE.txt` beside a joined
terrain file, each with every source used, its licence, its credit and its point count
(each point once), the provider and its version, the date of the fetch, the set's mode,
system and tile edge, the area's box, and how the files were made: tool name and version,
settings, and where the tool's source is.

#### Scenario: Terrain notice complete

- **WHEN** a terrain notice is read
- **THEN** it holds every item listed above, and its point counts per source plus the
  points without data equal the points it covers, each counted once

#### Scenario: Notice of a grid strip

- **WHEN** two areas have been baked with terrain into one grid folder
- **THEN** the grid's terrain notice credits every source any of their tiles lists

### Requirement: Tile sets in the data licence statement

`DATA-LICENSE.md` SHALL state that every tile is a database under ODbL 1.0 carrying its
own credit line in its header, that a set is handed on with its `NOTICE.txt` and
`set.json`, and that a tile handed on alone goes with the notice of its set.

#### Scenario: Statement covers tiles

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it describes tiles and tile sets as above and names where their credits are
  found

### Requirement: Commercial use in the data licence statement

`DATA-LICENSE.md` SHALL state what commercial use the baked files allow: that the tool ships
every licence and credit with the data and the product that shows the data shows the
credits where its users look for them; what ODbL allows for city files and tiles; what
each elevation licence checked allows; and what is not yet settled, naming it.

#### Scenario: Statement on commercial use

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it says that city files may go into a commercial product under ODbL's duties,
  that England's terrain may under the Open Government Licence v3.0 with its credit, and
  that Mapterhorn states no licence of its own for its tiles

### Requirement: Date of reading per elevation entry

An entry of the table of elevation credits SHALL be able to give the date its wording was
read, when it was read after the date of the table; a terrain notice SHALL give that date
beside the entry's page. A notice of sources without such a date SHALL not change.

#### Scenario: London's terrain notice

- **WHEN** the terrain of central London is baked, whose points come from `ukengland`
- **THEN** its notice gives the Environment Agency's credit and licence, the duties of the
  Open Government Licence, and the page of the wording with the date it was read

#### Scenario: Boston's terrain notice

- **WHEN** the terrain of Boston is baked again
- **THEN** its notice is the same text as before this change

### Requirement: Unknown dataset credited by its name

When a kept feature names a dataset that the attribution table does not hold, the bake
SHALL NOT stop: it SHALL credit the dataset by its name as the data gives it, through
Overture, after the table's datasets, and the notice SHALL say that the table has no entry
for it. No feature SHALL be dropped for it.

#### Scenario: New source in a release

- **WHEN** a release adds a building dataset missing from the table
- **THEN** the bake writes its files, the attribution of a tile holding such a building
  ends with that dataset's name "(through Overture Maps)", and the notice names the dataset
  as not in the attribution table

### Requirement: One notice for the grid

The grid folder SHALL hold one `NOTICE.txt`, and with terrain one `terrain.NOTICE.txt`,
for all strips: the licence and its link, every release or provider version and every
dataset or source ever baked into the folder with its licence and credit, and how the
files were made. They SHALL hold no feature or point count, area or tile count, and SHALL
be written without reading a tile of another bake.

#### Scenario: Second area
- **WHEN** an area whose features name a new dataset is baked into the grid folder
- **THEN** `data/baked/grid/NOTICE.txt` credits it beside every earlier one

#### Scenario: Either order
- **WHEN** two areas are baked into an empty grid folder in one order and in the other
- **THEN** both notices have the same SHA-256

### Requirement: GEOS with the native baker

The native baker SHALL call GEOS only as a separate library file that the receiver can
replace. A package holding it SHALL hold GEOS's LGPL-2.1 text and name its version and the
place of its source, and the recorded dependency list SHALL name this use beside GEOS
inside Shapely, with the same duties. The reader's package SHALL hold no GEOS file.

#### Scenario: Baker package

- **WHEN** the native baker's package is staged
- **THEN** the GEOS libraries are files of their own beside the executable, and the
  package's licence folder holds GEOS's licence text

#### Scenario: Reader package

- **WHEN** the reader's package is staged
- **THEN** it holds no GEOS file, and the staging stops with an error if one is found in it

#### Scenario: Recorded list

- **WHEN** the recorded dependency list is read
- **THEN** it names GEOS, called by the native baker as a separate library file, under
  LGPL-2.1, and the duties that apply when it is handed on
