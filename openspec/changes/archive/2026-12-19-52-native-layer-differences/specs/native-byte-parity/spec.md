# Spec Delta

## ADDED Requirements

### Requirement: Native layers in the reference's edge cases

The native bake SHALL give the reference's rows for crossing markings, for water lines and
walls of several parts, for buildings baked with a least area of 0, for a building part
that simplification splits, and for a row whose first source names no dataset.

#### Scenario: Marking the reference calls other

- **WHEN** a crossing has `crossing:markings` of `dashes:x`
- **THEN** both bakers write the marking "other", and their tiles have the same bytes

#### Scenario: Wall of three parts, the second dropped

- **WHEN** a wall of three parts, whose second part is shorter than the bake keeps, is cut
  at a tile border in its third part
- **THEN** the pieces start at the same distances in both bakers' tiles

#### Scenario: Building with a bow-tie outline and no least area

- **WHEN** a building whose outline crosses itself is baked with `min_area_m2 = 0`
- **THEN** both bakers treat it alike, and their tiles have the same bytes

### Requirement: Native tiles of an outline across strips

The native baker SHALL choose for an area whose outline crosses strips the tiles the
reference chooses: the outline cut at each strip's meridians first, and points added along
its edges after.

#### Scenario: Outline 1 000 km long across three strips

- **WHEN** an area's outline runs 1 000 km from south to north and across three strips
- **THEN** both bakers list the same tiles for each strip

### Requirement: Raw column of a type the native bake does not read

The native bake SHALL stop, naming the raw file and the column, when a column it reads has
an Arrow type it does not read, and SHALL NOT take its values as empty.

#### Scenario: Class stored as large text

- **WHEN** a raw building file stores `class` as large UTF-8 text
- **THEN** the native bake stops naming `building.parquet` and `class`, and writes nothing
