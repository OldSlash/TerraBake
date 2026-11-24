## MODIFIED Requirements

### Requirement: Flags by subtype

Bridge, tunnel, indoor and covered flags of a road SHALL be read from `road_flags`, and
those of rail from `rail_flags`.

#### Scenario: Rail bridge

- **WHEN** a rail segment has `is_bridge` in `rail_flags` over part of its length
- **THEN** the baked segment has a bridge span over that part

#### Scenario: Indoor footway

- **WHEN** a footway has `is_indoor` in `road_flags` over its whole length
- **THEN** the baked segment has one indoor span over all its vertices

### Requirement: Rules become spans

Each flag, level and width rule SHALL become a span with a kind (bridge, tunnel, order,
width, indoor, covered), a value where the kind has one, and the first and last vertex of
the stretch it covers. A rule without a range SHALL cover the whole segment. Spans MAY
overlap. A missing level SHALL mean order 0 and add no span.

#### Scenario: Overlapping rules

- **WHEN** a segment has a bridge flag over 0.2–0.6 and level 1 over 0.4–0.9
- **THEN** it has a bridge span and an order span with value 1, each bounded by marked
  vertices at those positions

#### Scenario: Covered rail

- **WHEN** a rail segment has `is_covered` in `rail_flags` over 0.1–0.3
- **THEN** it has a covered span bounded by marked vertices at those positions

## ADDED Requirements

### Requirement: One-way from access restrictions

A road segment SHALL be marked one-way when one of its access restrictions denies access
when travelling against the line's direction (heading backward) with no condition of mode,
vehicle, time, use, recognition or range. Every other road and every rail segment SHALL be
marked not one-way.

#### Scenario: Motorway carriageway

- **WHEN** a motorway segment denies access heading backward without any condition
- **THEN** its one-way flag is true

#### Scenario: Bicycles only

- **WHEN** a road denies access heading backward only for bicycles
- **THEN** its one-way flag is false
