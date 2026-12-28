# Spec Delta

## ADDED Requirements

### Requirement: Exposed building bases on slopes

When placement adds visible height solely to reach the ground, the wall SHALL have rows of windows only for whole storeys, counted from the roof down, and what is left under the lowest one, of what was added, SHALL read as a base without windows. The base SHALL be lower than a storey and no higher than what was added. What the height counts from SHALL stay as it is, and the roof SHALL clear the ground. A look that draws no windows needs no base.

#### Scenario: Downhill wall

- **WHEN** a low building on a slope needs a deeper wall on its downhill side
- **THEN** the downhill wall reaches the ground, the extra depth appears as a base, whole rows of windows stand above it and the uphill frontage remains visible

#### Scenario: Room for a storey more on the low side

- **WHEN** the slope adds more than the height of a storey to a house
- **THEN** the low side has a row of windows more, and no blank wall as high as a storey stands under it

#### Scenario: Same building on level ground

- **WHEN** the ground is level under the outline
- **THEN** the building keeps its given height without an extra base

### Requirement: Continuous outlines on stepped buildings

Where a building climbs in steps, its parts SHALL preserve the footprint, courtyards and visible continuity of the building. There SHALL be no open seam, doubled wall or isolated sliver at a step, and no wall across a yard, closed or open to one side.

#### Scenario: Long narrow building across uneven ground

- **WHEN** adjoining sections meet at different roof heights
- **THEN** the higher wall closes the step, the lower section meets it and the original outside edge continues through the joint

#### Scenario: Building around a yard

- **WHEN** a cut runs through both wings of a building around a yard
- **THEN** it parts the wings, and the yard stays open from one side to the other
