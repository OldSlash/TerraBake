# Spec Delta

## ADDED Requirements

### Requirement: Size of a download before it starts

`citybake fetch --size-only` SHALL print, for the areas and settings given, the release and the
bytes and row groups a fetch with `--force` would request, per type and in total, as JSON. It SHALL
request no row group and SHALL write no raw folder. The footers it reads SHALL be kept for the
fetch that follows.

#### Scenario: Size, then fetch

- **WHEN** an area is asked for with `--size-only` and then fetched from the same release
- **THEN** the bytes printed per type equal the row group bytes the fetch requests for that type,
  and the fetch requests no footer again

#### Scenario: Nothing written

- **WHEN** `--size-only` is given for an area that was never fetched
- **THEN** the command exits with code 0 and `data/raw/<area>/` does not exist

#### Scenario: Another command

- **WHEN** `--size-only` is given to `bake`
- **THEN** the command prints a usage message and exits with code 2
