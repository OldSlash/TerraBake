# Spec Delta

## MODIFIED Requirements

### Requirement: Third-party notices

`THIRD-PARTY-NOTICES.md` SHALL list every runtime dependency and every bundled component
with its licence. No component SHALL be offered only under a copyleft licence.

#### Scenario: GEOS duties stated

- **WHEN** the notices are read
- **THEN** every runtime crate and every library file of the packages is listed with its
  licence, and none is offered only under LGPL, GPL, MPL or another copyleft licence

## REMOVED Requirements

### Requirement: GEOS with the native baker

**Reason**: The native baker no longer uses GEOS; its geometry runs on crates under MIT or
Apache-2.0.
**Migration**: None; a package holds no GEOS file and owes no LGPL-2.1 duties.
