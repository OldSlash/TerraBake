## ADDED Requirements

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
