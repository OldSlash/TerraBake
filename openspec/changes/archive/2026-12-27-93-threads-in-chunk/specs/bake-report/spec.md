# Spec Delta

## MODIFIED Requirements

### Requirement: Estimates against measurements

The report of a set SHALL give the size warning's figures (km², tiles, chunks, workers,
estimated memory of the largest chunk, peak and time, distortion) beside the measured largest
chunk peak and total time.

#### Scenario: Estimate checked

- **WHEN** the report of Tokyo's set, baked with 8 workers, is read
- **THEN** it gives 8 workers, the memory of one chunk, and the peak and the time the size
  warning printed, beside the measured peak and time
