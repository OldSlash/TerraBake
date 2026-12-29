# Spec Delta

## ADDED Requirements

### Requirement: Continuous pavement edges

At bends, forks and changes of width the drawn edges SHALL follow the connected route without spikes, folded corners or exposed wedges of ground. A correction SHALL preserve the mapped connections, islands and separate paths.

#### Scenario: Narrow branch on a bend

- **WHEN** a narrow street leaves the outside of a bend
- **THEN** the street opens into the bend and the walk follows the corner without a tip projecting into the street

#### Scenario: Tight return

- **WHEN** two arms of a hairpin run close together
- **THEN** their ends stay connected around the turn and the space between the arms stays open

### Requirement: Paint follows the visible roadway

Every source of drawn road paint SHALL respect the same paved edges and openings at its own level. A line interrupted by a crossing SHALL leave no detached stub in the opening. Valid through lines at shallow forks SHALL continue.

#### Scenario: Road over a crossing

- **WHEN** a bridge passes over a street junction
- **THEN** paint stops at the street openings below and the through lines on the bridge remain intact
