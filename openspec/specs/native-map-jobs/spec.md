# native-map-jobs Specification

## Purpose

Allow game and command-line clients to bake local extracts and read the results without blocking a game loop.

## Requirements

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

### Requirement: Validated inputs for native joins
Native joins SHALL reject an invalid ID header, mismatched sidecar keys or counts, unsupported tool versions and point tiles that disagree with their set settings or release before publishing.

#### Scenario: Swapped keys
- **WHEN** consecutive rows of a layer in either companion table are exchanged
- **THEN** the join fails and any previous result remains intact

#### Scenario: Different point release
- **WHEN** the point set declares another release than its tiles
- **THEN** joining fails even if the tiles agree with each other

### Requirement: Validated native loads
Native loads SHALL check required coordinate and format metadata, schema and stored group checksums before returning map data.

#### Scenario: Impostor
- **WHEN** a Parquet file has a map tag but lacks required columns or metadata
- **THEN** the job fails even if it has no groups

### Requirement: Network cancellation
Native jobs SHALL observe cancellation during network response and body waits and free the writer slot without requiring the remote peer to finish responding.

#### Scenario: Stalled listing
- **WHEN** a client cancels a pending listing before publication
- **THEN** the job ends as cancelled and another write can start while the server still waits
