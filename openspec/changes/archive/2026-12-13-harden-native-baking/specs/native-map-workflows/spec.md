## ADDED Requirements

### Requirement: Verified native world resume
Native world jobs SHALL check tile identity, stored group checksums and required source companions before skipping output or cleaning up raw input.

#### Scenario: Missing companion or damaged page
- **WHEN** a previously finished tile lacks its sources or has a corrupted stored group
- **THEN** the job rebuilds that tile or fails without removing the required raw input

### Requirement: Verified native fetch reuse
Native fetch SHALL verify required manifest entries and raw files before reporting a cache hit.

#### Scenario: Interrupted cache
- **WHEN** a declared raw file is absent
- **THEN** fetch repairs the cache or returns an actionable failure
