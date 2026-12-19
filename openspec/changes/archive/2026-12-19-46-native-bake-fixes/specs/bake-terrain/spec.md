# Spec Delta

## MODIFIED Requirements

### Requirement: Terrain fetch covers the grid

The terrain bake, by either baker, SHALL stop before writing, naming the area and the fetch
command to run, when a grid point needs a tile that the fetch neither stored nor recorded
as absent at a level the fetch asks over its whole region: every GSI level, and
Mapterhorn's finest zoom. At a coarser Mapterhorn zoom, which the fetch asks only under an
absent tile, a tile the fetch did not ask for SHALL count as holding no data, and the next
level SHALL answer the point.

#### Scenario: Area larger than its fetch

- **WHEN** an area's size is widened after its terrain was fetched, so that its east edge
  lies past the tiles the fetch asked for
- **THEN** `citybake bake-terrain` exits with code 1, names the area and says to run
  `citybake fetch-terrain` with `--force`, and writes nothing

#### Scenario: Edge of the finest zoom

- **WHEN** a Mapterhorn fetch holds a tile of its finest zoom beside an absent one that
  lies under another tile of the next coarser zoom, with the coarser tiles under both, and
  a grid point of the stored tile lies within half a pixel of the absent one
- **THEN** neither baker stops, the point takes its height from the coarser zoom, and the
  native terrain tile has the bytes of the reference's

#### Scenario: Fetch without the coarser tile beside the edge

- **WHEN** the same fetch holds the coarser tile under the absent tile only, as fetches
  made before stored it
- **THEN** neither baker stops, the point is written as a point without data, and the
  native terrain tile has the bytes of the reference's
