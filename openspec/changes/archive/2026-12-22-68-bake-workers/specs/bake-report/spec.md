# Spec Delta

## MODIFIED Requirements

### Requirement: Estimates against measurements

The report of a set SHALL give the size warning's figures (km², tiles, chunks, workers,
estimated memory per chunk, peak and time, distortion) beside the measured largest chunk peak
and total time.

#### Scenario: Estimate checked

- **WHEN** the report of Tokyo's set, baked with 4 workers, is read
- **THEN** it gives the estimate of about 0.14 GB per chunk, 0.70 GB at the peak and 5 s beside
  the measured peak and time
