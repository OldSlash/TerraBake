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
Native loads SHALL check required coordinate and format metadata, schema, size limits and stored group ranges before returning map data. A full load SHALL verify every stored group checksum. A selective city read SHALL verify every selected group before decoding and identify its verification scope. It SHALL NOT claim that omitted payloads passed verification.

#### Scenario: Impostor
- **WHEN** a Parquet file has a map tag but lacks required columns or metadata
- **THEN** the job fails even if it has no groups

#### Scenario: Corruption in one layer
- **WHEN** a buildings payload is damaged but the directory and a requested segment layer are valid
- **THEN** reading only segments succeeds with only selected groups verified, while a buildings read and a full load fail with a group diagnostic

#### Scenario: Invalid unselected range
- **WHEN** an omitted group has an invalid range in the directory
- **THEN** a selective read fails before exposing data

### Requirement: Network cancellation
Native jobs SHALL observe cancellation during network response and body waits and free the writer slot without requiring the remote peer to finish responding.

#### Scenario: Stalled listing
- **WHEN** a client cancels a pending listing before publication
- **THEN** the job ends as cancelled and another write can start while the server still waits

### Requirement: Standalone reader completion notification
The reader DLL SHALL support optional callback submission in the C interface and preserve the original polling functions, status values and result layout. Each accepted callback job SHALL issue exactly one notification, counted from submission through release, with the caller token and the published terminal status. Rejected submissions SHALL produce no notification.

#### Scenario: Early completion
- **WHEN** a reader job finishes before its submission returns
- **THEN** the caller can observe its notification and retrieve its complete result using the returned handle

#### Scenario: Error and cancellation
- **WHEN** a worker fails or observes cancellation
- **THEN** the notification carries the corresponding terminal state and release waits for the callback to finish

#### Scenario: Existing native caller
- **WHEN** a native application submits a job through wm_start
- **THEN** it can poll, copy the result and release the job as before

### Requirement: Unity task completion
The C# adapter SHALL call the standalone reader DLL directly and provide typed asynchronous reads without periodic polling, spinning or blocking the Unity thread on worker completion. It SHALL retain callback state through completion, prevent inline user continuations on the native callback and release jobs on success, error and cancellation.

#### Scenario: Unity consumes a tile
- **WHEN** a caller awaits a selected read from a path, supplied bytes or a pinned snapshot
- **THEN** the resulting managed tile retains its selected geometry and requested optional fields after native release

#### Scenario: Cancellation and recovery
- **WHEN** the caller cancels a pending read or a read fails
- **THEN** the task reports cancellation or failure without a partial tile and subsequent reads can use the released capacity

### Requirement: Selective city access
The reader SHALL accept a local path or supplied bytes and an explicit city layer selection. Its logical reads SHALL be limited to file framing, metadata and selected group ranges, without decoding skipped layers. Results SHALL equal the corresponding full decode in file order. A known absent base layer SHALL yield an empty result. Invalid selectors SHALL fail.

#### Scenario: Read only roads and rail
- **WHEN** the same mixed tile is opened by path and by memory for segments only
- **THEN** both results match the full segment rows and a trace at the byte source contains no requests for building payloads

#### Scenario: Empty city
- **WHEN** a reader requests a known layer in a valid empty tile
- **THEN** it returns the coordinate metadata and an empty typed layer

### Requirement: Reader distribution independent of baking
A game SHALL be able to decode prepared tiles offline using a standalone reader package without the baker, DuckDB, GEOS, C++ writer libraries, Python, web panel or a service. The full toolkit SHALL retain its established commands and managed byte-load behaviour.

#### Scenario: Clean reader installation
- **WHEN** a C# test host receives only the reader distribution and representative tile files
- **THEN** it reads typed layers without finding any baker binaries or starting a network service

#### Scenario: Legacy load
- **WHEN** an existing managed client loads a valid tile using the full toolkit
- **THEN** it still receives the original file bytes after full verification

### Requirement: Typed managed results
The Unity-compatible C# API SHALL return typed metadata, integer coordinates, part offsets and roles, layer attributes and available graph or optional data asynchronously. Applications SHALL need no Parquet parser. Completed results SHALL remain usable after the job is released. Failure and cancellation SHALL release native resources without exposing partial arrays.

#### Scenario: Building with courtyard and road crossing
- **WHEN** the managed test host reads a polygon with a hole and a cut road with spans
- **THEN** its arrays preserve the reference units, vertices, ring boundaries, roles, road identifiers where present and spans even after the job is released

#### Scenario: Cancellation and recovery
- **WHEN** reads repeatedly fail or are cancelled and the same client then reads a valid tile
- **THEN** no partial result escapes, outstanding handles return to their initial count and the valid read succeeds
