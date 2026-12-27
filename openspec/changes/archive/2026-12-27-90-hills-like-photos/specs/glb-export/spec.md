# Spec Delta

## ADDED Requirements

### Requirement: Placed on terrain as in the plain look

On terrain the GLB SHALL place streets, houses, water and the ground between them by the same rules as the viewer's plain look, at the
same heights within 5 cm.

#### Scenario: House on a slope

- **WHEN** the viewer lifts the roof of a house on a slope so that a storey shows on its high side
- **THEN** the house has the same foot and the same roof in the GLB, and climbs in the same steps where it does there
