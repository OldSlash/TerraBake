# Spec Delta

## ADDED Requirements

### Requirement: Golden file with infrastructure

`testdata/` SHALL hold a golden city file with its hand-written dump whose infrastructure
layer has a point with a height, a line of two parts and an area with a hole, and damaged
variants with a point and a line in one row, and a line role in another layer.

#### Scenario: Golden file with infrastructure reads as written

- **WHEN** the golden file with infrastructure is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Damaged variants refused by both readers

- **WHEN** either damaged variant is read by either reader
- **THEN** it is refused, naming the row group
