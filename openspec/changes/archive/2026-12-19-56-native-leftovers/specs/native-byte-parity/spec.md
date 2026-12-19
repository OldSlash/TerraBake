# Spec Delta

## ADDED Requirements

### Requirement: A strip without a tile left out

The native baker SHALL leave out, as the reference does, a strip that the area's outline
crosses without covering any of its tiles, and bake the area's other strips.

#### Scenario: Outline touching a strip

- **WHEN** an area's outline crosses into a strip but covers none of its tiles
- **THEN** both bakers list the same tiles, write the same files, and neither stops

### Requirement: A tile counted as the reference counts it

The native baker SHALL count a tile of an area when the interior of the outline's part,
rounded to units, meets the interior of the tile's square (DE-9IM `T********`), as the
reference does.

#### Scenario: Part rounded to a line

- **WHEN** an area's part in a strip rounds to a line inside one tile
- **THEN** both bakers list that tile and write the same files

### Requirement: An outline without a tile stops alike

The native baker SHALL stop on an area whose outline meets no tile with the reference's
message, `area <name>: its outline meets no tile`, and write nothing.

#### Scenario: Point-mode outline on a tile edge

- **WHEN** a point-mode area's outline rounds to a point on a tile edge
- **THEN** both bakers stop with that message, the program's prefix left out, and neither
  writes a file
