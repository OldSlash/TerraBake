# Spec Delta

## MODIFIED Requirements

### Requirement: Points in the tile that owns them

Road points, trees and terrain points SHALL each go, unchanged, to the one tile that owns
their vertex.

#### Scenario: Every point once

- **WHEN** an area's road points, trees and terrain points are tiled
- **THEN** each appears in exactly one tile, at its own coordinates
