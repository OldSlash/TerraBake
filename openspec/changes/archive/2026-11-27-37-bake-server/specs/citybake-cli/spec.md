# Spec Delta

## ADDED Requirements

### Requirement: Output folder apart from the raw data

`bake`, `join` and `bake-terrain` SHALL take `--baked-dir DIR`, `<data-dir>/baked` by
default, and SHALL read and write in it every file that the other capabilities place under
`data/baked/`; the raw data SHALL still be read from `<data-dir>/raw/`. Without the option
every command SHALL write what it wrote before this change, where it wrote it.

#### Scenario: Tokyo into another folder

- **WHEN** `citybake bake tokyo --baked-dir data/baked-api` and then
  `citybake join tokyo --baked-dir data/baked-api` are run
- **THEN** `data/baked-api/tokyo/` and `data/baked-api/tokyo.city.parquet` exist, equal to
  the set and the joined file in `data/baked/` by SHA-256, and nothing in `data/baked/`
  changed

#### Scenario: Grid strips into another folder

- **WHEN** the grid test areas are baked with `--baked-dir data/baked-graph` and the road
  graph on
- **THEN** the strips are written to `data/baked-graph/grid/`, and the strips in
  `data/baked/grid/` are neither read nor changed

### Requirement: Run as a module

`python -m citybake_cli` SHALL run the command line as `citybake` runs it, with the same
arguments, output and exit codes.

#### Scenario: Version through the module

- **WHEN** `python -m citybake_cli --version` is run
- **THEN** it prints what `citybake --version` prints and exits with code 0
