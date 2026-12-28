# Spec Delta

## ADDED Requirements

### Requirement: Decks of one level kept apart

Two lines that cross without a shared connector SHALL be kept apart by the clearance of the lower one, also where both are bridges of one level, as far as the ways on both sides give room for the climb. The bake SHALL decide which is above from the levels, from which of the two is a bridge at the crossing and from where their spans end; two railways and two walks of one level SHALL stay as they are. The report SHALL count the decks of one level it parted and the crossings that miss their clearance.

#### Scenario: Overpass beside a stream

- **WHEN** a motorway with a short bridge over a stream passes beneath an overpass of the same level near by
- **THEN** the overpass stands above the motorway with full clearance and the motorway runs on beneath it

#### Scenario: Ramp beneath a bridge

- **WHEN** a line passes beneath one bridge on its way up to another
- **THEN** its ramp begins behind the first and does not climb into its deck

### Requirement: Short bridges over water lie low

A bridge of at most 60 m that crosses no road, railway or walk SHALL lie about as high as its road on either side, as a deck from bank to bank. So SHALL one between two junctions that is too short to climb to its height.

#### Scenario: Road over a brook

- **WHEN** a level road has a bridge of 20 m over a brook
- **THEN** the road stays level and has no hump at the bridge

#### Scenario: Railway on a bank

- **WHEN** the railway on either side of such a bridge is held up by its level
- **THEN** the bridge stands as high as the bank

### Requirement: A junction on a deck is one platform

Bridge pieces of one level that meet through connectors SHALL share one even surface. A walk, cycleway or track of that level that crosses them SHALL lie in it. No road or railway SHALL rise faster than its grade allows where its line gives room for the climb.

#### Scenario: Crossing above a motorway

- **WHEN** two avenues cross on a deck that is mapped as many short bridge pieces with walks around it
- **THEN** all of them lie on one surface and no walk rises above the road it crosses

### Requirement: Bridges without a level

A bridge whose level the data do not state SHALL stand one level up between two places near one another at which it crosses a road or a railway or joins a higher deck, and SHALL keep the height of a low bridge elsewhere and beneath a deck that has a level.

#### Scenario: Viaduct over a row of streets

- **WHEN** a railway bridge without a level crosses several streets
- **THEN** it stays at one height from the first to the last of them

### Requirement: Railways on a bridge do not lift the streets beneath

Where a connector joins a railway that runs through on a bridge with streets that all lie on the ground there, the bake SHALL leave the streets on the ground. Trams and light railways, which run in streets, SHALL stay joined with them.

#### Scenario: Junction beneath a railway viaduct

- **WHEN** four streets meet on the ground and share a connector with a railway on its viaduct above them
- **THEN** the junction lies on the ground and the railway keeps its height
