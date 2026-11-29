## MODIFIED Requirements

### Requirement: Run figures

The report SHALL give the time of each step, the process's peak memory as the operating
system counts it, the peak of Arrow's allocator, the settings used, the release and the
tool version. For a tile set it SHALL also give each chunk's tiles, raw rows read, time,
the process's resident memory after the chunk and its peak so far. On a system whose
memory figures the tool cannot read, those figures SHALL be null.

#### Scenario: Steps timed

- **WHEN** the run section is read
- **THEN** it has a time for each step of the fixed order that ran

#### Scenario: Chunks timed

- **WHEN** the run section of a set baked in four chunks is read
- **THEN** it lists the four chunks with their tiles, rows read, seconds, resident memory
  after the chunk and peak so far; the peaks so far never fall from one chunk to the next,
  and none is above the set's peak

#### Scenario: Memory of the process

- **WHEN** Tokyo's point set is baked on Windows without `--trace-memory`
- **THEN** the report gives the process's peak working set and peak private bytes, every
  chunk gives the resident memory after it and the peak so far, and no figure of Python's
  allocation tracer appears

## ADDED Requirements

### Requirement: Python allocations traced on request

`citybake bake` and `citybake join` SHALL trace Python's allocations only when run with
`--trace-memory`, and their reports SHALL then also give the tracer's peak for the run
and, for a tile set, for each chunk. A bake with `[output] join` SHALL pass the flag on
to its join. Tracing SHALL NOT change any byte of any file the commands write but the
report.

#### Scenario: Traced bake

- **WHEN** Tokyo's point set is baked once with `--trace-memory` and once without
- **THEN** every tile, side file, the index and the notice have the same SHA-256 in both
  sets, and only the traced report gives the tracer's peaks

#### Scenario: Joined in the bake

- **WHEN** an area is baked with `[output] join = true` and `--trace-memory`
- **THEN** the joined file's report gives the tracer's peak of the join
