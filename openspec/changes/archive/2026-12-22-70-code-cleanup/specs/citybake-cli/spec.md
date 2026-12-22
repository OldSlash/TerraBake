# Spec Delta

## MODIFIED Requirements

### Requirement: Usage errors

A missing or unknown subcommand, a wrong argument, or a flag the subcommand does not read SHALL
print a short usage message to standard error and exit with code 2, before anything is read or
written.

#### Scenario: Unknown subcommand

- **WHEN** `citybake nosuchcommand` is run
- **THEN** a usage message is printed to standard error and the exit code is 2

#### Scenario: Flag of another command

- **WHEN** `citybake join tokyo --port 9` is run
- **THEN** the message names `--port` and `join`, the exit code is 2 and no file is written

#### Scenario: Flags of a panel run

- **WHEN** the panel starts a run with every option its settings description lists for a step
- **THEN** no step is refused for a flag
