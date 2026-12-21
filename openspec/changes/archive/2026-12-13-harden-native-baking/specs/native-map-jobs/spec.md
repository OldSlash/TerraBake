## ADDED Requirements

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
