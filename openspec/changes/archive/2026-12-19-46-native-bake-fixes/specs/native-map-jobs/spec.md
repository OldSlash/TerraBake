# Spec Delta

## ADDED Requirements

### Requirement: Native reader refuses what the format's readers refuse

The native reader and the native load SHALL refuse every city file the format's readers
refuse, with an error naming what is wrong: part roles, a first vertex away from the
feature's origin, layers out of order or repeated, graph columns and node numbers, line
piece columns, the tile header, cut anchors and rows without a ground anchor. A selective
read SHALL apply the checks of the header and of the layers it returns.

#### Scenario: Damaged files of the repository

- **WHEN** each file of `testdata/damaged` is read in full by the native reader
- **THEN** it fails for every file the reference reader fails for, and reads every file the
  reference reader reads

#### Scenario: One cut end too few

- **WHEN** a tile has four cut ends that need an anchor, its `cut_anchors` holds nine
  integers, and its segments are read
- **THEN** the read fails with an error naming `cut_anchors`

#### Scenario: Role the layer does not allow

- **WHEN** a building row holds a part of role 2 and the buildings are read
- **THEN** the read fails with an error naming the part roles, although the stored group's
  checksum matches

### Requirement: Native reader reads what the format's readers read

The native reader, dump and statistics SHALL read every city file the format's readers
read: rows of a layer code they do not know are skipped by a typed read and named
`layer<code>` in the dump, and a layer is read without the columns it does not need.

#### Scenario: Golden files of the repository

- **WHEN** each city file of `testdata/golden` is dumped by the native baker
- **THEN** the dump equals the golden dump beside the file, also for the file holding
  layer code 99 and the one whose segment rows have no height columns

### Requirement: Header facts in the reader's result

On request the reader's result SHALL end with the file's cut anchors, its rows without a
ground anchor and its header as UTF-8 JSON, and the C# adapter SHALL give them as lists of
integers and as text. Without the request the result SHALL have the layout it had, and the
interface's version SHALL stay as it is.

#### Scenario: Deck cut at a border

- **WHEN** a tile with one cut end that needs an anchor, the anchor 42000, 3000, 2939, and
  the listed row 7 is read with the request
- **THEN** the managed tile's cut anchors are 42000, 3000 and 2939, and its rows without a
  ground anchor hold 7

#### Scenario: Credit of the file

- **WHEN** a tile is read with the request
- **THEN** the header text holds the file's `attribution`, `license` and `tile` as the
  file's header does

#### Scenario: Existing caller

- **WHEN** a caller reads the same tile without the request
- **THEN** the result has the bytes the reader gave for it before this requirement
