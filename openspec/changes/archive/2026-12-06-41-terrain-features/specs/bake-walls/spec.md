# Spec Delta

## MODIFIED Requirements

### Requirement: Walls kept by class

Infrastructure features of subtype barrier with class wall, retaining_wall or city_wall
SHALL be kept, with kinds 1 wall, 2 retaining wall, 3 city wall, and `land` features of
subtype physical with class cliff SHALL be kept with kind 4 cliff. Other features of these
types SHALL be skipped without counting as drops. A kept wall given as a point SHALL be
dropped and counted; a cliff given as a point is left to the terrain point layer and SHALL
NOT be counted as a drop here.

#### Scenario: Fence skipped

- **WHEN** the raw data holds a fence and a wall
- **THEN** the wall is baked with kind 1 and the fence is neither baked nor counted as
  dropped

#### Scenario: Cliff line

- **WHEN** the raw data holds a cliff of `land` as a line
- **THEN** it is baked into the wall layer with kind 4

### Requirement: Default heights by kind

Any other wall SHALL get its kind's default height, with the source "class default": wall
2.0 m, retaining wall 1.0 m, city wall 6.0 m. A cliff SHALL get height 0 and source
"unknown", whatever its data states, since its height is the terrain's. Where a wall stands
(along water, inside an area of any kind or name) SHALL NOT change its height.

#### Scenario: Retaining wall without a height

- **WHEN** a retaining wall without a height runs along the water's edge of a moat
- **THEN** it is baked with height 10 and the source code for class default, as any
  retaining wall without a height is

#### Scenario: Cliff height

- **WHEN** a cliff is baked
- **THEN** it has height 0 and the source code for unknown
