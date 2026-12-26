# Spec Delta

## MODIFIED Requirements

### Requirement: Width in decimetres

A width rule SHALL become a width span with the edge-to-edge width in decimetres, except where "Width of a bridge road from its
lanes" gives another.

#### Scenario: Width rule

- **WHEN** a segment has a width of 7.5 m over its whole length and lies on the ground
- **THEN** it has one width span with value 75 over all its vertices

## ADDED Requirements

### Requirement: Width of a bridge road from its lanes

Where the fetched data gives the number of lanes of a stretch of road on a bridge, the stretch SHALL have a width span with the
lanes times the lane width of the settings plus a shoulder on either side. The lanes SHALL be taken for the stretch of the segment
that names the same source record, and SHALL NOT be guessed for any other. The width SHALL go on for 30 m on the ground beyond
the bridge, so that the deck does not end in a step.

#### Scenario: Five lanes one way

- **WHEN** a one-way primary road crosses a bridge, its record gives five lanes and the settings 3.25 m a lane and 0.5 m a shoulder
- **THEN** its stretch on the bridge has a width span with value 173, 17.25 m rounded half away from zero

#### Scenario: Ramp of one lane

- **WHEN** a motorway ramp on a bridge has one lane
- **THEN** it is 4.3 m wide in the file and not as wide as a carriageway of its class

#### Scenario: No lanes known

- **WHEN** a bridge road has no number of lanes in the data
- **THEN** its width is what it was before this rule

#### Scenario: End of the bridge

- **WHEN** a bridge of five lanes goes on as a street of the same segment
- **THEN** the width span of the bridge ends 30 m beyond it

### Requirement: Stated width of a whole street

On a stretch of bridge road whose lanes are known, a width the data states SHALL be kept only where it is no more than the settings
allow for each lane, since it is often that of the whole street; else the width from the lanes SHALL take its place.

#### Scenario: Width of the whole street

- **WHEN** a bridge road of two lanes states a width of 30.5 m
- **THEN** the stated width is replaced by that of its lanes

#### Scenario: Stated width that fits

- **WHEN** a bridge road of two lanes states a width of 8 m
- **THEN** it keeps the 8 m

### Requirement: Bridge widths in the report

The report SHALL give the metres of bridge road with a width from lanes, with a stated width that was kept or replaced, and with
unknown lanes, and the number of rows whose lanes are not a whole number above 0, which SHALL be left out.

#### Scenario: Lanes that are no number

- **WHEN** a bridge row gives its lanes as "2;3"
- **THEN** no width comes from it, and the report counts it
