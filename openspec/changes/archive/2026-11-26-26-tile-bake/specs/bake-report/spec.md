## MODIFIED Requirements

### Requirement: Every input feature accounted for

For each layer the report SHALL give the features read, the features written, and the
features dropped by named reason; written plus dropped SHALL equal read. In a tile set each
raw feature SHALL count once however many chunks read it: written when any tile holds it
or a piece of it, otherwise dropped, "outside the tiles" when no tile holds any of it.

#### Scenario: Counts add up

- **WHEN** a bake report is read
- **THEN** for every layer, written plus the sum of all drop reasons equals read

#### Scenario: Road in two chunks

- **WHEN** a road crosses a chunk border and is read by both chunks
- **THEN** it counts once as read and once as written, and its pieces are counted apart

### Requirement: Size figures

The report SHALL give bytes per layer and per column, raw and stored, and bytes per
building, per building vertex, per line vertex and per square kilometre. For a tile set it
SHALL give them summed over its tiles, per km² of its tiles, and the bytes of the smallest,
median and largest tile and the count of tiles without features.

#### Scenario: Sizes add up

- **WHEN** the size section is read
- **THEN** the stored bytes of all layers plus the headers equal the bytes of the files

### Requirement: Run figures

The report SHALL give the time of each step, the peak memory as seen by Python's and
Arrow's allocators, the settings used, the release and the tool version. For a tile set
it SHALL also give each chunk's tiles, raw rows read, time and Python memory peak.

#### Scenario: Steps timed

- **WHEN** the run section is read
- **THEN** it has a time for each step of the fixed order that ran

#### Scenario: Chunks timed

- **WHEN** the run section of a set baked in four chunks is read
- **THEN** it lists the four chunks with their tiles, rows read, seconds and peaks, and
  the largest peak equals the set's peak

### Requirement: Sizes of an existing file

`citybake stats <file>` SHALL print the size figures of an existing city file, a tile
included, without its report.

#### Scenario: Stats agree with the report

- **WHEN** `citybake stats` is run on a freshly baked joined file
- **THEN** its figures equal the size section of that join's report

#### Scenario: Stats of a tile

- **WHEN** `citybake stats` is run on a tile of a set
- **THEN** its file bytes equal that tile's bytes in the set's index

### Requirement: Water figures

The report SHALL give water features read by subtype and geometry type, dropped by
reason, polygons in and out of the merge, failed merges, the water area before and after
merging and after clipping, and lines by kind.

#### Scenario: Areas consistent

- **WHEN** the water section of a report is read
- **THEN** the merged area is not larger than the sum of the input areas, and the
  clipped area is not larger than the area of the tiles

## ADDED Requirements

### Requirement: Figures of a tile set

The figures of a set SHALL count every written tile feature once, as tiles do not overlap,
and every figure about a whole segment (spans, heights, grades, ramps, crossings) once per
segment, taken from the first chunk in baking order that writes a piece of it; medians and
percentiles SHALL be taken over the whole set.

#### Scenario: Ramps listed once

- **WHEN** a ramp steeper than its class allows crosses a chunk border
- **THEN** the height figures of the set list its segment once

### Requirement: Estimates against measurements

The report of a set SHALL give the size warning's figures (km², tiles, chunks, estimated
memory per chunk and time, distortion) beside the measured largest chunk peak and total
time.

#### Scenario: Estimate checked

- **WHEN** the report of Tokyo's set is read
- **THEN** it gives the estimate of about 0.37 GB and 74 s beside the measured peak and time
