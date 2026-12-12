## ADDED Requirements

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
