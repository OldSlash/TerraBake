# Spec Delta

## MODIFIED Requirements

### Requirement: Mapterhorn tiles with a coarser tile where one is missing

For Mapterhorn the fetch, by either baker, SHALL request the tiles over the area's fetched
region at the zoom the settings give, or else at the zoom it chooses ("Mapterhorn zoom
chosen from the spacing"). Where the server answers 404, it SHALL request the tile of the
next coarser zoom that contains it and those that contain the stored tiles touching it,
down to `min_zoom` (12 by default), and record which zoom each stored tile has.

#### Scenario: Only a coarse source over the area

- **WHEN** Bangkok is fetched and the server has no tile finer than zoom 12 there
- **THEN** the stored tiles are of zoom 12 and the manifest says so for each, beside the
  zoom the fetch asked for

#### Scenario: Stored tile beside an absent one

- **WHEN** at the asked zoom a tile is stored and the tile east of it is absent, the two
  lying under different tiles of the next coarser zoom
- **THEN** the fetch stores both coarser tiles, the manifest lists them with their zoom,
  and the two bakers' fetches hold the same tiles

#### Scenario: Stored tile away from any absent one

- **WHEN** every tile touching a stored tile is stored as well
- **THEN** the fetch asks no coarser tile for it
