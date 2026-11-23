# Spec Delta

## ADDED Requirements

### Requirement: Water polygon layer

A city file SHALL have a layer named `water_areas` holding, per feature, its rings with
roles. Water polygons carry no kind, since they are merged across kinds.

#### Scenario: Island read back

- **WHEN** a water polygon with one island is written and read
- **THEN** both readers return one outer ring and one hole

### Requirement: Water line layer and kind table

A city file SHALL have a layer named `water_lines` holding, per feature, its parts with
their vertices and a kind code from this table: 0 unknown, 1 river, 2 stream, 3 canal,
4 drain, 5 ditch, 6 other.

#### Scenario: Canal read back

- **WHEN** a canal line is written and read
- **THEN** both readers return kind code 3

### Requirement: Water lines are line parts

The water line layer (code 4) SHALL store its lines as parts of role 0 and its kind code
in the common column `kind`; it adds no column of its own. The water polygon layer
(code 3) SHALL store `kind` 0.

#### Scenario: Water dump

- **WHEN** a canal line is dumped
- **THEN** its feature line ends with `kind 3` and it has no `attr` lines
