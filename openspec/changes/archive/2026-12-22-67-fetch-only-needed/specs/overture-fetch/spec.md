# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
