# Spec Delta

## ADDED Requirements

### Requirement: Recommended terrain spacing in the check

The check of a run SHALL give, per area with a terrain fetch, the recommended spacing for
the run's tile edge, the source it comes from with its resolution, and whether the run's
`cell_m` is finer; per area without a terrain fetch, that the recommendation comes with
the first terrain fetch. A `cell_m` finer than the recommendation SHALL never refuse a run.

#### Scenario: Boston at one metre

- **WHEN** Boston, with a terrain fetch, is checked with `terrain.grid.cell_m` 1 m and
  tiles of 1 000 m
- **THEN** the answer gives 1 m from `us1lb` (1 m) and says the spacing is not finer

#### Scenario: Bangkok at the shipped spacing

- **WHEN** Bangkok, with a terrain fetch, is checked with the shipped settings
- **THEN** the answer gives 40 m from `glo30` (30 m), says the spacing of 5 m is finer, and
  the run can start

#### Scenario: Area without a terrain fetch

- **WHEN** an area given inline, never fetched, is checked
- **THEN** the answer gives no recommended spacing for it and says that the terrain fetch
  gives one

### Requirement: Terrain fetch too coarse for the spacing in the check

The check SHALL say, per area whose newest terrain fetch is Mapterhorn's and asked for a
coarser zoom than a fetch with the run's settings would, that the terrain fetch step needs
`force`.

#### Scenario: Spacing made finer than the fetch

- **WHEN** Boston, fetched with `cell_m` 5 m, is checked with `terrain.grid.cell_m` 1 m
- **THEN** the answer says that the terrain fetch asked for zoom 15, that the run's
  settings give zoom 16, and that the `fetch-terrain` step needs `force`

### Requirement: Zoom of the run in the check

The check SHALL give, per area that Mapterhorn covers, the zoom the run's settings would
fetch at, whether it is set by hand, and the zoom the rule of the terrain fetch gives where
`max_zoom` is set.

#### Scenario: Zoom set by hand

- **WHEN** Boston, with a terrain fetch, is checked with `cell_m` 1 m, `zoom = 15` and
  `max_zoom = 16`
- **THEN** the answer gives zoom 15 set by hand and zoom 16 by the rule, and the run can
  start
