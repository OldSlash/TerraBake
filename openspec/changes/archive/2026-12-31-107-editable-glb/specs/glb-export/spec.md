## ADDED Requirements

### Requirement: Editable map objects

On request the program and library SHALL produce a GLB with an independent named node and mesh per visible feature under its layer. The node SHALL identify its zero-based row within the input layer. Generated objects SHALL have their own names and bare ground SHALL remain selectable by square. The report SHALL count the objects of every layer. Without the request the export SHALL give the same grouped scene as before.

#### Scenario: Neighbouring buildings

- **WHEN** a house is moved in an editor
- **THEN** its walls, roof and any steps move together and the neighbouring house stays in place

#### Scenario: Object and its row

- **WHEN** an object names a row of an input layer
- **THEN** its shape lies where that row does, and the objects of a layer together have the surface the layer has in the grouped scene

#### Scenario: Small form

- **WHEN** an editable scene is exported in the small form and one feature spans the whole map
- **THEN** the heights of the other objects are no coarser than in the grouped small form

#### Scenario: Road pieces

- **WHEN** two segments meet and one crosses a square boundary
- **THEN** the visible parts of each segment belong to its own object, including the parts on either side of the boundary, and the common junction can be selected separately

#### Scenario: Trees

- **WHEN** the geometry of a tree is edited
- **THEN** no other tree's geometry changes

#### Scenario: Source omitted

- **WHEN** an editable scene is exported without embedded source files
- **THEN** the object names, layer indices and geometry remain available to an ordinary glTF importer
