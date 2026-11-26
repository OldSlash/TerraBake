## ADDED Requirements

### Requirement: Terrain joined block by block

The terrain join SHALL hold the points of one block of the joined grid at a time, besides
the edge rows of the tiles already read that a later tile shares, and SHALL write the
joined terrain file block by block. The joined terrain file, its notice and its report but
for run figures SHALL NOT depend on this.

#### Scenario: Same joined terrain as before

- **WHEN** the terrain tiles of each test area and Kobe are joined by this change's code
  and by the code before it
- **THEN** every joined terrain file and notice has the same SHA-256, and the reports are
  equal once their run times are left out

#### Scenario: Neighbours still checked

- **WHEN** one terrain tile of a synthetic set disagrees with its neighbour at a shared
  edge point in another block of the joined grid
- **THEN** the join exits with code 1, names the tile and the point, and writes nothing
