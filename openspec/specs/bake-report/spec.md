# bake-report Specification

## Purpose

Makes every bake accountable and measurable: each input feature is traced to the file or
to a named reason for dropping it, and every size, time and memory figure of the project
comes from this report.

## Requirements

### Requirement: Every input feature accounted for

For each layer the report SHALL give the features read, the features written, and the
features dropped by named reason; written plus dropped SHALL equal read.

#### Scenario: Counts add up

- **WHEN** a bake report is read
- **THEN** for every layer, written plus the sum of all drop reasons equals read

### Requirement: Building figures

The report SHALL give buildings by height source and by data source, and vertices per
building as median, mean and 95th percentile before and after simplification.

#### Scenario: Height sources add up

- **WHEN** the building section of a report is read
- **THEN** the counts per height source add up to the buildings written

### Requirement: Size figures

The report SHALL give bytes per layer and per column, raw and stored, and bytes per
building, per building vertex, per line vertex and per square kilometre.

#### Scenario: Sizes add up

- **WHEN** the size section is read
- **THEN** the stored bytes of all layers plus the header equal the file size

### Requirement: Run figures

The report SHALL give the time of each step, the peak memory as seen by Python's and
Arrow's allocators, the settings used, the release and the tool version.

#### Scenario: Steps timed

- **WHEN** the run section is read
- **THEN** it has a time for each step of the fixed order that ran

### Requirement: Sizes of an existing file

`citybake stats <file>` SHALL print the size figures of an existing city file without
its report.

#### Scenario: Stats agree with the report

- **WHEN** `citybake stats` is run on a freshly baked file
- **THEN** its figures equal the size section of that bake's report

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
  clipped area is not larger than the box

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
