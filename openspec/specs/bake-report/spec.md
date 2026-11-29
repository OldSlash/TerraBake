# bake-report Specification

## Purpose

Makes every bake accountable and measurable: each input feature is traced to the file or
to a named reason for dropping it, and every size, time and memory figure of the project
comes from this report.

## Requirements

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

### Requirement: Building figures

The report SHALL give buildings by height source and by data source, and vertices per
building as median, mean and 95th percentile before and after simplification.

#### Scenario: Height sources add up

- **WHEN** the building section of a report is read
- **THEN** the counts per height source add up to the buildings written

### Requirement: Size figures

The report SHALL give bytes per layer and per column, raw and stored, and bytes per
building, per building vertex, per line vertex and per square kilometre. For a tile set it
SHALL give them summed over its tiles, per km² of its tiles, and the bytes of the smallest,
median and largest tile and the count of tiles without features.

#### Scenario: Sizes add up

- **WHEN** the size section is read
- **THEN** the stored bytes of all layers plus the headers equal the bytes of the files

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

### Requirement: Sizes of an existing file

`citybake stats <file>` SHALL print the size figures of an existing city file, a tile
included, without its report.

#### Scenario: Stats agree with the report

- **WHEN** `citybake stats` is run on a freshly baked joined file
- **THEN** its figures equal the size section of that join's report

#### Scenario: Stats of a tile

- **WHEN** `citybake stats` is run on a tile of a set
- **THEN** its file bytes equal that tile's bytes in the set's index

### Requirement: Segment figures

The report SHALL give segments by kind and class, spans by kind, boundaries placed on an
existing vertex and boundaries inserted, spans dropped by clipping, segments with several
parts, and line vertices per segment as median, mean and 95th percentile.

#### Scenario: Segments accounted for

- **WHEN** the segment section of a report is read
- **THEN** segments written plus segments dropped by reason equal segments read, and a
  segment with several parts is counted once

### Requirement: Water figures

The report SHALL give water features read by subtype and geometry type, dropped by
reason, polygons in and out of the merge, failed merges, the water area before and after
merging and after clipping, and lines by kind.

#### Scenario: Areas consistent

- **WHEN** the water section of a report is read
- **THEN** the merged area is not larger than the sum of the input areas, and the
  clipped area is not larger than the area of the tiles

### Requirement: Green figures

The report SHALL give green features read by type, subtype and class, written per kind,
dropped by reason, failed merges, the area per kind after clipping, the area where forest
overlaps park or grass, and the forest source and land cover level used.

#### Scenario: Green accounted for

- **WHEN** the green section of a report is read
- **THEN** for each kind, polygons in, out and dropped add up, and the forest source used
  is named

### Requirement: Height figures

The report SHALL give: segments with heights by class; spans by kind including indoor and
covered; one-way segments by class; per class the highest and the 95th-percentile grade of
the edges outside tunnels; every ramp steeper than its class allows (by more than 2 %),
with its segment's Overture id and grade; crossings checked; decks raised; clearances
still short; ramp vertices inserted.

#### Scenario: Forced ramps listed

- **WHEN** the height section of a report is read
- **THEN** every edge outside a tunnel steeper than its class allows belongs to a ramp
  listed as steeper, and the count of such ramps equals the length of that list

### Requirement: Wall figures

The report SHALL give walls read by class and geometry type, written per kind, dropped by
reason, the length per kind inside the box, and the count per kind and height source.

#### Scenario: Walls accounted for

- **WHEN** the wall section of a report is read
- **THEN** walls written plus walls dropped by reason equal the walls of the three kept
  classes read, and the counts per height source add up to the walls written

### Requirement: Land use figures

The report SHALL give land use features read by type, subtype and class; skipped as green
or as not a land use kind; per kind the polygons into and out of the merge, written, and
the area after clipping and after merging; dropped by reason; failed merges; and the
subtypes and classes that got kind 0.

#### Scenario: Land use accounted for

- **WHEN** the land use section of a report is read
- **THEN** for each kind, polygons in, out and dropped add up, and the merged area of a
  kind is not larger than its clipped area

### Requirement: Road point figures

The report SHALL give, for the road point layer, the rows read by class, the points
written by kind, the crossings written by marking code, and the points dropped by reason.

#### Scenario: Markings counted

- **WHEN** the bake report of Tokyo is read
- **THEN** its crossings by marking code add up to the crossings written

### Requirement: Tree figures

The report SHALL give, for the tree point layer, the tree points found in the raw data,
the points written and the points dropped by reason.

#### Scenario: Trees accounted for

- **WHEN** the bake report of Tokyo is read
- **THEN** its tree layer's written plus dropped equal its read, and its read equals the
  tree points found in the raw data

### Requirement: Area figures

The report SHALL give the area's anchor, its size and extent in metres, the block grid,
and the largest distance in metres by which the area's outline reaches past the box its
data was fetched for, measured in the area's projection on points of the outline at most
10 m apart.

#### Scenario: Area of Tokyo

- **WHEN** the bake report of Tokyo is read
- **THEN** it gives the anchor 139.753, 35.685, the size 10 000 × 10 000 m, and how far
  the area reaches past the fetched box

#### Scenario: Area inside its box

- **WHEN** an area's outline lies wholly inside the fetched box
- **THEN** the report gives 0 for that distance

### Requirement: Sums in a fixed order

Sums of floating-point numbers that reach the report, such as the water areas before and
after merging, SHALL be computed in a fixed order that does not depend on the CPU.

#### Scenario: Water areas on two systems

- **WHEN** Tokyo is baked on Windows and on Linux
- **THEN** the water figures of the two reports are equal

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

### Requirement: Graph figures

With the graph on, the report of a set SHALL give the nodes, the node references in the
rows, the edges, the vertices kept only because they hold a node, the nodes on tile grid
lines (each once however many tiles hold it), and the connectors whose position along
their segment lies more than one unit from their vertex, with the largest such distance.

#### Scenario: Nodes on a border counted once

- **WHEN** a node lies on the border of two tiles of a set
- **THEN** the set's figures count it once among the nodes and once among the nodes on
  grid lines

#### Scenario: Graph off

- **WHEN** a set is baked with the graph off
- **THEN** its report holds no graph figures and the same bytes as before this change, run
  times and memory peaks aside
