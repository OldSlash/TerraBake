# Spec Delta

## MODIFIED Requirements

### Requirement: Size warning

Before any network access of a fetch and before a bake reads any raw row, the command SHALL
print to standard error, for each area, one line `citybake: warning:` with the area's km²,
the tiles and chunks, the workers, the estimated peak memory and time of the bake, and the
distortion at the farthest edge, and SHALL then continue. No area SHALL be refused for its size.

#### Scenario: Warning for Tokyo

- **WHEN** `citybake bake tokyo` runs with the shipped settings on a machine with four
  processors or more
- **THEN** standard error holds a warning with 100.0 km², 100 tiles in 4 chunks, 4 workers,
  about 0.53 GB and about 5 s, both marked as estimates, and 0.03 cm per km at 5.0 km from
  the central meridian, and the bake goes on

#### Scenario: Large area goes on

- **WHEN** an area of 100 × 100 km around Bangkok's anchor is fetched or baked
- **THEN** the warning gives 10 000 tiles in 169 chunks and 3.1 cm per km at 50.0 km, and
  the command goes on

### Requirement: Estimates in the warning

The estimates SHALL come from the measured bake of a test area, named in the line (Osaka,
100 km², four chunks, 2026-12-22, release build on the owner's machine). For one worker the time
SHALL be 0.0671 s per km² of a chunk's tiles plus 0.0121 s per km² of those tiles widened by the
margin; for W workers and C chunks, with W' the smaller of both, it SHALL be multiplied by
0.18 + 0.82 / W'. A chunk's memory SHALL be 0.34 MB and 0.77 MB per km² of the same two areas,
and the peak 120 MB plus W' times the largest chunk.

#### Scenario: Estimate of a chunk

- **WHEN** the chunk is 8 × 8 tiles of 1 000 m and the margin 3 000 m
- **THEN** the memory estimate of the chunk is 0.34 MB times 64 km² plus 0.77 MB times
  196 km², about 0.17 GB

#### Scenario: Estimate with workers

- **WHEN** an area of four chunks is baked with 1 and with 4 workers
- **THEN** the second time estimate is 0.385 of the first, and the second peak holds three
  chunks more than the first

#### Scenario: The panel's check

- **WHEN** the panel checks a bake of an area with the same settings and workers
- **THEN** it shows the line the command prints
