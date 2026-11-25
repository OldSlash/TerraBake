# overture-fetch Specification

## Purpose

Fetches the raw Overture Maps data of a test area, from one release, into local files
with a manifest, so that every later step works offline on known and checkable input.

## Requirements

### Requirement: Areas are defined in files

Each area SHALL be defined by one TOML file with its name, its box in WGS84 degrees (west,
south, east, north), which the fetch takes, and optionally `anchor` (longitude, latitude)
and `size_m` (width, height in metres of the area centred on the anchor). Without them the
anchor SHALL be the box's centre and the size the box's width and height through it,
rounded to whole metres. An empty, inverted or over 50 km box or size, or an anchor
outside the box, SHALL be refused.

#### Scenario: Unknown area

- **WHEN** `citybake fetch nowhere` is run and `areas/nowhere.toml` does not exist
- **THEN** the command exits with code 1 and names the missing file

#### Scenario: Inverted box

- **WHEN** an area file has its west edge east of its east edge
- **THEN** the fetch refuses it before any network access and names the area

#### Scenario: Test areas

- **WHEN** the area files of the five test areas are read
- **THEN** each has its box's centre as `anchor` and `size_m` [10000, 10000]

#### Scenario: Defaults from the box

- **WHEN** an area file holds a name and a box only
- **THEN** its anchor is the box's centre, and its size is the projected distance between
  the box's west and east edges along the anchor's parallel and between its south and
  north edges along the anchor's meridian, each rounded to whole metres

#### Scenario: Anchor outside the box

- **WHEN** an area file's anchor lies west of its box
- **THEN** every command that reads it refuses it before any network access and names the
  area and `anchor`

### Requirement: One release for everything fetched together

The fetch SHALL read the current release id from the `latest` field of Overture's STAC
catalogue once per run and SHALL fetch every type of every area of that run from that
release. The release id SHALL be recorded in the manifest.

#### Scenario: Several areas in one run

- **WHEN** `citybake fetch --all` is run
- **THEN** every manifest written by the run names the same release id

### Requirement: Types and columns kept

The fetch SHALL write ten types per area: building, building_part, segment, connector,
water, place, land, land_cover, land_use and infrastructure. It SHALL keep every column,
add the geometry as plain WKB bytes, and add a JSON text copy of each nested column the
bake reads: `road_flags`, `rail_flags`, `level_rules`, `subclass_rules`, `width_rules`,
`connectors`, `access_restrictions` and `sources` of segments, `source_tags` of land use,
and `sources` of every other type.

#### Scenario: Columns present

- **WHEN** a fetched segment file is opened
- **THEN** it has every column of the release's segment schema, a WKB geometry column, and
  one JSON text column for each of the eight nested segment columns named above

#### Scenario: Land use tags copied

- **WHEN** a fetched land use file is opened
- **THEN** it has a JSON text copy of `source_tags` beside the copy of `sources`

#### Scenario: Infrastructure present

- **WHEN** a fetch of an area has finished
- **THEN** the release folder holds `infrastructure.parquet` with every column of the
  release's infrastructure schema, a WKB geometry column and a JSON text copy of
  `sources`, and the manifest lists it with its row count and SHA-256

### Requirement: Box overlap, not containment

A feature SHALL be fetched when its bounding box overlaps the area's box on all four
sides, so that features crossing the box edge are kept whole.

#### Scenario: Feature crossing the edge

- **WHEN** a road segment starts inside the area's box and ends outside it
- **THEN** the segment is in the fetched file with its full geometry

#### Scenario: Feature outside

- **WHEN** a feature's bounding box lies entirely west of the area's box
- **THEN** it is not in the fetched file

### Requirement: Output and manifest

The fetch SHALL write `data/raw/<area>/<release>/<type>.parquet` for each type and a
`manifest.json` holding the release, the box, the row count and SHA-256 of each file,
the DuckDB and tool versions, and the time and bytes the fetch took.

#### Scenario: Manifest matches files

- **WHEN** a fetch has finished
- **THEN** for each type the manifest's row count equals the rows in its file and its
  SHA-256 equals the file's hash

### Requirement: No partial result

The fetch SHALL write into a temporary folder and move it into place only when every type
of the area has been written. A failed fetch SHALL leave no manifest and no folder named
after the release. An existing release folder SHALL NOT be overwritten unless `--force`
is given.

#### Scenario: Network failure halfway

- **WHEN** the connection fails after three of the nine types are written
- **THEN** the command exits with code 1, names the type that failed, and
  `data/raw/<area>/<release>/` does not exist

#### Scenario: Release already fetched

- **WHEN** the area was already fetched from the same release and `--force` is not given
- **THEN** the command fetches nothing, says so, and exits with code 0

### Requirement: Anonymous access

The fetch SHALL read the public bucket without credentials and SHALL NOT pass any AWS
credentials found in the environment to the bucket.

#### Scenario: Credentials in the environment

- **WHEN** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are set in the shell
- **THEN** the fetch still reads the bucket anonymously and the run succeeds

### Requirement: Row groups are skipped

For each type the fetch SHALL store the query plan with its measured statistics once per
run, so that it can be seen that row groups outside the box were skipped.

#### Scenario: Plan stored

- **WHEN** a fetch has finished
- **THEN** the release folder holds one stored plan per type, naming the row groups read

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
