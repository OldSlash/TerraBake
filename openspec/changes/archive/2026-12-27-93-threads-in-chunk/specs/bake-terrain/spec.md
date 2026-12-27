# Spec Delta

## ADDED Requirements

### Requirement: Workers of the terrain bake

`terrabake bake-terrain` SHALL share the tiles of a chunk among up to N workers, N being the
value of `--workers`, else 6 and at most the number of processors the system reports. The
browser build SHALL use one worker. The number of workers SHALL NOT change any byte of a terrain
tile, a joined terrain file, a notice or `set.json`, nor any figure of the terrain report but
its step times and memory figures.

#### Scenario: Same terrain with six workers

- **WHEN** the terrain of Tokyo (GSI) and of Boston (Mapterhorn) is baked with `--workers 1`
  and with `--workers 6`
- **THEN** every terrain tile, `set.json` and the terrain notice have the same SHA-256 in both,
  and the reports are equal once their step times and memory figures are left out

#### Scenario: Strip beside another area

- **WHEN** an area is baked in grid mode beside another area's terrain tiles, with anchors
  whose points only those tiles hold, with 1 and with 6 workers
- **THEN** the terrain tiles list the copied sources in the same order and have the same
  SHA-256 in both

#### Scenario: Elevation tile missing from the fetch

- **WHEN** a chunk needs elevation tiles the fetch did not ask for and is baked with 1 and
  with 6 workers
- **THEN** both bakes stop before the set changes and name the same elevation tile

### Requirement: Memory of the terrain bake

The workers SHALL share one store of decoded elevation tiles, whose size does not depend on
their number. With the default workers the peak working set of the terrain bake SHALL be at most
59 MB for Bangkok and 88 MB for Tokyo (10 × 10 km, 5 m spacing), measured on this project's
machine as the median of three bakes. These are 120 % of the 49 MB and 73 MB of one worker with
a table of all grid points of a chunk in memory.

#### Scenario: Peak of Bangkok and Tokyo

- **WHEN** the terrain of Bangkok and of Tokyo is baked three times each without `--workers`
- **THEN** the median `process_peak_resident` is at most 59 MB and 88 MB
