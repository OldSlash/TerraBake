# Spec Delta

## Purpose

A working notice from another area in the same release passed publication. The credits must describe the files a reader receives.

## ADDED Requirements

### Requirement: Validate source attribution during publication

The publisher SHALL reject missing, unrelated or inconsistent working credits, verify each staged tile against its source table, and deliver the selected datasets and release with the selected Places credits. Failure SHALL leave old snapshots intact and the requested ID available.

#### Scenario: Foreign point notice
- **WHEN** the working notice belongs to another area in the same release or includes incorrect source counts
- **THEN** publication fails before publishing the new ID

#### Scenario: Grid subset
- **WHEN** the working grid includes other releases or datasets
- **THEN** the selected release and its contributing datasets appear in the snapshot notice

#### Scenario: Mismatched source table
- **WHEN** the staged sources disagree with the embedded credit
- **THEN** the job identifies the affected tile and fails
