## ADDED Requirements

### Requirement: Wall figures

The report SHALL give walls read by class and geometry type, written per kind, dropped by
reason, the length per kind inside the box, and the count per kind and height source.

#### Scenario: Walls accounted for

- **WHEN** the wall section of a report is read
- **THEN** walls written plus walls dropped by reason equal the walls of the three kept
  classes read, and the counts per height source add up to the walls written
