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
of its sources, and that the repository holds no map data.

#### Scenario: Statement complete

- **WHEN** `DATA-LICENSE.md` is read
- **THEN** it names ODbL 1.0 with its link, says that the credit line of each baked file
  is built from the data's own sources, and says that no map data is in the repository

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
