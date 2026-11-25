# bake-pipeline Specification

## Purpose

Defines the bake command: what input it accepts, the order in which every feature passes
through the steps, what it writes, and that the same input always gives the same file.

## Requirements

### Requirement: Bake an area from its fetch

`citybake bake <area>` SHALL read the latest complete fetch of the area, as named by its
manifest, and SHALL write the city file, the bake report and the notice file into
`data/baked/`. With `--layers` only the named layers are baked.

#### Scenario: Bake after fetch

- **WHEN** an area has a complete fetch and `citybake bake <area>` is run
- **THEN** the city file, `<area>.report.json` and `<area>.NOTICE.txt` exist in
  `data/baked/` and name the release of the manifest

#### Scenario: No fetch

- **WHEN** the area has no complete fetch
- **THEN** the command exits with code 1 and says that the area must be fetched first

### Requirement: Input is checked before baking

The bake SHALL check that every raw file listed in the manifest exists with its recorded
SHA-256, and that every column it reads is present. It SHALL stop before writing anything
when a check fails, naming the release and the file or column.

#### Scenario: Column missing in a new release

- **WHEN** the building file lacks a column the bake reads
- **THEN** the command exits with code 1 naming the release, the file and the column, and
  writes nothing

### Requirement: Fixed order of steps

Every feature SHALL pass the steps in this order: decode, densify long edges, project,
place span boundaries and set heights where the layer has them, clip, filter by metric
rules, simplify, round, clean, validate, set winding, assign to a block, sort, encode.

#### Scenario: Filter after projection

- **WHEN** a building's footprint is tested against the minimum area
- **THEN** the area is measured in projected metres, after clipping and before
  simplification

#### Scenario: Heights before clipping

- **WHEN** a ramp onto a deck inside the area starts on a segment outside the area
- **THEN** the heights are set on the whole segments before clipping, and the part of the
  ramp inside the area keeps its heights

#### Scenario: Densified before projecting

- **WHEN** a forest polygon has an edge 3 km long
- **THEN** the edge is divided into three pieces in degrees, and only then projected

### Requirement: Reproducible output

The same raw files, area file and settings SHALL give a byte-identical city file on every
run and on every system, Windows and Linux among them. Output order SHALL NOT depend on
the order of sets or on parallel work.

#### Scenario: Bake twice

- **WHEN** an area is baked twice with the same settings
- **THEN** the two city files have the same SHA-256

#### Scenario: Baked on Windows and on Linux

- **WHEN** Tokyo is baked from the same fetch, area file and settings on Windows and on
  Linux
- **THEN** the two city files, notices and id files have the same SHA-256, and the two
  reports are equal once their step times, memory peaks and the geodesic check of span
  boundaries (`placement_error_m`) are left out

### Requirement: Order inside a block

Features of a layer inside a block SHALL be sorted by the Morton code of their
bounding-box centre on a grid of the coordinate unit, and by their Overture id where two
codes are equal.

#### Scenario: Ties broken

- **WHEN** two buildings in a block have the same Morton code
- **THEN** the one with the smaller Overture id comes first

### Requirement: Ids on request

With `--ids` the bake SHALL also write a side file listing the Overture id of every
feature in file order, per layer. The city file itself SHALL NOT hold Overture ids.

#### Scenario: Side file matches

- **WHEN** a bake runs with `--ids`
- **THEN** the side file has exactly one id per feature of the city file, in file order
