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

### Requirement: Native world selection
The native panel SHALL return bounded visible tiles in the world's strip coordinates with published coverage from the output directory. It SHALL reject malformed, duplicate, oversized or incompatible selections and require explicit permission to replace existing tiles.

#### Scenario: Existing grid
- **WHEN** an operator requests coverage after restarting the server
- **THEN** published city squares in the requested viewport appear even without a run record

#### Scenario: Invalid or stale request
- **WHEN** a user submits an invalid address or an unconfirmed replacement
- **THEN** the service rejects it before queuing work

### Requirement: Observable selected bake
A selection SHALL run through the serialized native queue, use the chosen source and bake settings, expose the tile being baked, and publish selected city tiles incrementally. Completed work SHALL remain accessible after cancellation or failure.

#### Scenario: Sparse selection
- **WHEN** a user paints separated squares in a small region
- **THEN** the run records the requested addresses and bakes those squares, leaving the intervening ones unbaked

### Requirement: Regional and planetary jobs
The native panel SHALL accept compact edited world selections beyond the local tile limit, expand them into strip tiles in bounded pieces, respect additions and exclusions, and publish incremental progress. It SHALL protect existing outputs and separate incompatible tile sizes. A job SHALL support cancellation and continuing from verified work.

#### Scenario: Interrupted large selection
- **WHEN** a broad selection is stopped after a piece was published and then resumed
- **THEN** verified output survives, remaining selected tiles can be baked and the erased area stays excluded

#### Scenario: Other edge
- **WHEN** an operator chooses a different edge with the default output location
- **THEN** the job uses a compatible separate grid and keeps the other size available
