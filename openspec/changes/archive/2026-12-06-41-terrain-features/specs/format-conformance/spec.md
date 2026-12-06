# Spec Delta

## ADDED Requirements

### Requirement: Golden file with terrain features

`testdata/` SHALL hold a golden city file with its hand-written dump that has a terrain
point with an elevation, one without, a cliff in the wall layer and a land use polygon of
each of the kinds rock, scree and glacier, and a damaged variant with a terrain point whose
`zs` holds two values.

#### Scenario: Golden file with terrain features reads as written

- **WHEN** the golden file with terrain features is dumped by either reader
- **THEN** the output equals its hand-written dump byte for byte

#### Scenario: Two elevations refused by both readers

- **WHEN** the damaged variant is read by either reader
- **THEN** it is refused, naming the row group
