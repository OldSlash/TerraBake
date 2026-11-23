# Spec Delta

## ADDED Requirements

### Requirement: Green layer and kind table

A city file SHALL have a layer named `green_areas` holding, per feature, its rings with
roles and a kind code: 0 unknown, 1 park, 2 grass, 3 forest.

#### Scenario: Forest read back

- **WHEN** a forest polygon with a clearing is written and read
- **THEN** both readers return kind 3, one outer ring and one hole

### Requirement: Tree point layer

When single trees are baked, a city file SHALL have a layer named `trees` holding, per
feature, one vertex: the position of a tree mapped by hand. Readers SHALL accept a file
without it.

#### Scenario: Layer absent

- **WHEN** a file has no `trees` layer
- **THEN** both readers read the file and report no tree points

### Requirement: Tree spacing in the header

The header SHALL state the tree spacing as an integer number of coordinate units; the
bake's starting value is 20 m.

#### Scenario: Spacing read

- **WHEN** a file baked with a unit of 0.1 m and a spacing of 20 m is read
- **THEN** its header states a tree spacing of 200 units

### Requirement: Tree placement rule

For grid cell (i, j) of the tree spacing S, counted from the box's corner, a reader SHALL
compute h = mix32(i·73856093 ⊕ j·19349663) modulo 2³², with mix32 the 32-bit finaliser of
MurmurHash3, and place a candidate at x = i·S + ⌊(h mod 65536)·S / 65536⌋,
y = j·S + ⌊⌊h / 65536⌋·S / 65536⌋.

#### Scenario: Same trees in two languages

- **WHEN** the Python test implementation and the viewer compute the candidates of the
  same 100 × 100 cells
- **THEN** both give the same integer positions

### Requirement: Trees in forest only

A candidate SHALL become a tree when its position lies inside a forest polygon of the
file by the even-odd rule over all its rings, and its size factor SHALL be
0.8 + 0.4·(mix32(h) mod 1024)/1024.

#### Scenario: Clearing

- **WHEN** a candidate falls inside a hole of a forest polygon
- **THEN** no tree is placed there

### Requirement: Green kind and tree spacing key

The green layer (code 5) SHALL store its kind in the common column `kind` and add no
column of its own; the tree point layer (code 6) SHALL store one part of one vertex per
tree and kind 0. The header key of the tree spacing SHALL be `tree_spacing`, an integer.

#### Scenario: Spacing in the dump

- **WHEN** a file with a tree spacing of 200 units is dumped
- **THEN** the dump holds the line `header tree_spacing 200`

## MODIFIED Requirements

### Requirement: Layer codes

The column `layer` SHALL hold the layer's code: 1 `buildings`, 2 `segments` (roads and
rail), 3 `water_areas`, 4 `water_lines`, 5 `green_areas`, 6 `trees`; 0 is unknown. The
header's `layers` object and the dump SHALL use these names. A reader SHALL return rows
of a layer code it does not know as a layer named `layer<code>`.

#### Scenario: Unknown layer

- **WHEN** a file holds rows with layer code 9
- **THEN** the reader returns them as layer `layer9` and reads the rest of the file
