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
