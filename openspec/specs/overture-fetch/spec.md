# overture-fetch Specification

## Purpose

Fetches the raw Overture Maps data of a test area, from one release, into local files
with a manifest, so that every later step works offline on known and checkable input.

## Requirements

### Requirement: Areas are defined in files

Each test area SHALL be defined by one TOML file in `areas/` with its name and its
bounding box in WGS84 degrees (west, south, east, north). The fetch SHALL refuse an area
whose box is empty, inverted or larger than 50 km on a side.

#### Scenario: Unknown area

- **WHEN** `citybake fetch nowhere` is run and `areas/nowhere.toml` does not exist
- **THEN** the command exits with code 1 and names the missing file

#### Scenario: Inverted box

- **WHEN** an area file has its west edge east of its east edge
- **THEN** the fetch refuses it before any network access and names the area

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
