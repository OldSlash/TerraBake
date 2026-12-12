# Spec Delta

## ADDED Requirements

### Requirement: Tiles of a join

A point join SHALL take every city tile of the set's folder. A grid join SHALL take the
tiles of the area's outline, from its area file, with the tile edge of the grid's
`set.json`, and SHALL stop, naming the tile, when one is missing. Neither SHALL join a
point set whose `set.json` has no city part.

#### Scenario: Grid tile missing
- **WHEN** one tile of an area's outline is removed from its strip and the area is joined
- **THEN** the command exits with code 1 naming the tile and writes nothing

#### Scenario: Move stopped halfway
- **WHEN** a point set bake was stopped while its files moved into place and the area is
  joined
- **THEN** the command exits with code 1 and says to bake the area again

## MODIFIED Requirements

### Requirement: Join as part of the bake

With `[output] join = true`, `citybake bake` SHALL join the set it baked in the same way,
and SHALL afterwards remove the set's city files and the city part of `set.json` unless
`keep_tiles` is true, keeping every other file; the joined file's report then also holds
the set's report.

#### Scenario: Tiles not kept

- **WHEN** an area with no terrain tiles is baked with `join = true` and `keep_tiles =
  false`
- **THEN** `data/baked/<area>.city.parquet` exists, `data/baked/<area>/` does not, and the
  joined report holds the set's accounting

#### Scenario: Terrain tiles stay

- **WHEN** the same bake runs on an area whose set folder holds terrain tiles
- **THEN** the terrain tiles, their notice and report and the terrain part of `set.json`
  stay, and no city tile is left

### Requirement: One system only

A join SHALL take tiles of one system, one release, one set of tile header settings and
the tool version that joins them, and SHALL be refused, naming the area and the cause, for
an area whose tiles lie in more than one strip, for a tile whose file or side file is
missing or damaged, and for a set baked by another tool version.

#### Scenario: Area across a strip border

- **WHEN** an area baked in grid mode has tiles in strips 139 and 140
- **THEN** `citybake join` exits with code 1 naming both strips and writes nothing

#### Scenario: Tile changed since baking

- **WHEN** a tile of a set was changed after the bake
- **THEN** `citybake join` exits with code 1 naming the tile and writes nothing

### Requirement: Join report

The joined file's report SHALL give per layer the features of the tiles, the features
written, the pieces joined and the polygons merged, the sizes as for any city file, and
the time and memory peaks of the join.

#### Scenario: Pieces accounted for

- **WHEN** the join report of a set is read
- **THEN** for every line layer the pieces in the tiles minus the pieces joined away equal
  the rows written
