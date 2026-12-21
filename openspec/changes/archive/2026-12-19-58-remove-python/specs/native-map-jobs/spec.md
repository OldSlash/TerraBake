# Spec Delta

## MODIFIED Requirements

### Requirement: Native reader refuses what the format's readers refuse

The native reader and the native load SHALL refuse every city file the format's readers
refuse, with an error naming what is wrong: part roles, a first vertex away from the
feature's origin, layers out of order or repeated, graph columns and node numbers, line
piece columns, the tile header, cut anchors and rows without a ground anchor. A selective
read SHALL apply the checks of the header and of the layers it returns.

#### Scenario: Damaged files of the repository

- **WHEN** each file of `testdata/damaged` is read in full by the native reader
- **THEN** it fails for every file the JavaScript reader fails for, with an error naming
  what is wrong, and reads every file the JavaScript reader reads

#### Scenario: One cut end too few

- **WHEN** a tile has four cut ends that need an anchor, its `cut_anchors` holds nine
  integers, and its segments are read
- **THEN** the read fails with an error naming `cut_anchors`

#### Scenario: Role the layer does not allow

- **WHEN** a building row holds a part of role 2 and the buildings are read
- **THEN** the read fails with an error naming the part roles, although the stored group's
  checksum matches

### Requirement: Native reader reads signed line columns and empty groups

The native reader SHALL read a city file whose `line_key` or `piece_start_dm` column is
stored as signed integers of the same width, and one holding a row group of 0 rows, and
SHALL give for them the dump committed beside the fixture.

#### Scenario: Line key stored signed

- **WHEN** a tile whose `line_key` column is a signed 64-bit integer is dumped by the native
  baker
- **THEN** the dump equals `testdata/reader/signed_lines.dump`

#### Scenario: Group of no rows

- **WHEN** a city file holds a row group of 0 rows among its groups
- **THEN** the native and JavaScript readers read it, and their dumps equal
  `testdata/reader/empty_group.dump`
