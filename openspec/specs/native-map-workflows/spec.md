# native-map-workflows Specification

## Purpose

Let operators and game clients acquire source data, plan and resume large bakes, inspect files and use the local map panel with a standalone native installation.

## Requirements

### Requirement: Native acquisition and inspection
The native distribution SHALL fetch releases, elevation tiles and base maps, inspect raw data, dump files and report sizes without invoking Python.

#### Scenario: Fetch and verify
- **WHEN** an operator fetches an area and bakes the result
- **THEN** manifests and credits describe the sources, complete inputs can be reused, and independent readers can verify the output

### Requirement: Native world execution
The native implementation SHALL plan tiles from geographic selections, estimate the downloads, guard storage, execute bounded steps and resume a plan.

#### Scenario: Interrupted run
- **WHEN** an operator resumes after a completed step
- **THEN** matching published tiles are reused and pending work continues from the plan

### Requirement: Native panel and managed workflows
The native distribution SHALL provide the existing panel HTTP operations and expose map jobs through the asynchronous library without a Python runtime.

#### Scenario: Standalone operation
- **WHEN** a caller starts a workflow in the staged distribution
- **THEN** the server or managed client can observe completion or failure and read the generated map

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
