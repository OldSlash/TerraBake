## ADDED Requirements

### Requirement: Land use figures

The report SHALL give land use features read by type, subtype and class; skipped as green
or as not a land use kind; per kind the polygons into and out of the merge, written, and
the area after clipping and after merging; dropped by reason; failed merges; and the
subtypes and classes that got kind 0.

#### Scenario: Land use accounted for

- **WHEN** the land use section of a report is read
- **THEN** for each kind, polygons in, out and dropped add up, and the merged area of a
  kind is not larger than its clipped area
