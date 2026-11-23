# Spec Delta

## ADDED Requirements

### Requirement: Segment figures

The report SHALL give segments by kind and class, spans by kind, boundaries placed on an
existing vertex and boundaries inserted, spans dropped by clipping, segments with several
parts, and line vertices per segment as median, mean and 95th percentile.

#### Scenario: Segments accounted for

- **WHEN** the segment section of a report is read
- **THEN** segments written plus segments dropped by reason equal segments read, and a
  segment with several parts is counted once
