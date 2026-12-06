# Spec Delta

## MODIFIED Requirements

### Requirement: Buildings and points copied

Buildings, road points, trees and terrain points SHALL be copied from their tiles
unchanged; in the joined file every terrain point lies in the whole-map block.

#### Scenario: Buildings of a set

- **WHEN** a set is joined
- **THEN** the joined file holds every building of every tile once, with the same vertices
  and columns

#### Scenario: Terrain points of a set

- **WHEN** a set holding terrain points in several tiles is joined
- **THEN** the joined file holds each once, with its kind and `zs`, in the whole-map block
