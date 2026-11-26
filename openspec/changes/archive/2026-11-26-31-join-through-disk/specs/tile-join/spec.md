## ADDED Requirements

### Requirement: Join in bounded memory

The join SHALL read the tiles one at a time, SHALL keep in memory only the pieces of the
groups whose last tile is not read yet, besides what decides which pieces belong together,
and SHALL write the joined file block by block. Its report SHALL give the most pieces kept
waiting at once. The joined file, its notice, its id file and its report but for run
figures SHALL NOT depend on this.

#### Scenario: Same joined files as before

- **WHEN** the sets of each test area and Kobe are joined by this change's code and by the
  code before it, with and without `--ids`
- **THEN** every joined file, notice and id file has the same SHA-256, and the reports are
  equal once their run times and memory figures are left out

#### Scenario: Bangkok 100 × 100 km joined

- **WHEN** the 100 × 100 km point set around Bangkok's anchor is joined
- **THEN** the join finishes on the owner's machine, and its report gives the process's
  peak memory and the most pieces kept waiting

#### Scenario: A river through many tiles

- **WHEN** a synthetic set holds a line cut into pieces in twenty tiles of one column and a
  lake merged from four tiles
- **THEN** the joined file equals the one joined with every tile in memory, and the most
  pieces kept waiting is at most the river's and the lake's pieces together
