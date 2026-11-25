## MODIFIED Requirements

### Requirement: Areas are defined in files

Each area SHALL be defined by one TOML file with its name and its outline: `anchor`
(longitude, latitude) with `size_m` (width and height in metres of the rectangle centred
on the anchor), or `polygon` (longitude, latitude pairs). A file with only a `box` SHALL
take the box's centre as anchor and its width and height through it, rounded to whole
metres, as size. Point mode SHALL need an anchor. No area SHALL be refused for its size.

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

## ADDED Requirements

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
