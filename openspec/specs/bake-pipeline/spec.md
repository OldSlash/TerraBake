# bake-pipeline Specification

## Purpose

Defines the bake command: what input it accepts, the order in which every feature passes
through the steps, what it writes, and that the same input always gives the same file.

## Requirements

### Requirement: Bake an area from its fetch

`terrabake bake <area>` SHALL read the latest complete fetch of the area, as named by its
manifest, and SHALL write the area's tile set (`tile-bake`) and, with `[output] join`, its
joined file (`tile-join`) into `data/baked/`, each with its report and notice. With
`--layers` only the named layers are baked.

#### Scenario: Bake after fetch

- **WHEN** an area has a complete fetch and `terrabake bake <area>` is run
- **THEN** its tiles, `set.json`, `report.json` and `NOTICE.txt` exist in
  `data/baked/<area>/` and name the release of the manifest

#### Scenario: No fetch

- **WHEN** the area has no complete fetch
- **THEN** the command exits with code 1 and says that the area must be fetched first

### Requirement: Input is checked before baking

The bake SHALL check that every raw file listed in the manifest exists with its recorded
SHA-256, that every column it reads is present, and that the manifest's fetched box holds
the box the area's tiles widened by the margin need. It SHALL stop before writing anything
when a check fails, naming the release and the file, the column or the area.

#### Scenario: Column missing in a new release

- **WHEN** the building file lacks a column the bake reads
- **THEN** the command exits with code 1 naming the release, the file and the column, and
  writes nothing

#### Scenario: Fetch smaller than the tiles

- **WHEN** an area fetched for 1 000 m tiles and a 3 000 m margin is baked with 2 000 m
  tiles that reach 1 000 m past it
- **THEN** the command exits with code 1 naming the area and saying to fetch it again with
  `--force`, and writes nothing

### Requirement: Fixed order of steps

Every feature SHALL pass the steps in this order: decode, densify long edges, project,
place span boundaries and set heights where the layer has them, filter by metric rules,
finish whole (lines simplified, rounded and cleaned; polygons rounded and repaired;
buildings and points finished), cut into tiles by the `tile-grid` rules, sort, encode. A
joined file then joins, assigns to blocks, sorts and encodes.

#### Scenario: Filter after projection

- **WHEN** a building's footprint is tested against the minimum area
- **THEN** the area is measured in projected metres on the whole footprint, before
  simplification and before it goes to a tile

#### Scenario: Heights before clipping

- **WHEN** a ramp onto a deck inside the area starts on a segment outside the area
- **THEN** the heights are set on the whole segments before any cut, and the pieces of the
  ramp in the area's tiles keep their heights

#### Scenario: Densified before projecting

- **WHEN** a forest polygon has an edge 3 km long
- **THEN** the edge is divided into three pieces in degrees, and only then projected

#### Scenario: Lines simplified before cutting

- **WHEN** a river crosses three tiles
- **THEN** it is simplified once as a whole line, and its three pieces hold only vertices
  of that line and the cut points

### Requirement: Reproducible output

The same raw files, area file and settings SHALL give byte-identical tiles, side files,
`set.json` files, notices and joined files on every run and on every system, Windows and
Linux among them, whatever the chunk size and the order of the raw rows. Output order
SHALL NOT depend on the order of sets or on parallel work.

#### Scenario: Bake twice

- **WHEN** an area is baked twice with the same settings
- **THEN** every tile, side file and `set.json` have the same SHA-256 in both bakes

#### Scenario: Baked on Windows and on Linux

- **WHEN** Tokyo's 1 000 m point set and its joined file are baked from the same fetch,
  area file and settings on Windows and on Linux
- **THEN** every tile, side file, id file, `set.json`, the notices and the joined file
  have the same SHA-256, and the reports are equal once their step times, memory peaks and
  the geodesic check of span boundaries (`placement_error_m`) are left out

### Requirement: Order inside a block

Features of a layer inside a block SHALL be sorted by the Morton code of their
bounding-box centre on a grid of the coordinate unit, and by their Overture id where two
codes are equal.

#### Scenario: Ties broken

- **WHEN** two buildings in a block have the same Morton code
- **THEN** the one with the smaller Overture id comes first

### Requirement: Ids on request

With `--ids` the bake SHALL also write, per tile and for a joined file, a side file listing
the Overture id of every feature in file order, per layer: a cut line's id on each of its
pieces, a merged polygon's smallest id. The city files themselves SHALL NOT hold Overture
ids.

#### Scenario: Side file matches

- **WHEN** a bake runs with `--ids`
- **THEN** each tile's id file has exactly one id per feature of that tile, in file order

#### Scenario: Joined ids

- **WHEN** a set baked with `--ids` is joined
- **THEN** the joined id file has exactly one id per feature of the joined file
