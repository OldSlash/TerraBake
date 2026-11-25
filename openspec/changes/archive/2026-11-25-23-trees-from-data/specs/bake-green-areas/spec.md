## REMOVED Requirements

### Requirement: Single trees on request

**Reason**: The owner's decision of 2026-11-25: trees mapped one by one in the data are
written whenever the data has them, so the setting that switched them on goes.

**Migration**: Remove `single_trees` from `[green]` in `bake.toml`; leave the layer out
with `--layers` where a bake should not write it.

## ADDED Requirements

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
