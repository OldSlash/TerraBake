# Spec Delta

## MODIFIED Requirements

### Requirement: Reliable companion identity and attribution
An enabled companion SHALL identify its base tile, release, row identity and selected fields. The reader SHALL reject mismatched companions, invalid row links and invalid dictionary references. The baker SHALL write the same companion bytes for identical input. Independent readers SHALL agree on values and retain source credits.

#### Scenario: Wrong companion
- **WHEN** a companion from a different tile or prior row layout is supplied
- **THEN** the requested extra data fails to load with a diagnostic identifying the mismatch

#### Scenario: Cross-engine readback
- **WHEN** a tile is baked twice with all extra options active
- **THEN** the companion hashes agree, and the Rust and JavaScript readers return equivalent linked values, missing values and source identifiers

## REMOVED Requirements

### Requirement: Fields the reference baker does not bake

**Reason**: The reference baker is removed; the native baker bakes all nine `[extras]` keys.
**Migration**: None; settings files keep the same keys.
