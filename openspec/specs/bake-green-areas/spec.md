# bake-green-areas Specification

## Purpose

Defines how Overture parks, grass and forest become the green layer of a city file, and
how single mapped trees are handled, so that parks and forest show where the data has
them.

## Requirements

### Requirement: Sources by kind

Parks SHALL come from `land_use` of subtype park, grass from `land_use` and `land` of
subtype grass, and forest from the source set in `bake.toml`: `land` (subtype forest),
`land_cover` (subtype forest) or both. Other features of those types SHALL be skipped
without counting as drops.

#### Scenario: Forest source switched

- **WHEN** `bake.toml` sets the forest source to `land`
- **THEN** forest polygons come only from `land` and the report names that source

### Requirement: Finest land cover level only

When `land_cover` is a forest source, only the features of its finest level of detail
SHALL be used, as identified by the data report of change 02 and set in `bake.toml`.

#### Scenario: Several levels present

- **WHEN** the same forest exists at three levels of detail in `land_cover`
- **THEN** only the finest level is baked, and the others are counted as "coarser level"

### Requirement: Merged per kind

Polygons of each kind SHALL be merged into one set per kind and intersected with the
box, then simplified with the green tolerance, validated and split into one feature per
connected polygon, keeping holes. Different kinds SHALL NOT be merged with each other.

#### Scenario: Park containing forest

- **WHEN** a forest lies inside a park
- **THEN** both are baked: the park with its own outline, the forest as a separate
  feature of kind forest

### Requirement: Failed merge kept and counted

If merging a kind fails, its polygons SHALL be baked unmerged and the failure counted.

#### Scenario: Merge fails

- **WHEN** merging the forest of an area raises a geometry error
- **THEN** the unmerged forest polygons are baked and one failed merge is counted

### Requirement: Single trees on request

Trees mapped one by one as points SHALL be baked into the tree point layer when
`bake.toml` enables it, and SHALL be dropped and counted as "single tree" otherwise.

#### Scenario: Layer disabled

- **WHEN** single trees are disabled and an area has 500 mapped trees
- **THEN** no tree point layer is written and 500 are counted under "single tree"
