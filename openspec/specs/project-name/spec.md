# project-name Specification

## Purpose

Keeps one name for the project over its programs, libraries, packages, files and documents, and says
which older names stay because readers of the formats depend on them.

## Requirements

### Requirement: One project name

The project SHALL be named TerraBake in text, titles and the windows and pages it shows, and
`terrabake` where a name is written in lower case: the program `terrabake`, the developer program
`terrabake-dev`, the export's program `terrabake-glb`, and the crates `terrabake-native`,
`terrabake-reader`, `terrabake-client`, `terrabake-glb` and `terrabake-devkit`.

#### Scenario: Version

- **WHEN** `terrabake --version` is run
- **THEN** it prints `terrabake` and the version, and exits with code 0

#### Scenario: Window and page

- **WHEN** the desktop client is opened, or the viewer in a browser
- **THEN** the title of the window or page is TerraBake

### Requirement: Names of the packages

The release archives SHALL be `TerraBake-Windows-x64.zip` with `TerraBake.exe`,
`terrabake-Windows-x64.zip` with `terrabake.exe`, `terrabake_native.dll` and `terrabake.h`,
`terrabake-reader-Windows-x64.zip` with `terrabake_reader.dll` and `terrabake_reader.h`, and
`terrabake-glb-Windows-x64.zip` with `terrabake-glb.exe`, `terrabake_glb.dll` and `terrabake_glb.h`. The
C# wrappers SHALL lie in the namespace `TerraBake`.

#### Scenario: Archives made

- **WHEN** the release archives are made as the documents say
- **THEN** the four archives have these names, and no file in them has an old name

### Requirement: Tool name in baked files

The baker SHALL write `terrabake` as the name of the tool into the header of every city and terrain
file, every `set.json` and every notice. The project's readers SHALL read files that name another
tool as they read their own.

#### Scenario: File baked under the old name

- **WHEN** a city file whose tool is `citybake` is read by the reader library and opened in the
  viewer
- **THEN** both read it without a warning

#### Scenario: Only the name differs

- **WHEN** an area is baked from one fetch with one set of settings before and after the renaming
- **THEN** the canonical dumps of each pair of files differ in the tool's name alone

### Requirement: Format names kept

The formats SHALL keep their names: the header keys and `format` values `citymap` and
`cityterrain`, the endings `.city.parquet` and `.terrain.parquet`, and the first line of the
canonical dumps.

#### Scenario: Reader that knows only the format

- **WHEN** a reader written from the format specifications alone reads a file baked after the
  renaming
- **THEN** it reads it as it read the files before

### Requirement: No old name comes back

A test SHALL search the tracked files for the project's old names and fail, naming the file and
the line, wherever one stands outside the finished OpenSpec changes, the reports, this
specification and the places its list allows with a reason.

#### Scenario: Old name in a document

- **WHEN** a tracked document names the program `citybake`
- **THEN** the test fails and names the document and the line
