# Spec Delta

## MODIFIED Requirements

### Requirement: Ground anchors in native terrain work

The terrain bake, city bake and terrain join SHALL treat ground anchors so: an anchor whose
points the fetch does not cover takes its four points from the strip's terrain tile that
holds them; a terrain bake brings the strip's terrain tiles of other areas up to date,
rewriting their headers only; a city bake brings the strip's terrain tiles beside the city
tiles it wrote up to date; and a joined file samples from the fetch the anchors no tile
holds.

#### Scenario: Anchor in another area's tile

- **WHEN** an anchor of a grid tile lies in a tile of the strip that another area baked
  with its terrain, past this area's fetch, and the terrain is baked
- **THEN** the terrain tile's anchor holds the four points of the other area's terrain tile

#### Scenario: City baked again beside terrain

- **WHEN** an area is baked with its terrain into a strip, and the city alone of a
  neighbouring area is then baked
- **THEN** every terrain tile of the strip holds the anchors of the city tiles now beside it,
  and its points are unchanged

#### Scenario: Joined file after the tiles are gone

- **WHEN** an area is baked with `[output] join = true` and `keep_tiles = false`, and its
  terrain is baked and joined
- **THEN** the joined terrain file's anchors are sampled from the fetch
