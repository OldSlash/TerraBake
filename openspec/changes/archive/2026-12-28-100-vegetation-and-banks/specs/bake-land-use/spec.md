# Spec Delta

## ADDED Requirements

### Requirement: Car parks below the ground

A parking polygon that the source puts on a level below 0 SHALL keep only what lies beside the parks, the grass and the woods of its
tile. One of which nothing is left SHALL be dropped and counted as "underground". No other land use SHALL be cut or dropped for its level.

#### Scenario: Park above an underground car park

- **WHEN** a car park with level −1 lies beneath a park with ponds and paths
- **THEN** the park is drawn with its grass, and no parking covers it

#### Scenario: Car park on the ground

- **WHEN** a car park with no level, or with level 0, lies in a park
- **THEN** it is baked as it is mapped

#### Scenario: Sunken plaza

- **WHEN** a pedestrian area or a platform with level −1 lies beside a park
- **THEN** it is baked as it is mapped, for the level is only an order of drawing there
