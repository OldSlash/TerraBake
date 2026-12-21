# Spec Delta

## Purpose

The managed reader copies and parses the original manifest for every pinned tile. Identity mismatches are discovered after decoding the requested city groups.

## ADDED Requirements

### Requirement: Reuse a pinned snapshot for selective reads

The reader SHALL reuse the parsed manifest for handle-based requests and reject a mismatched identity before decoding city row groups by default. An explicit opt-out MAY skip only the tile identity comparison. A closed handle SHALL reject new work while accepted jobs retain their snapshot.

#### Scenario: Close during a read
- **WHEN** a client closes the snapshot after a job was accepted
- **THEN** the job can finish and release its own result and a further submission fails

#### Scenario: Early rejection
- **WHEN** a tile has a different address and a corrupt payload
- **THEN** a checked read reports the identity mismatch before decoding payload bytes

#### Scenario: Trusted input
- **WHEN** a caller explicitly disables the identity comparison
- **THEN** a valid swapped tile may be read and a corrupt selected payload still fails
