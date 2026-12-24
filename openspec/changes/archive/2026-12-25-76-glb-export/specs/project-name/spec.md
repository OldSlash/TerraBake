# Spec Delta

## MODIFIED Requirements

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
