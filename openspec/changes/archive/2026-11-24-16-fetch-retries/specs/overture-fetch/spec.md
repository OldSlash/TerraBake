## ADDED Requirements

### Requirement: Short network drops are retried

When reading one type fails with a network error (the connection dropped or timed out, or
the service asked to slow down or was unavailable), the fetch SHALL read that type again
after the pauses the settings give, and SHALL stop with the error only after the last
retry fails. Types already read SHALL be kept. Any other error SHALL stop the fetch at
once, as before. The read of the release catalogue SHALL be retried the same way.

#### Scenario: Drop at one type

- **WHEN** reading the building type fails twice with a dropped connection and then succeeds,
  with the default settings
- **THEN** the fetch finishes, its files are the same as those of a fetch without the drops,
  and the types read before the building type were read once

#### Scenario: Drop that lasts

- **WHEN** reading the water type fails four times with a dropped connection, with the
  default settings
- **THEN** the command exits with code 1, names the type and the number of attempts, and
  writes no release folder

#### Scenario: Not a network error

- **WHEN** a file of a type is missing from the release
- **THEN** the fetch stops at that type at once, without a retry

### Requirement: Requests to the bucket retried by the client

Each request to the bucket SHALL be retried by the S3 client up to the number of attempts
the settings give before it counts as failed, with the connect and request timeouts the
settings give.

#### Scenario: Client retries

- **WHEN** the fetch opens the bucket with the default settings
- **THEN** its S3 client is set to up to 10 attempts per request and to the client's own
  timeouts

### Requirement: Retry settings in a file

The fetch SHALL read its retry settings from `fetch.toml` at the repository root, or from
the file given with `--settings`: the client's attempts per request, the retries of a type,
the retries of the catalogue, the pauses before the retries, the catalogue read's timeout
and the S3 client's connect and request timeouts. A missing file or key SHALL mean its
default.

#### Scenario: Defaults

- **WHEN** there is no `fetch.toml`
- **THEN** the fetch uses 10 attempts per request, 3 retries of a type and 3 of the
  catalogue, pauses of 10, 30 and 90 s, 60 s for the catalogue read and the S3 client's own
  timeouts

#### Scenario: Retries changed without code

- **WHEN** `fetch.toml` sets 5 retries of a type with pauses of 2 and 4 s, and reading the
  building type fails four times with a dropped connection
- **THEN** the fetch waits 2, 4, 4 and 4 s, finishes on the fifth attempt, and its
  manifest records the settings used

### Requirement: Retry settings checked

A retry setting of the wrong type or out of range, or an unknown key, SHALL stop the fetch
before any network access, naming the key. When there are more retries than pauses, the
last pause SHALL repeat.

#### Scenario: Bad setting

- **WHEN** `fetch.toml` sets the pauses to a negative number
- **THEN** the command exits with code 1 naming the key, before any network access

### Requirement: Retries are recorded

Every retry SHALL be logged with the type, the attempt, the error and the pause, and the
manifest SHALL list the retries of the run (an empty list when there were none) and the
retry settings used.

#### Scenario: Retries in the manifest

- **WHEN** a fetch finished after two retries of the building type
- **THEN** its manifest lists two retries of the building type with their errors and pauses
