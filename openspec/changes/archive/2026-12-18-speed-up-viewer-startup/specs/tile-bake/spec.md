# City bake changes

## MODIFIED Requirements

### Requirement: What a set was baked with

A point set's folder and the grid folder SHALL each hold one set.json giving the mode, the system and anchor (point), the tile edge and unit, and in its city part the datasets credited and, for a point set, the release, tile header settings, layers and tool, for the grid the releases of its tiles. It SHALL list no tile and no area and hold no time.

#### Scenario: Tokyo's set

- **WHEN** the city tiles of Tokyo have been baked
- **THEN** set.json holds the metadata above while the folder index contains the coordinates

#### Scenario: A larger set

- **WHEN** two point sets with different tile counts are baked from the same datasets and settings
- **THEN** their set.json files differ only in the anchor and the system

## ADDED Requirements

### Requirement: Staged city tile index

The native city bake SHALL publish a separate tile-index.json in each tile folder it writes, containing an array of distinct [i,j] pairs for the retained city files in ascending j then i order. The index SHALL participate in staging and rollback.

#### Scenario: Point replacement

- **WHEN** a point set is baked again for a smaller selection
- **THEN** the separate index lists exactly the new city tiles, including empty tiles

#### Scenario: Incremental strip

- **WHEN** a grid bake adds or replaces city tiles in a strip
- **THEN** the strip index includes previous retained city tiles and the new coordinates once, excluding terrain-only files

#### Scenario: Joined output only

- **WHEN** a joined point bake discards the city tiles
- **THEN** it removes their index as well
