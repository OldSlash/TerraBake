# overture-fetch Specification

## Purpose

Fetches the raw Overture Maps data of a test area, from one release, into local files
with a manifest, so that every later step works offline on known and checkable input.

## Requirements

### Requirement: Areas are defined in files

Each area SHALL be defined by one TOML file with its name and its outline: `anchor`
(longitude, latitude) with `size_m` (width and height in metres of the rectangle centred
on the anchor), or `polygon` (longitude, latitude pairs). A file with only a `box` SHALL
take the box's centre as anchor and its width and height through it, rounded to whole
metres, as size. Point mode SHALL need an anchor. No area SHALL be refused for its size.

#### Scenario: Unknown area

- **WHEN** `terrabake fetch nowhere` is run and `areas/nowhere.toml` does not exist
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

#### Scenario: Polygon area

- **WHEN** an area file holds `anchor` and a `polygon` of five points around a river bend
- **THEN** the area is the polygon, and its tiles are counted from the anchor in point mode

#### Scenario: Polygon without an anchor in point mode

- **WHEN** an area file holds a `polygon` and no `anchor`, and the settings ask for point
  mode
- **THEN** the command exits with code 1 naming the area and `anchor`; in grid mode the
  same file is accepted

#### Scenario: Large area accepted

- **WHEN** an area file gives `size_m` [100000, 100000]
- **THEN** it is accepted, and the size warning of `tile-bake` is printed

### Requirement: One release for everything fetched together

The fetch SHALL read the current release id from the `latest` field of Overture's STAC
catalogue once per run and SHALL fetch every type of every area of that run from that
release. The release id SHALL be recorded in the manifest.

#### Scenario: Several areas in one run

- **WHEN** `terrabake fetch --all` is run
- **THEN** every manifest written by the run names the same release id

### Requirement: Types and columns kept

The fetch SHALL write per area the seven types the bake reads: building, segment, water,
land, land_cover, land_use and infrastructure; and place, connector and building_part as
"Types fetched on request" says. It SHALL keep every column, add the geometry as plain WKB
bytes, and add a JSON text copy of each nested column the bake reads: `road_flags`,
`rail_flags`, `level_rules`, `subclass_rules`, `width_rules`, `connectors`,
`access_restrictions` and `sources` of segments, `source_tags` of land use, and `sources` of
every other type.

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

#### Scenario: Default types

- **WHEN** an area is fetched with the shipped `fetch.toml` and `bake.toml`
- **THEN** the release folder and the manifest hold the seven types and no other, and no row
  group of place, connector or building_part is requested

### Requirement: Box overlap, not containment

A feature SHALL be fetched when its bounding box overlaps the fetch region's box (see
"Fetch region") on all four sides, so that features crossing its edge are kept whole.

#### Scenario: Feature crossing the edge

- **WHEN** a road segment starts inside the area and ends outside the fetch region's box
- **THEN** the segment is in the fetched file with its full geometry

#### Scenario: Feature outside

- **WHEN** a feature's bounding box lies entirely west of the fetch region's box
- **THEN** it is not in the fetched file

### Requirement: Output and manifest

The fetch SHALL write `data/raw/<area>/<release>/<type>.parquet` for each type and a
`manifest.json` holding the release, the fetched box, the area's outline, the tile
settings and margin the region was made from, the row count and SHA-256 of each file, the
DuckDB and tool versions, the time and bytes the fetch took, and the peak of Arrow's
allocator.

#### Scenario: Manifest matches files

- **WHEN** a fetch has finished
- **THEN** for each type the manifest's row count equals the rows in its file and its
  SHA-256 equals the file's hash

#### Scenario: Region recorded

- **WHEN** Tokyo is fetched with `--margin 6000`
- **THEN** its manifest gives the anchor, the size, point mode, 1 000 m tiles, the margin
  6 000 m and the fetched box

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

### Requirement: Polygon areas checked

A `polygon` SHALL be refused, naming the area and `polygon`, before any network access when
it has fewer than three distinct points, crosses itself, holds a longitude or latitude out
of range, or spans 180° of longitude or more.

#### Scenario: Polygon crossing itself

- **WHEN** an area's polygon is a figure of eight
- **THEN** the command exits with code 1 naming the area and `polygon`

### Requirement: Fetch region

The fetch SHALL take the area's tiles, by the `[tiles]` settings of the bake settings file
(`--bake-settings`, default `bake.toml`), widened on every side by `[tiles] margin_m` or by
`--margin`, and fetch the smallest box in degrees holding that outline, its points at most
100 m apart taken through the inverse of the tiles' system.

#### Scenario: Tokyo with the defaults

- **WHEN** Tokyo is fetched with the shipped settings
- **THEN** the fetched box holds the square of 16 × 16 km around Tokyo's anchor in its
  system, and no point of the box lies more than 100 m outside that square

#### Scenario: Wider margin

- **WHEN** Tokyo is fetched with `--margin 6000`
- **THEN** the fetched box holds the square of 22 × 22 km around the anchor

### Requirement: Raw rows ordered by place

Each fetched file SHALL hold its rows ordered by the Morton code of the centre of their
bounding box on a fixed grid over the whole world, then by id, in row groups of at most
16 384 rows whose statistics give the extremes of the bounding boxes, so that a reader of
part of the area skips the other row groups.

#### Scenario: Building file of Tokyo

- **WHEN** Tokyo's fetched building file is read
- **THEN** its rows follow that order, no row group holds more than 16 384 rows, and each
  row group's statistics give the minimum and maximum of `bbox.xmin`, `bbox.xmax`,
  `bbox.ymin` and `bbox.ymax`

### Requirement: Fetch in bounded memory

The remote read of a type SHALL write the fetched rows to the local work file batch by
batch and SHALL NOT hold a whole type in memory, so that the fetch's memory does not grow
with the area.

#### Scenario: Large area

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched
- **THEN** the fetch finishes on the owner's machine, and its manifest's peak of Arrow's
  allocator is below the Arrow size of its largest type

### Requirement: An existing fetch must cover the tiles

An area already fetched from the current release SHALL be skipped only when its fetched
box holds the box this fetch would take; otherwise, without `--force`, the fetch SHALL
stop before any network access, naming the area and saying to run it with `--force`.

#### Scenario: Margin widened

- **WHEN** an area fetched with a margin of 3 000 m is fetched again with `--margin 6000`
  and without `--force`
- **THEN** the command exits with code 1 naming the area and `--force`, and the existing
  fetch is unchanged

### Requirement: Area given as grid tiles

An area file MAY give `tiles`, a list of `[strip, i, j]`, instead of an outline, for grid
mode. The area's tiles SHALL be exactly those listed, and the fetch region and the bake SHALL
take them as they take the tiles of an outline. It SHALL be refused, naming the area and
`tiles`, in point mode, beside `anchor`, `size_m`, `polygon` or `box`, with an empty list,
with a strip outside −180 to 179, and with an entry that repeats another.

#### Scenario: Two tiles
- **WHEN** an area file lists the tiles `[139, 0, 0]` and `[139, 1, 0]` and is baked in grid
  mode
- **THEN** exactly those two tiles are baked

#### Scenario: Point mode
- **WHEN** an area file holds `tiles` and the settings ask for point mode
- **THEN** the command exits with code 1 naming the area and `tiles`

#### Scenario: Repeated tile
- **WHEN** an area file lists one tile twice
- **THEN** the command exits with code 1 naming the area and the tile, before any network
  access

### Requirement: Reuse validated remote metadata
World planning and subsequent piece fetches SHALL reuse validated source Parquet footers across work on unchanged objects. Reuse SHALL require matching source, release, type, key, length and reliable object identity. Unverifiable, stale, incomplete or corrupt entries SHALL be bypassed or refreshed before their ranges are used. Existing raw data verification SHALL remain in effect.

#### Scenario: Several pieces share the same files
- **WHEN** a plan and successive piece fetches use the same validated remote objects and the footer cache is intact
- **THEN** the later fetches request no further footer bodies for those objects and produce the same raw records and baked tile hashes as cold fetches

#### Scenario: Replacement of identical length
- **WHEN** an object's validator changes while its key, length and release remain unchanged
- **THEN** the next use refreshes its metadata and any dependent planning summary before selecting ranges

#### Scenario: Interrupted cache write
- **WHEN** a fetch leaves a truncated cache entry or a remote object lacks a reliable validator
- **THEN** a later fetch reads trusted source metadata or reports an error without publishing a partial result

### Requirement: Distinguish estimated and transferred bytes
The fetch report SHALL distinguish cold planning estimates, footer cache hits, actual source metadata bytes and actual group bytes. It SHALL describe treatment of suffix reads and retries so a controlled server's response body counts can be reconciled with the report. Cache reuse SHALL preserve the cold planning budget and selected tiles.

#### Scenario: Warm fetch with retry
- **WHEN** an instrumented test server replays identical source objects and a group request needs a retry
- **THEN** reported transfer counters account for the response body bytes delivered on each attempt, cached metadata contributes no transfer bytes and the cold estimate is unchanged

### Requirement: Types fetched on request

The fetch SHALL also write each type that `[types] extra` of `fetch.toml` names, of
`connector`, `building_part` and `place`, and SHALL write `place` whenever the bake settings
given to it turn `places` or `operating_status` on. Another name SHALL stop the fetch before any
network access.

#### Scenario: Places turned on

- **WHEN** an area is fetched with bake settings that turn `places` on
- **THEN** the release folder also holds `place.parquet`

#### Scenario: Connectors asked for

- **WHEN** `fetch.toml` sets `[types] extra` to `["connector"]`
- **THEN** the release folder also holds `connector.parquet`

#### Scenario: Existing fetch without a wanted type

- **WHEN** an area fetched without `place` is fetched again from the same release with
  `places` on and without `--force`
- **THEN** the command exits with code 1 naming the area, `place` and `--force`, and the
  existing fetch is unchanged

### Requirement: Files chosen by the catalogue's boxes

When reading a remote release, the fetch SHALL take from the release catalogue the box of each
source file of a type and SHALL read no footer of a file whose box, widened by 0.001° on every
side, lies outside every region of the run, except the type's first file. The rows written, and
their order, SHALL be those of a fetch that reads every footer.

#### Scenario: Small area

- **WHEN** a small area is fetched from a release none of whose footers is cached
- **THEN** its raw files have the same rows in the same order as those of a fetch that reads
  every footer, and the manifest's footer bytes are only those of the files read

#### Scenario: Region at the antimeridian

- **WHEN** a region reaches 180° and a file's footer reaches 180.0002° where its catalogue box
  ends at 180°
- **THEN** the file's footer is read

### Requirement: Every footer read without a usable catalogue

The fetch SHALL read every footer of a type when the catalogue gives no box for it, when its
boxes do not match the listed files one to one, or when a footer that was read reaches outside
its file's widened box. It SHALL NOT fail for that reason, and the type's plan and the manifest
SHALL say that every footer was read and why.

#### Scenario: Catalogue without the type

- **WHEN** the catalogue answers 404 for a type's collection
- **THEN** the fetch reads every footer of that type, finishes, and its manifest gives the reason

#### Scenario: Box that does not hold its file

- **WHEN** a footer that was read holds a row group outside its file's widened box
- **THEN** every footer of the type is read before any row group is chosen

### Requirement: Files left out recorded

The manifest SHALL give per type the number of source files listed, the number whose footer was
read and the number left out by the catalogue's boxes, and the type's plan SHALL state the same
numbers.

#### Scenario: Numbers add up

- **WHEN** a fetch from the bucket has finished
- **THEN** for every type the files read and the files left out add up to the files listed

### Requirement: Download limits in a file

`[download]` of `fetch.toml` SHALL set the footers and the row groups requested at a time, the
size of a batch of row groups, the memory of the sort and of its second try, and the bucket's
region. A missing key SHALL mean its default (12, 8, 32 MiB, 384 MB, 768 MB, `us-west-2`); a
value out of range SHALL stop the fetch before any network access, naming the key. No value
SHALL change a row written or its order.

#### Scenario: No section

- **WHEN** `fetch.toml` has no `[download]`
- **THEN** the fetch uses the defaults and its manifest records them

#### Scenario: Retry memory below the first

- **WHEN** `sort_memory_retry_mb` is below `sort_memory_mb`
- **THEN** the command exits with code 1 naming `download.sort_memory_retry_mb`, before any
  network access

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

### Requirement: Size of a download before it starts

`terrabake fetch --size-only` SHALL print, for the areas and settings given, the release and the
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
