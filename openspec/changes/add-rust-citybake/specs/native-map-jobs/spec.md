# Native map jobs

## Purpose

Allow game and command-line clients to bake local extracts and read the results without blocking a game loop.

## ADDED Requirements

### Requirement: Native bake
The library SHALL provide a native path from raw extracts and settings to city and terrain tiles and joined files, preserving the existing format, source credits and optional graph and identifiers.

#### Scenario: A game requests a road graph
- **WHEN** a client bakes with the graph enabled and IDs requested
- **THEN** independent readers can find the nodes and associate each row with its ID

#### Scenario: Bad input
- **WHEN** a required raw file fails integrity checks
- **THEN** the job fails before publishing a replacement set

### Requirement: Background interface
The DLL SHALL expose a versioned C interface for submitting work, polling, cancellation, obtaining results and errors, and releasing jobs without requiring Python.

#### Scenario: Load a tile
- **WHEN** a client submits a read and polls until completion
- **THEN** the client can obtain the validated map data until it releases the handle

#### Scenario: Cancel work
- **WHEN** cancellation is observed before publication
- **THEN** the job ends as cancelled and the previous output remains available

#### Scenario: Unknown job
- **WHEN** a client polls a released job
- **THEN** the API returns an invalid handle status

### Requirement: Comparison
The project SHALL provide repeatable paired measurements and distinguish performance from fidelity.

#### Scenario: Compare a bake
- **WHEN** both engines process the same extract
- **THEN** the comparison reports time, memory, and differences in decoded output
