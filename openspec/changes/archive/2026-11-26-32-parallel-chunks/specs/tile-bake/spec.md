## MODIFIED Requirements

### Requirement: Chunks

On each axis the range of the area's tiles (per strip in grid mode) SHALL be split into
the fewest runs of at most `chunk` tiles, longer runs first and differing by at most one
tile; a chunk is a run of columns by a run of rows and holds the area's tiles in it.
Chunks SHALL be taken in baking order, rows of chunks from south to north, each row from
west to east.

#### Scenario: Chunks of a test area

- **WHEN** a 10 × 10 km area around its anchor is baked with 1 000 m tiles and chunks of 8
- **THEN** it is baked in four chunks of 5 × 5 tiles, tiles −5 to −1 and 0 to 4 on each
  axis

#### Scenario: Chunks of a large area

- **WHEN** an area of 100 × 100 km is baked with 1 000 m tiles and chunks of 8
- **THEN** each axis is split into nine runs of 8 tiles and four of 7, 169 chunks

## ADDED Requirements

### Requirement: Chunks in parallel processes

`citybake bake --workers N` SHALL bake up to N chunks at once in separate processes, one
chunk per process at a time, and SHALL take their results in baking order; without the
flag N is 1 and the bake runs in one process. The number of workers SHALL NOT change any
byte of any file the bake writes but the report's run figures.

#### Scenario: Same set with four workers

- **WHEN** Tokyo's point set is baked with `--workers 1` and with `--workers 4`
- **THEN** every tile, side file, the index and the notice have the same SHA-256 in both
  sets, and the reports are equal once their run times and memory figures are left out

#### Scenario: A worker fails

- **WHEN** the bake of one chunk fails in a worker
- **THEN** the command exits with code 1 naming the chunk, the other workers are stopped,
  and the set is left as it was before the bake
