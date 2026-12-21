# Spec Delta

## MODIFIED Requirements

### Requirement: Steps are the commands themselves

Each step of each area SHALL run the `citybake` command the run records, with the run's
settings files, the area's folder, the output folder and the options, so that typing the
recorded command gives the same result.

#### Scenario: Same bytes as typed by hand

- **WHEN** Tokyo is run through the server with the steps `bake` and `join`, the shipped
  settings and the output folder `data/baked-api/`, and the same commands are typed by hand
  into `data/baked/`
- **THEN** `citybake-dev compare` finds every file of the set and the joined file equal by
  SHA-256 (reports without their run figures)

#### Scenario: Grid mode with a preset

- **WHEN** the grid test areas are run with a preset that sets `bake.tiles.mode = "grid"`
  into another output folder
- **THEN** the strips written equal, file by file, those baked by hand with a copy of
  `bake.toml` that sets the same key
