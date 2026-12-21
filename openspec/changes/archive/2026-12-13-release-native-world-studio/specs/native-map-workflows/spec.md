## ADDED Requirements

### Requirement: Regional and planetary jobs
The native panel SHALL accept compact edited world selections beyond the local tile limit, expand them into strip tiles in bounded pieces, respect additions and exclusions, and publish incremental progress. It SHALL protect existing outputs and separate incompatible tile sizes. A job SHALL support cancellation and continuing from verified work.

#### Scenario: Interrupted large selection
- **WHEN** a broad selection is stopped after a piece was published and then resumed
- **THEN** verified output survives, remaining selected tiles can be baked and the erased area stays excluded

#### Scenario: Other edge
- **WHEN** an operator chooses a different edge with the default output location
- **THEN** the job uses a compatible separate grid and keeps the other size available
