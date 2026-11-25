## MODIFIED Requirements

### Requirement: Template trees in forest

The viewer SHALL place template trees by its own placement rule on the grid that
`?treestep=` sets, and draw each as one template (a cone on a short trunk) scaled by its
size factor, as instances of a single mesh, using the depth buffer.

#### Scenario: Same trees on reload

- **WHEN** the same file is loaded twice
- **THEN** the trees stand at the same positions with the same sizes

## ADDED Requirements

### Requirement: Template tree grid from the address

The viewer SHALL take the grid step of the template trees from `?treestep=` in metres,
20 m when it is not given, and SHALL place trees on a grid of S = step / unit coordinate
units of the file. It SHALL NOT take the grid from the file. A step that is not a number
above 0, or not a whole number of the file's units, SHALL give an error naming `treestep`,
and the page SHALL mark itself failed.

#### Scenario: Default grid

- **WHEN** a file with a unit of 0.1 m is shown without `?treestep=`
- **THEN** its template trees are the candidates of the grid of 200 units that lie in
  forest, and every named view equals its newest accepted image as `--compare` counts it

#### Scenario: Coarser grid

- **WHEN** `?treestep=40` is given for a file with a unit of 0.1 m
- **THEN** the template trees are the candidates of the grid of 400 units that lie in
  forest

#### Scenario: Step not a whole number of units

- **WHEN** `?treestep=0.25` is given for a file with a unit of 0.1 m
- **THEN** the page shows an error naming `treestep` and is marked failed

#### Scenario: File that still holds a tree spacing

- **WHEN** a file baked before this change, whose header holds `tree_spacing` 100, is
  shown without `?treestep=`
- **THEN** its template trees stand on the grid of 200 units, and the field is not used

### Requirement: Template tree placement rule

For grid cell (i, j) of step S, counted from the file's coordinate origin (0, 0) for any
integers i and j, negative ones included, the viewer SHALL compute
h = mix32((i·73856093 mod 2³²) ⊕ (j·19349663 mod 2³²)), with mix32 the 32-bit finaliser
of MurmurHash3, and place the cell's candidate at x = i·S + ⌊(h mod 65536)·S / 65536⌋,
y = j·S + ⌊⌊h / 65536⌋·S / 65536⌋, in integers.

#### Scenario: Pinned candidates

- **WHEN** the candidates of cells (3, 5) and (−1, −1) are computed with S = 200
- **THEN** they stand at (728, 1060) and (−143, −127), the positions the rule gave before
  this change

#### Scenario: Cell west of the origin

- **WHEN** the candidate of a cell (−1, j) is computed
- **THEN** its x lies in [−S, 0)

### Requirement: Template trees inside forest

A candidate SHALL become a template tree when its position lies inside a forest polygon
of the file by the even-odd rule over all the polygon's rings and no clearance of the
viewer leaves it out; its size factor SHALL be 0.8 + 0.4·(mix32(h) mod 1024)/1024.

#### Scenario: Clearing

- **WHEN** a candidate falls inside a hole of a forest polygon
- **THEN** no tree is placed there
