# bake-water Specification

## Purpose

Defines how Overture water features become a seamless polygon layer and a line layer,
keeping islands, dropping features that exist only for labels.

## Requirements

### Requirement: Label features and points dropped

Water features of subtype `physical` SHALL be dropped and counted as "label only", and
water given as points SHALL be dropped and counted as "point".

#### Scenario: A named bay

- **WHEN** a water feature has subtype `physical`
- **THEN** it is not in either water layer and is counted under "label only"

### Requirement: Polygons merged into one set

All water polygons and multipolygons of an area SHALL be merged into one set and
intersected with the box, so that pieces meeting at seams become one polygon. The result
SHALL then be simplified, validated and split into one feature per connected polygon.

#### Scenario: Tiled sea

- **WHEN** the sea arrives as several adjacent polygons
- **THEN** the water polygon layer has one polygon where they met, with no seam

### Requirement: Islands kept

Holes of merged water polygons SHALL be kept as holes.

#### Scenario: Moat around an island

- **WHEN** a moat surrounds an island
- **THEN** the moat is one polygon with the island as a hole

### Requirement: Failed merge kept and counted

If merging fails, the bake SHALL keep the polygons unmerged, count the failure with the
number of polygons involved, and continue.

#### Scenario: Merge fails

- **WHEN** the merge of an area's water raises a geometry error
- **THEN** the unmerged polygons are baked and the report counts one failed merge

### Requirement: Lines with their kind

Water lines SHALL be clipped to the box, simplified with the water tolerance, and stored
with a kind code from the format's table.

#### Scenario: Stream as a line

- **WHEN** a stream is given as a line
- **THEN** the water line layer has it, clipped to the box, with the stream code

### Requirement: Large polygons in the whole-map block

A water polygon whose bounding box is larger than a block SHALL be stored in the block
that covers the whole map.

#### Scenario: River across the map

- **WHEN** the merged river polygon spans most of the box
- **THEN** it is stored once, in the whole-map block
