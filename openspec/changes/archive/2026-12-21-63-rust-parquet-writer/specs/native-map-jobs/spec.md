# Spec Delta

## MODIFIED Requirements

### Requirement: Geometry without GEOS

The native baker SHALL compute its geometry without GEOS: its package SHALL hold no GEOS
library file, and the baker SHALL load no library file for geometry.

#### Scenario: Staged package

- **WHEN** the native package is staged
- **THEN** it holds no `geos*.dll`, and the baker bakes, joins and plans the test suite's
  cases from it

#### Scenario: Libraries loaded

- **WHEN** the baker bakes a case of the test suite
- **THEN** the only library file it loads from beside the executable is DuckDB's

## ADDED Requirements

### Requirement: Parquet written by the baker's own code

The baker SHALL write every Parquet file it makes (city files, terrain files, source tables,
optional fields) with code built into it, loading no library file for it, with the encoding
and compression the file formats state. The decoded content of a file SHALL not depend on
which writer wrote it.

#### Scenario: No Parquet library in the package

- **WHEN** the native package is staged
- **THEN** it holds no `arrow.dll` and no `parquet.dll`

#### Scenario: Committed dumps hold

- **WHEN** the committed fixtures of `testdata/` are written again
- **THEN** the canonical dump of every city and terrain file differs from the committed dump
  only in the byte range and checksum of each row group that its header records

### Requirement: No separately installed runtime

Every program and library in the baker's, the reader's and the desktop packages SHALL load
only library files that are in the same package or part of Windows, so that a package runs on
Windows x64 with nothing else installed; the desktop client's WebView2 Runtime is the one
exception, named in its requirements.

#### Scenario: Imports of the staged files

- **WHEN** `dumpbin /dependents` reads every `.exe` and `.dll` of a staged package
- **THEN** every library it names is in that package or part of Windows

### Requirement: Native libraries from their publishers

Every native library the build fetches SHALL come from its publisher's own release, never
from a package of Python's or another language's package index.

#### Scenario: What the install fetches

- **WHEN** `tools/get-native-deps.ps1` runs into an empty `.tools/`
- **THEN** every address it fetches is a publisher's own release or source repository
  (DuckDB's, and those of the licence texts DuckDB's code cites), and none is a package index
