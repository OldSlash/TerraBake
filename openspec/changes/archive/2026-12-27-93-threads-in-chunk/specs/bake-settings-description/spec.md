# Spec Delta

## MODIFIED Requirements

### Requirement: Command options described

There SHALL be a description of every option of `fetch`, `fetch-terrain`, `bake`,
`bake-terrain` and `join` that a run can set: its name, kind, choices, default and one line
of help. The defaults SHALL be the commands' own.

#### Scenario: Layers and workers of the bake

- **WHEN** the options of `bake` are read
- **THEN** `layers` lists the nine layers and is every layer by default, and `workers` is a
  whole number of 1 or more or none, none by default, and its help says that none means
  `bake.run.workers`

#### Scenario: Workers among the settings

- **WHEN** the description of `bake.toml` is read
- **THEN** `bake.run.workers` is a whole number of 1 to 64 that may be left out, is 8 when left
  out, is described as the threads inside a chunk, and is marked as not written into a city
  file's header
