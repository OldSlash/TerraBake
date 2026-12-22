# Spec Delta

## MODIFIED Requirements

### Requirement: No partial result

The fetch SHALL write into a temporary folder and move it into place only when every type
of the area has been written. A failed fetch SHALL leave no manifest and no folder named
after the release. An existing release folder SHALL NOT be overwritten unless `--force`
is given.

#### Scenario: Network failure halfway

- **WHEN** the connection fails after three of the types are written
- **THEN** the command exits with code 1, names the type that failed and the temporary folder
  with the three finished types, and `data/raw/<area>/<release>/` does not exist

#### Scenario: Release already fetched

- **WHEN** the area was already fetched from the same release and `--force` is not given
- **THEN** the command fetches nothing, says so, and exits with code 0

## ADDED Requirements

### Requirement: Broken fetch continued

A fetch SHALL take over the types that an earlier fetch of the area finished before it failed,
was cancelled or was killed, when release, source, region and type settings are equal and each
file has its recorded SHA-256. It SHALL request no row group of those types and SHALL name them
in the manifest. The raw files SHALL be those of an unbroken fetch.

#### Scenario: Fetch again after a failure

- **WHEN** a fetch failed after three types and is started again with the same arguments
- **THEN** only the other types are requested, and every raw file has the SHA-256 of an unbroken
  fetch

#### Scenario: Another region

- **WHEN** a fetch failed and the area's outline is changed before the next one
- **THEN** the finished types are removed and every type is fetched

#### Scenario: Damaged file

- **WHEN** a finished type's file was changed after the failure
- **THEN** that type is fetched again and the others are taken over

#### Scenario: Forced fetch

- **WHEN** the next fetch is run with `--force`
- **THEN** every type is fetched
