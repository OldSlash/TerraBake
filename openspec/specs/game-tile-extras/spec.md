# game-tile-extras Specification

## Purpose

Let each game choose the street, place and building data it consumes while keeping existing city tiles usable on their own.

## Requirements

### Requirement: Independent bake and read settings
The baker SHALL offer separate settings for road names, Places, roof shape, facade material and floor count in the documented settings and presets. Each SHALL default to off. The reader SHALL expose available fields and accept independent selections. Enabling extras SHALL leave the base city bytes unchanged for the same inputs and completed seams.

#### Scenario: Legacy settings
- **WHEN** a bake runs with an existing preset that omits all extra settings
- **THEN** it emits no extra companion and its default outputs match the corresponding bake without extra data

#### Scenario: Just floor counts
- **WHEN** a preset enables only floor counts and a game asks for floors and roofs
- **THEN** floors are available, roofs are reported as disabled and no Places or street data is required

### Requirement: Street names follow road pieces
With street names enabled the baker SHALL store distinct nonempty primary road names once per tile in a deterministic dictionary. Each emitted road piece SHALL resolve to its source road's name or an explicit missing value without requiring the optional ID export.

#### Scenario: Repeated and missing names
- **WHEN** two roads share a name, one crosses into another tile and another road has no name
- **THEN** each affected tile stores the shared name once, every corresponding piece resolves to it and the unnamed road has no name

### Requirement: Places form an independent point layer
A requested Places layer SHALL carry valid source points with their identifiers, integer positions in the tile's system, available primary names and categories, and provenance. Each point SHALL belong to its owner tile under the existing point rule. A place SHALL remain independent of any building it overlaps.

#### Scenario: Place on an edge
- **WHEN** neighbouring tiles are baked separately with a place exactly on their common edge
- **THEN** the combined results contain that place once with the same coordinates and category as a joint bake

#### Scenario: No places in the tile
- **WHEN** a client opens an enabled Places layer with no rows
- **THEN** the reader reports an available empty layer, distinct from disabled or missing required data

### Requirement: Sparse building data stays observable
For each enabled building field the baker SHALL preserve valid observed values and return unknown for absent or unusable values. It SHALL report known and total emitted building rows for that field, including a missing source column diagnostic when applicable. Derived height or defaults SHALL NOT substitute for observed floor count, material or roof shape.

#### Scenario: Sparse data
- **WHEN** an emitted building has a roof shape and measured height but no material or floor count
- **THEN** the result preserves the roof shape, leaves both missing fields unknown and keeps the base height and its source unchanged

#### Scenario: Whole column absent
- **WHEN** the selected source has no facade material column and facade material is enabled
- **THEN** the bake reports the missing column and zero known materials by counting populated values among emitted buildings

### Requirement: Reliable companion identity and attribution
An enabled companion SHALL identify its base tile, release, row identity and selected fields. The reader SHALL reject mismatched companions, invalid row links and invalid dictionary references. The reference and native bakers SHALL reproduce the same companion bytes for identical input. Independent readers SHALL agree on values and retain source credits.

#### Scenario: Wrong companion
- **WHEN** a companion from a different tile or prior row layout is supplied
- **THEN** the requested extra data fails to load with a diagnostic identifying the mismatch

#### Scenario: Cross-engine readback
- **WHEN** both bakers produce a tile with all extra options active
- **THEN** the companion hashes agree and the Python, Rust and JavaScript readers return equivalent linked values, missing values and source identifiers

### Requirement: Fields the reference baker does not bake

The reference baker SHALL read a settings file holding any `[extras]` key the native baker
knows. With a key on that it cannot bake (building names, speed limits, prohibited
transitions, operating status) it SHALL stop before reading data, naming the key and the
native baker; with every such key off it SHALL bake as it did before the keys existed.

#### Scenario: Shipped settings

- **WHEN** the reference baker bakes Kamikōchi with the shipped `bake.toml`
- **THEN** the bake finishes, and its tiles, side files, set descriptor and notice have
  the bytes of the native bake's

#### Scenario: Native-only field on

- **WHEN** `building_names = true` is set and the reference baker is run
- **THEN** it exits with code 1 naming `extras.building_names` and the native baker, and
  writes nothing

#### Scenario: Settings shown in the panel

- **WHEN** the reference server describes the bake settings
- **THEN** it lists the nine `[extras]` keys, as the native panel does
