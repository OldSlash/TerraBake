# bake-buildings Specification

## Purpose

Defines how Overture buildings become the building layer of a city file: what is kept,
how heights are found and labelled, and what is carried for drawing.

## Requirements

### Requirement: What is kept

A building SHALL be kept when it is not marked underground, its bounding-box centre lies
inside the map box, and its footprint is at least the minimum area set in `bake.toml`
(starting value 10 m²). Each other building SHALL be dropped and counted by reason.

#### Scenario: Underground building

- **WHEN** a building is marked as underground
- **THEN** it is dropped and counted under "underground"

#### Scenario: Tiny footprint

- **WHEN** a building's projected footprint is 6 m²
- **THEN** it is dropped and counted under "below minimum area"

### Requirement: Small holes closed

A hole smaller than the minimum hole area set in `bake.toml` (starting value 20 m²)
SHALL be removed from its building and counted.

#### Scenario: Light well

- **WHEN** a building has a 9 m² hole
- **THEN** the building is kept without that hole, and the count of removed holes grows

### Requirement: MultiPolygons stay whole

A building given as a MultiPolygon SHALL be one feature with several outer rings.

#### Scenario: Two-part building

- **WHEN** a building has two separate outlines in one MultiPolygon
- **THEN** the layer holds one feature with two outer rings

### Requirement: Height chain with its source

A building's height SHALL be its `height` when present; else its floor count times the
floor height in `bake.toml` (3 m); else the default for its class in `bake.toml`; else
6 m. The source used SHALL be stored with the building.

#### Scenario: Floors only

- **WHEN** a building has no height and 4 floors
- **THEN** its height is 12 m and its source is "floors"

#### Scenario: Nothing known

- **WHEN** a building has no height, no floors and a class without a default
- **THEN** its height is 6 m and its source is "fallback"

### Requirement: Lower height and parts flag

A building's lower height SHALL be stored when it is above zero, and a flag SHALL say
whether separate parts describe the building in 3D. The parent outline SHALL be baked
either way.

#### Scenario: Building on stilts

- **WHEN** a building has a lower height of 4 m
- **THEN** the layer stores 4 m as its lower height

### Requirement: Group code

Each building SHALL carry a group code from the format's table, derived from its class
and subtype; 0 when unknown.

#### Scenario: Unmapped class

- **WHEN** a building's class has no entry in the group table
- **THEN** its group code is 0
