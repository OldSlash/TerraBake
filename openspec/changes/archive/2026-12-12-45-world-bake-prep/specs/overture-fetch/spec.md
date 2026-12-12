# Spec Delta

## ADDED Requirements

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
