# Spec Delta

## ADDED Requirements

### Requirement: Water figures

The report SHALL give water features read by subtype and geometry type, dropped by
reason, polygons in and out of the merge, failed merges, the water area before and after
merging and after clipping, and lines by kind.

#### Scenario: Areas consistent

- **WHEN** the water section of a report is read
- **THEN** the merged area is not larger than the sum of the input areas, and the
  clipped area is not larger than the box
