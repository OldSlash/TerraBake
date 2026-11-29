# citybake-cli Specification

## Purpose

Defines the `citybake` command line: how it is started, how it reports its version and
usage, and how errors reach the user. Each later change adds its subcommand here.

## Requirements

### Requirement: Version and help

The command `citybake` SHALL print its version with `--version` and its usage with
`--help`, and SHALL exit with code 0 in both cases.

#### Scenario: Version

- **WHEN** `citybake --version` is run
- **THEN** it prints the tool name and the version from the project metadata and exits
  with code 0

#### Scenario: Help lists subcommands

- **WHEN** `citybake --help` is run
- **THEN** it prints the usage and the list of subcommands available in this build

### Requirement: Usage errors

A missing or unknown subcommand or a wrong argument SHALL print a short usage message to
standard error and exit with code 2.

#### Scenario: Unknown subcommand

- **WHEN** `citybake nosuchcommand` is run
- **THEN** a usage message is printed to standard error and the exit code is 2

### Requirement: Errors become one message

An error raised by one of the project's libraries SHALL be printed as one line naming
what failed, without a traceback, and the command SHALL exit with code 1. With
`--debug` the full traceback SHALL be printed as well.

#### Scenario: Library error without debug

- **WHEN** a subcommand fails with an error of one of the project's libraries
- **THEN** one line describing the error is printed to standard error and the exit code
  is 1

#### Scenario: Library error with debug

- **WHEN** the same failure happens with `--debug`
- **THEN** the traceback is printed as well and the exit code is still 1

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
