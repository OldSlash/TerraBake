# Spec Delta

## Purpose

Map consumers need separate control of building labels, road restrictions and place status without increasing a base bake.

## ADDED Requirements

### Requirement: Optional city observations

The baker SHALL let operators independently select building names, speed limits, prohibited transitions and operating status. Missing observations SHALL remain distinguishable from disabled fields. Readers SHALL verify selected groups and preserve ordering, nested rule conditions and attribution.

#### Scenario: Default bake
- **WHEN** none of the new options is enabled
- **THEN** the existing base and companion rows are unchanged

#### Scenario: Road conditions
- **WHEN** a clipped source segment has conditional restrictions
- **THEN** each corresponding row retains source identity and the original rule conditions

#### Scenario: Status without points
- **WHEN** only operating status is enabled
- **THEN** status can be read by place ID with its source credits without a Places payload

#### Scenario: Missing value
- **WHEN** a source observation is absent
- **THEN** the corresponding value is null and coverage reflects the omission
