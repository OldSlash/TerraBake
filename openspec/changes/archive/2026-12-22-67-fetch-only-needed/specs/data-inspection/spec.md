# Spec Delta

## ADDED Requirements

### Requirement: Types not fetched named

The inspection of a fetch without `place`, `connector` or `building_part` SHALL finish, SHALL
name the types that were not fetched, and SHALL give no count for them rather than a count of 0.
Every other figure SHALL be the one the same fetch gives with those types present.

#### Scenario: Default fetch inspected

- **WHEN** `citybake inspect` runs on a fetch of the seven default types
- **THEN** it exits with code 0, lists `building_part`, `connector` and `place` as not fetched,
  and leaves the building part and place counts out

#### Scenario: Full fetch inspected

- **WHEN** the same area is inspected from a fetch that also holds the three types
- **THEN** the counts of the seven types are equal in both inspections
