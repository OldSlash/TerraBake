## MODIFIED Requirements

### Requirement: Tree point layer

A city file baked with the tree point layer SHALL have a layer named `trees` holding, per
feature, one vertex: the position of a tree mapped one by one in the data. Readers SHALL
accept a file without it.

#### Scenario: Layer absent

- **WHEN** a file has no `trees` layer
- **THEN** both readers read the file and report no tree points

#### Scenario: Trees read back

- **WHEN** a file with two mapped trees is written and read
- **THEN** both readers return a `trees` layer of two features, each with one part of one
  vertex and kind 0

## REMOVED Requirements

### Requirement: Tree spacing in the header

**Reason**: The grid of template trees is a choice of the program that draws the map,
not a fact of the data. The viewer now sets it (`?treestep=`, see the viewer spec), so the
bake no longer writes it.

**Migration**: A reader that draws template trees takes the grid step from its own
settings; the viewer's default of 20 m gives the trees it placed from a `tree_spacing` of
200 units at 0.1 m. Files baked before this change still hold the field; readers ignore it
as a header field they do not know.

### Requirement: Tree placement rule

**Reason**: A rule for drawing, not part of the format. It moves unchanged into the viewer
spec ("Template tree placement rule"), counted from the file's coordinate origin.

**Migration**: Readers other than the viewer may use any rule of their own; the viewer's
tests keep the candidates of the old rule as fixed numbers.

### Requirement: Trees in forest only

**Reason**: Part of the drawing rule; it moves into the viewer spec ("Template trees
inside forest").

**Migration**: None for the file: forest polygons stay in the green layer with kind 3.

### Requirement: Green kind and tree spacing key

**Reason**: The header key `tree_spacing` goes. The column rules of the green and tree
point layers stay, in "Green and tree point columns".

**Migration**: None; the columns do not change.

## ADDED Requirements

### Requirement: Green and tree point columns

The green layer (code 5) SHALL store its kind in the common column `kind` and add no
column of its own; the tree point layer (code 6) SHALL store one part of one vertex per
tree and kind 0, and add no column of its own. The header SHALL hold no tree spacing.

#### Scenario: Tree in the dump

- **WHEN** a file with one mapped tree at (2600, 100) in block 0 is dumped
- **THEN** its `trees` layer holds the lines `feature 0 block 0 kind 0`, `part outer 1` and
  `vertex 2600 100`, and no `attr` line

#### Scenario: Header without tree spacing

- **WHEN** a city file baked after this change is dumped
- **THEN** no line of the dump starts with `header tree_spacing`
