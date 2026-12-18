# Spec Delta

## ADDED Requirements

### Requirement: Reuse validated remote metadata
World planning and subsequent piece fetches SHALL reuse validated source Parquet footers across work on unchanged objects. Reuse SHALL require matching source, release, type, key, length and reliable object identity. Unverifiable, stale, incomplete or corrupt entries SHALL be bypassed or refreshed before their ranges are used. Existing raw data verification SHALL remain in effect.

#### Scenario: Several pieces share the same files
- **WHEN** a plan and successive piece fetches use the same validated remote objects and the footer cache is intact
- **THEN** the later fetches request no further footer bodies for those objects and produce the same raw records and baked tile hashes as cold fetches

#### Scenario: Replacement of identical length
- **WHEN** an object's validator changes while its key, length and release remain unchanged
- **THEN** the next use refreshes its metadata and any dependent planning summary before selecting ranges

#### Scenario: Interrupted cache write
- **WHEN** a fetch leaves a truncated cache entry or a remote object lacks a reliable validator
- **THEN** a later fetch reads trusted source metadata or reports an error without publishing a partial result

### Requirement: Distinguish estimated and transferred bytes
The fetch report SHALL distinguish cold planning estimates, footer cache hits, actual source metadata bytes and actual group bytes. It SHALL describe treatment of suffix reads and retries so a controlled server's response body counts can be reconciled with the report. Cache reuse SHALL preserve the cold planning budget and selected tiles.

#### Scenario: Warm fetch with retry
- **WHEN** an instrumented test server replays identical source objects and a group request needs a retry
- **THEN** reported transfer counters account for the response body bytes delivered on each attempt, cached metadata contributes no transfer bytes and the cold estimate is unchanged
