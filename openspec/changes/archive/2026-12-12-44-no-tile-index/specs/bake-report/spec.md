# Spec Delta

## MODIFIED Requirements

### Requirement: Sizes of an existing file

`citybake stats <file>` SHALL print the size figures of an existing city file, a tile
included, without its report.

#### Scenario: Stats agree with the report

- **WHEN** `citybake stats` is run on a freshly baked joined file
- **THEN** its figures equal the size section of that join's report

#### Scenario: Stats of a tile

- **WHEN** `citybake stats` is run on a tile of a set
- **THEN** its file bytes equal the size of that tile's file

### Requirement: Python allocations traced on request

`citybake bake` and `citybake join` SHALL trace Python's allocations only when run with
`--trace-memory`, and their reports SHALL then also give the tracer's peak for the run
and, for a tile set, for each chunk. A bake with `[output] join` SHALL pass the flag on to
its join. Tracing SHALL NOT change any byte of any file the commands write but the report.

#### Scenario: Traced bake

- **WHEN** Tokyo's point set is baked once with `--trace-memory` and once without
- **THEN** every tile, side file, `set.json` and the notice have the same SHA-256 in both
  sets, and only the traced report gives the tracer's peaks

#### Scenario: Joined in the bake

- **WHEN** an area is baked with `[output] join = true` and `--trace-memory`
- **THEN** the joined file's report gives the tracer's peak of the join
