# Spec Delta

## Purpose

Operators and clients need to know which integrity checks run during preparation and after transfer.

## ADDED Requirements

### Requirement: Document verification choices

The guide SHALL describe the default, lighter choices, independent controls and the boundary of client verification.

#### Scenario: Choosing a mode
- **WHEN** a producer reviews the release guide
- **THEN** the guide identifies the checks omitted by each lighter mode

#### Scenario: Receiving a file
- **WHEN** a client downloads a compressed distribution
- **THEN** the guide explains which bytes to verify and what passing means
