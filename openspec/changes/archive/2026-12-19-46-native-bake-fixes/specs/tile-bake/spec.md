# Spec Delta

## ADDED Requirements

### Requirement: Tile folder without an index

A bake, by either baker, SHALL write into a tile folder no file that lists its tiles, and
the two bakers SHALL write files of the same names for the same area and settings.

#### Scenario: Same names from both bakers

- **WHEN** Kamikōchi is baked in point mode by the reference and by the native baker into
  two empty folders
- **THEN** the two folders hold files of the same names, and neither holds
  `tile-index.json`

## REMOVED Requirements

### Requirement: Staged city tile index

**Reason**: Since `44-no-tile-index` a set and a strip are found by their files. An index
beside them goes stale as soon as a tile is placed by the reference baker, by a copy or by
hand, and the viewer then shows only the tiles the index names.

**Migration**: Nothing reads the file after this change: the viewer takes a folder's tiles
from its listing. A `tile-index.json` left by an earlier native bake may be deleted.
