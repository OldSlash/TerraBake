# Spec Delta

## MODIFIED Requirements

### Requirement: Errors become one message

An error raised by one of the project's libraries SHALL be printed as one line naming
what failed, after the prefix `citybake: `, and the command SHALL exit with code 1. With
`--debug` the error's whole chain SHALL be printed as well, and its backtrace when
`RUST_BACKTRACE=1` is set.

#### Scenario: Library error without debug

- **WHEN** a subcommand fails with an error of one of the project's libraries
- **THEN** one line describing the error is printed to standard error and the exit code
  is 1

#### Scenario: Library error with debug

- **WHEN** the same failure happens with `--debug`
- **THEN** the error's chain is printed as well and the exit code is still 1

## REMOVED Requirements

### Requirement: Run as a module

**Reason**: The command line was a Python package; the Python packages are removed.
**Migration**: Run the `citybake` program.
