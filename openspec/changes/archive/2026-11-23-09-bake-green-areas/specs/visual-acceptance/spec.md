# Spec Delta

## ADDED Requirements

### Requirement: Green items per area

With green areas drawn, the views SHALL show: in Tokyo, the palace grounds and gardens
green inside the moats; in Osaka, the castle park green around the keep; in Kamikōchi,
forest over most of the box with trees in forest only and none on trails; in Boston, the
Common and the Public Garden green; in Bangkok, Lumphini Park green in the overview.

#### Scenario: Forest between trails

- **WHEN** the Kamikōchi `forest-trails` view is judged
- **THEN** trees stand on both sides of the trail and none on it

#### Scenario: Trees only in forest

- **WHEN** any view shows trees
- **THEN** every tree stands on a forest surface, none on water, park lawns or buildings
