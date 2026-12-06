# Spec Delta

## MODIFIED Requirements

### Requirement: Buildings and points copied

Buildings, road points, trees, terrain points and infrastructure features SHALL be copied
from their tiles unchanged; in the joined file every terrain point lies in the whole-map
block, and an infrastructure feature in the block owning the centre of its box, or the
whole-map block when it is larger than a block.

#### Scenario: Buildings of a set

- **WHEN** a set is joined
- **THEN** the joined file holds every building of every tile once, with the same vertices
  and columns

#### Scenario: Terrain points of a set

- **WHEN** a set holding terrain points in several tiles is joined
- **THEN** the joined file holds each once, with its kind and `zs`, in the whole-map block

#### Scenario: Infrastructure of a set

- **WHEN** a set baked with `types = ["power"]` is joined
- **THEN** the joined file holds every power feature of every tile once, whole, with its
  kind and height
