# Spec Delta

## MODIFIED Requirements

### Requirement: Plan of the land

`citybake world plan <name>` SHALL, by default, take every cell of `world.toml`'s size that
holds land of the outline it names, widened by its coast margin, outside the excluded
countries, and the tiles that meet those cells. It SHALL write each piece as an area file of
`tiles` into the plan `<name>`, with the release, and SHALL fetch no map data.

#### Scenario: Excluded country
- **WHEN** the plan is made with a country excluded
- **THEN** no piece holds a tile of a cell whose land lies in that country alone

#### Scenario: Open sea
- **WHEN** the plan is made for a box of sea and coast
- **THEN** no tile of a cell farther from land than the coast margin is in a piece

#### Scenario: Excluded country at the pole
- **WHEN** the plan is made with a country excluded whose outline reaches the pole and the
  antimeridian
- **THEN** no cell whose land lies in that country alone is in the plan, the rows of cells at
  the pole included

#### Scenario: Coast shared with an excluded country
- **WHEN** the land outline and an excluded country's outline follow the same coast
- **THEN** a coastal cell whose land lies in that country alone is not in the plan, and a cell
  that also holds land of another country is
