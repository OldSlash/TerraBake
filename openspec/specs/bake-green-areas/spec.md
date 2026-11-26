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

### Requirement: Mapped trees as their own layer

Points of `land` with subtype tree SHALL be baked into the tree point layer whenever the
bake includes that layer, which it does unless `--layers` leaves it out. A point outside
the box SHALL be dropped and counted as "outside the map box". The green layer SHALL skip
these points without counting them as read or dropped.

#### Scenario: Mapped trees baked

- **WHEN** an area's `land` holds 500 tree points inside its box and it is baked with every
  layer
- **THEN** its file has a `trees` layer of 500 features, and the green layer's report
  counts none of them as read or dropped

#### Scenario: Layer left out

- **WHEN** the same area is baked with `--layers green_areas`
- **THEN** its file has no `trees` layer, and the green layer's counts equal those of the
  bake with every layer

#### Scenario: Area without mapped trees

- **WHEN** an area's `land` holds no tree points, as in Kamikōchi
- **THEN** its file lists the `trees` layer with no features, and its report counts 0 read

### Requirement: No tree settings in the bake

The `[green]` table of `bake.toml` SHALL hold only `forest_source` and
`land_cover_level`. A key it does not know, `single_trees` and `tree_spacing_m` among
them, SHALL stop the bake before anything is written, with an error naming the key.

#### Scenario: Old settings file

- **WHEN** `bake.toml` holds `single_trees = false` under `[green]`
- **THEN** the bake exits with code 1 naming `green.single_trees` and writes nothing

#### Scenario: Settings in the header

- **WHEN** a city file baked with the shipped `bake.toml` is read
- **THEN** its header's `settings.green` holds `forest_source` and `land_cover_level` and
  nothing else
