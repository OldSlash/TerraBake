## REMOVED Requirements

### Requirement: Clipping to the area

**Reason**: Every tile that touches the area is baked whole, and no feature is cut at the
area's outline (`tile-bake`, "Every tile of the area baked whole"); lines are cut at tile
borders, areas clipped to tiles, and buildings and points kept in the tile that owns them
(`tile-grid`).

**Migration**: None for readers; every area is baked again as a tile set. A joined file
covers the area's whole tiles, so a 10 × 10 km test area at 1 000 m tiles keeps its extent
of [−5000, −5000, 5000, 5000].
