# Spec Delta

## Purpose

The Tokyo publication profile attributed 1.806 seconds of a 2.180 second CRC run to opening 200 newly copied files. Reusing the staged file and overlapping independent tile work reduced both CRC and full publication time in local trials.

## ADDED Requirements

### Requirement: Verify staged files with bounded parallelism

The publisher SHALL verify the bytes of each independent staged city, source and enabled extra component using the handle used to write it. The publisher SHALL default to full decoding and four tile workers, measured by the parsed publish options and the configured local pool limit. Selected depth and credit policy SHALL remain independent. Serial and parallel runs with the same inputs and dataset ID SHALL produce identical file bytes and expose only complete snapshots.

#### Scenario: Default and explicit depth
- **WHEN** publication omits a verification flag
- **THEN** all groups are decoded and seams and sources are checked

#### Scenario: Order and worker count
- **WHEN** workers finish tiles in different orders
- **THEN** per-strip seam processing and credit reduction follow the ordered selection and agree with serial output

#### Scenario: Partial failure
- **WHEN** a component is missing or corrupt, a release differs, or cancellation is observed before commit
- **THEN** the publisher rejects the stage, closes files and leaves the ID available for a retry

#### Scenario: Trusted credit mode
- **WHEN** a caller opts out of detailed comparisons
- **THEN** source integrity checks and selected grid and Places attribution still apply
