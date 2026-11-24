# bake-road-points Specification

## Purpose

Turns Overture's crossing, stop and give-way points into the road point layer, with the
kind of crossing marking read from the data, so that readers can draw markings and a game
can find crossings and stops.

## Requirements

### Requirement: Road points from infrastructure

The road point layer SHALL read `infrastructure` rows of subtype `transportation` and
class `crossing`, `stop` or `give_way`, keep those that are points inside the map box, and
give them kind 1 crossing, 2 stop or 3 give way. Other rows of `infrastructure` SHALL be
skipped and not counted.

#### Scenario: Stop point kept

- **WHEN** a stop point lies inside the box
- **THEN** it is written with kind 2 and one vertex at its position

#### Scenario: Point outside the box

- **WHEN** a crossing point lies outside the box
- **THEN** it is dropped and counted under "outside the map box"

#### Scenario: Not a point

- **WHEN** a row of class crossing is a line
- **THEN** it is dropped and counted under "not a point"

### Requirement: Marking kind from the tags

A crossing's marking SHALL be taken from `source_tags`, first `crossing:markings`, then
`crossing`, then `crossing_ref`, by the table of the module, using the first part of a
value with several parts separated by `;`. Stop and give-way points SHALL have marking 0.

#### Scenario: Zebra from crossing markings

- **WHEN** a crossing has `crossing:markings=zebra` and `crossing=uncontrolled`
- **THEN** its marking is 3 (zebra)

#### Scenario: Unmarked crossing

- **WHEN** a crossing has only `crossing=unmarked`
- **THEN** its marking is 1 (none)

#### Scenario: Value with two parts

- **WHEN** a crossing has only `crossing=marked;uncontrolled`
- **THEN** its marking is 2 (marked, kind not stated)

#### Scenario: Nothing said

- **WHEN** a crossing has none of the three tags
- **THEN** its marking is 0 (unknown)

### Requirement: Marking table

The table SHALL map `crossing:markings` values `yes` to 2, `no` to 1, `zebra` and values
starting `zebra:` to 3, `ladder` and `ladder:*` to 4, `lines` and `lines:*` to 5,
`dashes` to 6, `dots` to 7, `surface` to 8, other values to 9; `crossing` values
`unmarked` and `no` to 1, `zebra` to 3, `marked`, `uncontrolled` and `traffic_signals` to
2, others to 0; `crossing_ref` value `zebra` to 3, others to 0.

#### Scenario: Ladder variant

- **WHEN** a crossing has `crossing:markings=ladder:skewed`
- **THEN** its marking is 4 (ladder)
