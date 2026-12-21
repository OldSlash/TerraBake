# Spec Delta

## ADDED Requirements

### Requirement: Reads pending when the script domain is unloaded

The C# adapter SHALL, before the application domain that holds it is unloaded, cancel every
read it has pending, wait until each has reached a terminal state, and release it, so that
the reader calls no managed code after the unload.

#### Scenario: Domain unloaded during a read

- **WHEN** a host unloads the application domain holding the adapter while three reads are
  pending
- **THEN** the unload ends without a fault, the reader holds no job of that domain, and a
  read started from a new domain succeeds

### Requirement: Commands that write nothing run beside a writer

The native job interface SHALL count as a writer only a command that writes map files or
fetches. `load`, `dump`, `stats` and `inspect` SHALL run while a writer runs, within the
limit on running jobs.

#### Scenario: Statistics during a bake

- **WHEN** a bake is running through the library and a caller starts `stats` on another file
- **THEN** the second job starts at once and ends ready while the bake still runs

#### Scenario: Two writers

- **WHEN** a bake is running and a caller starts a second bake
- **THEN** the second is refused, as before

### Requirement: Native reader reads signed line columns and empty groups

The native reader SHALL read a city file whose `line_key` or `piece_start_dm` column is
stored as signed integers, and one holding a row group of 0 rows, as the reference reader
does, and SHALL give the reference's dump for them.

#### Scenario: Line key stored signed

- **WHEN** a tile whose `line_key` column is a signed 64-bit integer is dumped by the native
  baker
- **THEN** the dump equals that of the reference reader

#### Scenario: Group of no rows

- **WHEN** a city file holds a row group of 0 rows among its groups
- **THEN** both readers read it and their dumps are equal
