# bake-terrain-points Specification

## Purpose

Defines how the summits, passes and other named points of Overture's `land` type become the
terrain point layer of a city file, with the elevation the data states, so that a reader
knows where the landmarks of a mountain area are.

## Requirements

### Requirement: Terrain points kept by class

The bake SHALL keep the point features of `land` with subtype physical or rock that lie in
the area's extent, with kinds: peak → 1 peak, saddle → 2 saddle, volcano → 3 volcano,
hill → 4 hill, cliff → 5 cliff, cave_entrance → 6 cave entrance, and every point of
subtype rock → 7 rock. Any other class of subtype physical SHALL get kind 0 and be counted
by class in the report.

#### Scenario: Peak and saddle

- **WHEN** the raw data holds a peak and a saddle inside the area
- **THEN** both are baked into `terrain_points`, with kinds 1 and 2

#### Scenario: Unknown class

- **WHEN** a point of subtype physical has a class the table does not name
- **THEN** it is baked with kind 0 and the report lists its class

### Requirement: Lines and polygons left to other layers

Features of `land` subtypes physical and rock given as lines or polygons SHALL NOT be baked
into `terrain_points` and SHALL NOT be counted as drops there.

#### Scenario: Valley line

- **WHEN** the raw data holds a valley of subtype physical as a line
- **THEN** it is not in `terrain_points` and is not counted as dropped there

### Requirement: Stated elevation kept

A terrain point whose data states an `elevation` SHALL keep it in decimetres above sea
level, rounded half away from zero, as the single value of its `zs` list; a point without
one SHALL have an empty `zs`. The elevation SHALL NOT be taken from the terrain file.

#### Scenario: Summit with an elevation

- **WHEN** a peak states the elevation 3 190 m
- **THEN** its `zs` holds the one value 31900

#### Scenario: Summit without an elevation

- **WHEN** a peak states no elevation
- **THEN** its `zs` is empty

### Requirement: Terrain point figures

The bake report SHALL count the terrain points per kind, those with an elevation, and the
classes given kind 0.

#### Scenario: Report of a mountain area

- **WHEN** Kamikōchi is baked
- **THEN** its report gives the number of peaks and how many of them carry an elevation
