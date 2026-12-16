# Spec Delta

## Purpose

Local clients need a low cost integrity check. The baker needs an explicit post-write validation step and the publisher always decodes every feature.

## ADDED Requirements

### Requirement: Select verification depth at city bake and publication

The default SHALL decode all groups and check internal seams. Fast SHALL verify all city and optional group checksums and decode line layers for seam checks. CRC SHALL check envelopes and all stored group checksums without decoding geometry or optional field payloads. Publication credit policy SHALL stay independent.

#### Scenario: Default
- **WHEN** a city is baked with no explicit mode
- **THEN** the staged city and companions are decoded before commit

#### Scenario: Corrupt payload
- **WHEN** a group outside the decoded layers is damaged
- **THEN** every mode fails

#### Scenario: Client
- **WHEN** the client verifies downloaded city bytes
- **THEN** a checksum mismatch fails without decoding features
