# Spec Delta

## ADDED Requirements

### Requirement: World grid beside a grid of another edge

Where no output folder is named and the grid in the default folder was baked with another tile edge, the world grid
SHALL take a folder of its own edge, show it as the output folder, and be painted and baked there. A grid the
server refuses SHALL be told with its reason in the language of the page.

#### Scenario: Painting beside a grid of 1 km

- **WHEN** `data/baked/grid` holds tiles of 1 km, the world grid has the edge of 4 km, and the left button is drawn
  over the map at 40 km across with Paint
- **THEN** the squares under the brush are selected, and the output folder shown is `data/baked/world-4000m`

#### Scenario: Folder named by hand

- **WHEN** `data/baked` is typed as the output folder there
- **THEN** the panel says that the grid was baked with another edge, naming the file
