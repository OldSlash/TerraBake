# Spec Delta

## ADDED Requirements

### Requirement: Packages checked before a release

Before a release is handed on, the baker's, the reader's and the desktop packages SHALL be
staged from one tree, each as an archive whose SHA-256 is recorded beside it, and the suites
that run a package SHALL run on the staged copies, not on the build folder.

#### Scenario: Suites on the staged copies

- **WHEN** the release is checked
- **THEN** the Node tests of the native program, the managed C# programs and the desktop
  client's hidden check run on files of the staged packages, with no developer tool on the
  path where the suite allows it, and all pass

#### Scenario: Reader alone

- **WHEN** the reader package is put in a folder with tile files and nothing of the baker
- **THEN** a C# host reads typed layers and a pinned snapshot through it

#### Scenario: Digests beside the archives

- **WHEN** the archives of the release are listed
- **THEN** a file beside them gives the SHA-256 of each, equal to the archive's own

### Requirement: Real data through the staged baker

Before a release is handed on, the staged baker SHALL bake the five test areas in point mode
with terrain and the grid strips, and its files SHALL equal those of the last accepted bakes,
the reports' run figures aside; every other difference SHALL be listed with its cause.

#### Scenario: Equal to the accepted bake

- **WHEN** the staged baker bakes Tokyo's point set with terrain into a fresh folder
- **THEN** `citybake-dev compare` against the accepted set finds no file that differs but by
  the reports' times and memory figures

#### Scenario: Seams of the strips

- **WHEN** the staged baker has baked the grid strips
- **THEN** `citybake-dev seams` finds no failing border
