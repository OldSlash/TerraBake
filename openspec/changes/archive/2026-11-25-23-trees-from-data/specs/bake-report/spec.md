## MODIFIED Requirements

### Requirement: Green figures

The report SHALL give green features read by type, subtype and class, written per kind,
dropped by reason, failed merges, the area per kind after clipping, the area where forest
overlaps park or grass, and the forest source and land cover level used.

#### Scenario: Green accounted for

- **WHEN** the green section of a report is read
- **THEN** for each kind, polygons in, out and dropped add up, and the forest source used
  is named

## ADDED Requirements

### Requirement: Tree figures

The report SHALL give, for the tree point layer, the tree points found in the raw data,
the points written and the points dropped by reason.

#### Scenario: Trees accounted for

- **WHEN** the bake report of Tokyo is read
- **THEN** its tree layer's written plus dropped equal its read, and its read equals the
  tree points found in the raw data
