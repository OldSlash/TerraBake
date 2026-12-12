# Spec Delta

## MODIFIED Requirements

### Requirement: Outputs opened

When a run has ended, the panel SHALL give a viewer link for every output it wrote: a set,
a joined file, a grid strip, with the terrain when the output has terrain.

#### Scenario: Joined Kamikōchi with terrain

- **WHEN** a run of Kamikōchi with the steps `bake`, `bake-terrain` and `join` has ended
- **THEN** the panel links `?file=` with Kamikōchi's joined file and `terrain=1`, which
  draws it
