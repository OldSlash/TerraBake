# Spec Delta

## ADDED Requirements

### Requirement: Building layer

A city file SHALL have a layer named `buildings` holding, per feature: its rings with
roles, its height and lower height in decimetres as unsigned integers, its height source
code, its group code and its parts flag.

#### Scenario: Building read back

- **WHEN** a building of height 12.0 m from floors, lower height 0, group residential,
  without parts is written and read
- **THEN** the reader returns height 120, lower height 0, the source code for floors, the
  residential group code and the flag false

### Requirement: Building columns

The building layer (code 1) SHALL add four optional columns: `height_dm` and
`min_height_dm` (INT32, logical unsigned INT 16, decimetres), `height_source` (INT32,
logical unsigned INT 8) and `has_parts` (BOOLEAN). Its group code SHALL be the common
column `kind`. The dump SHALL print them as `attr` lines, `has_parts` as `true` or
`false`.

#### Scenario: Building in the dump

- **WHEN** a building of height 12.0 m from floors is dumped
- **THEN** its lines include `attr height_dm 120` and `attr height_source 2`

### Requirement: Height source codes

The height source code table SHALL be: 0 unknown, 1 measured height, 2 floors, 3 class
default, 4 fallback.

#### Scenario: Fallback code

- **WHEN** a building got the 6 m fallback height
- **THEN** its height source code is 4

### Requirement: Building group codes

The building group code table SHALL be: 0 unknown, 1 residential, 2 commercial, 3
industrial, 4 civic and education, 5 religious, 6 transport, 7 agricultural, 8 outbuilding
(garage, shed, roof), 9 other.

#### Scenario: Code table in both readers

- **WHEN** a building with group code 6 is dumped by both readers
- **THEN** both print the code 6
