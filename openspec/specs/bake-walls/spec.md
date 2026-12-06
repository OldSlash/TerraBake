# bake-walls Specification

## Purpose

Defines how Overture's walls, retaining walls and city walls become the wall layer of a
city file, and how each wall gets its height from the data and its kind alone, so that the
walls the data holds show on the map in any city.

## Requirements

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

### Requirement: Walls as lines

A wall given as a line SHALL stay a line; a wall given as a polygon SHALL become its
rings' outlines, each ring one part of the feature. Lines SHALL be cut at the box,
simplified with the wall tolerance (0.5 m), rounded and cleaned like other lines.

#### Scenario: Walled enclosure as a polygon

- **WHEN** a wall is mapped as a polygon with one ring
- **THEN** it is one feature with one closed line part along that ring

### Requirement: Height from the data first

A wall whose data gives a height above 0 SHALL keep that height in decimetres, with the
height source "measured".

#### Scenario: Garden wall with a height

- **WHEN** a wall has a height of 1.8 m
- **THEN** it is baked with height 18 and the source code for measured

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

### Requirement: Wall settings

The wall tolerance and the default heights SHALL be read from `bake.toml`, checked by the
library, and written into the file's header with the other settings.

#### Scenario: Retaining wall height changed

- **WHEN** `bake.toml` sets the retaining wall height to 1.5 m
- **THEN** retaining walls without a height get height 15 and the header records 1.5
