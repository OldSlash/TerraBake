# Spec Delta

## ADDED Requirements

### Requirement: Recommended terrain spacing beside its field

After a check, the panel SHALL show beside `terrain.grid.cell_m`, per area of the run, the
recommended spacing with its source and resolution, and a control that sets the field to
it; an area without a terrain fetch SHALL be shown as having none until its terrain is
fetched.

#### Scenario: Recommendation taken

- **WHEN** Boston is checked and its recommendation of 1 m is taken
- **THEN** `terrain.grid.cell_m` holds 1, marked as changed from the shipped 5, and the run's
  `terrain.toml` holds `cell_m = 1.0`

#### Scenario: Two areas

- **WHEN** a run of Boston and Bangkok is checked
- **THEN** the field shows 1 m for Boston and 40 m for Bangkok, each with its own control

### Requirement: Spacing finer than the data marked

The panel SHALL mark `terrain.grid.cell_m` when it is finer than the recommendation of an
area of the run, naming the area and the source, and SHALL keep the run startable.

#### Scenario: Shipped spacing over Bangkok

- **WHEN** Bangkok is checked with `cell_m` 5 m
- **THEN** the field is marked as finer than Bangkok's data (`glo30`, 30 m), and the start
  is not held back by it

### Requirement: Terrain fetch to be forced for the spacing

When the check says that an area's terrain fetch is too coarse for the spacing, the panel
SHALL say so beside the `fetch-terrain` step and offer `force` for it.

#### Scenario: Finer spacing after a fetch

- **WHEN** Boston, fetched with `cell_m` 5 m, is checked with `cell_m` 1 m
- **THEN** the panel says beside the terrain fetch step that zoom 16 is needed and offers
  `force`

### Requirement: Zoom set by hand shown

After a check, the panel SHALL show beside the terrain fetch step, per area that Mapterhorn
covers, the zoom the run would fetch at and, when it is set by hand and differs from the
rule's, the rule's zoom.

#### Scenario: Hand zoom coarser than the rule

- **WHEN** Boston is checked with `cell_m` 1 m and the providers' text gives `zoom = 15`
- **THEN** the panel shows zoom 15 set by hand beside the terrain fetch step and that the
  rule gives 16, and the run can start
