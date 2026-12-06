# Spec Delta

## ADDED Requirements

### Requirement: Rock and glacier kinds

Features of `land` with subtype rock SHALL get kind scree when their class is scree or
shingle and kind rock otherwise; features with subtype glacier SHALL get kind glacier.

#### Scenario: Scree slope

- **WHEN** a `land` polygon has subtype rock and class scree
- **THEN** it is baked with kind scree, not sand

#### Scenario: Bare rock

- **WHEN** a `land` polygon has subtype rock and class bare_rock
- **THEN** it is baked with kind rock

#### Scenario: Glacier

- **WHEN** a `land` polygon has subtype glacier
- **THEN** it is baked with kind glacier

### Requirement: Terrain features not counted as drops

Points and lines of `land` subtypes physical and rock SHALL be left to the terrain point and
wall layers and SHALL NOT be counted as drops of the land use layer.

#### Scenario: Peak in the land data

- **WHEN** the raw data holds a peak point
- **THEN** the land use report counts no drop for it

## MODIFIED Requirements

### Requirement: Open land and parking

Features of `land` with subtype shrub SHALL get kind shrub, with subtype sand kind sand,
with subtype wetland kind wetland; subtypes rock and glacier SHALL get the kinds of their
own requirement; other `land` features SHALL be skipped. Parking polygons of
`infrastructure` (subtype transit, class parking) SHALL get kind parking; other
infrastructure features SHALL be skipped. Other points and lines SHALL be dropped and
counted.

#### Scenario: Parking lot

- **WHEN** a parking polygon is in the infrastructure data
- **THEN** it is baked with kind parking

#### Scenario: Sand stays sand

- **WHEN** a `land` polygon has subtype sand
- **THEN** it is baked with kind sand
