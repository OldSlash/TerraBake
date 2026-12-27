# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Chunks in parallel processes`
- TO: `### Requirement: Workers inside a chunk`

## MODIFIED Requirements

### Requirement: Workers inside a chunk

`terrabake bake` SHALL bake one chunk at a time, in baking order, and SHALL share the work
inside the chunk among up to N workers, N being the value of `--workers`, else `[run] workers`
of the bake settings, else 8; without the flag N SHALL NOT exceed the number of processors the
system reports. The browser build SHALL use one worker. The number of workers SHALL NOT change
any byte of any file the bake writes but the report's run figures.

#### Scenario: Same set with four workers

- **WHEN** Tokyo's point set is baked with `--workers 1`, with 4 and with 8
- **THEN** every tile, side file, `set.json` and the notice have the same SHA-256 in all three
  sets, and the reports are equal once their run times and memory figures are left out

#### Scenario: A worker fails

- **WHEN** a worker fails in a chunk
- **THEN** the command exits with code 1 naming the chunk, the other workers are stopped,
  and the set is left as it was before the bake

#### Scenario: The same message whatever the workers

- **WHEN** two rows of a chunk cannot be read and the area is baked with 1 and with 8 workers
- **THEN** both bakes name the row that comes first in the reading order

#### Scenario: Workers from the settings

- **WHEN** `bake.toml` sets `[run] workers` to 2 and an area is baked without `--workers`
- **THEN** the report gives 2 workers, and no other file the bake writes names the setting

#### Scenario: Flag before the settings

- **WHEN** the same area is baked with `--workers 3`
- **THEN** the report gives 3 workers

### Requirement: Size warning

Before any network access of a fetch and before a bake reads any raw row, the command SHALL
print to standard error, for each area, one line `terrabake: warning:` with the area's km²,
the tiles and chunks, the workers, the estimated peak memory and time of the bake, and the
distortion at the farthest edge, and SHALL then continue. No area SHALL be refused for its size.

#### Scenario: Warning for Tokyo

- **WHEN** `terrabake bake tokyo` runs with the shipped settings on a machine with eight
  processors or more
- **THEN** standard error holds a warning with 100.0 km², 100 tiles in 4 chunks, 8 workers,
  the memory and the time of "Estimates in the warning", both marked as estimates, and
  0.03 cm per km at 5.0 km from the central meridian, and the bake goes on

#### Scenario: Large area goes on

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched or baked
- **THEN** the warning gives 10 000 tiles in 169 chunks and 3.1 cm per km at 50.0 km, and
  the command goes on

### Requirement: Estimates in the warning

The estimates SHALL come from bakes of a test area measured with the workers inside a chunk,
named in the line. For W workers the time SHALL be that of one worker times S + (1 − S) / W, S
being the part that further workers do not shorten, and the peak SHALL be the memory of the
process, plus that of the largest chunk, plus a fixed memory for each worker after the first.
`docs/reports.md` SHALL give every figure with the bake it comes from.

#### Scenario: Estimate of a chunk

- **WHEN** the chunk is 8 × 8 tiles of 1 000 m and the margin 3 000 m
- **THEN** its memory and its time with one worker are each a figure per km² times the 64 km² of
  its tiles plus a figure per km² times the 196 km² of its network

#### Scenario: Estimate with workers

- **WHEN** an area of four chunks is estimated with 1 and with 8 workers
- **THEN** the second time is S + (1 − S) / 8 of the first, and the second peak is the first
  plus seven times the fixed memory of a worker

#### Scenario: More chunks, the same memory

- **WHEN** two areas whose largest chunks are equal, one of 4 and one of 169 chunks, are
  estimated with 8 workers
- **THEN** both estimates give the same peak

#### Scenario: The panel's check

- **WHEN** the panel checks a bake of an area with the same settings and workers
- **THEN** it shows the line the command prints

## ADDED Requirements

### Requirement: Memory of the workers

The bake SHALL hold the rows and the network of one chunk at a time, whatever the number of
workers. With the default workers the peak working set of a bake SHALL be at most 120 % of its
peak with one worker, measured on this project's machine as the median of three bakes of each
of the five test areas.

#### Scenario: Peak of Tokyo

- **WHEN** Tokyo's point set is baked three times with `--workers 1` and three times with
  `--workers 8`
- **THEN** the median `process_peak_resident` with 8 workers is at most 1.2 times that with 1
