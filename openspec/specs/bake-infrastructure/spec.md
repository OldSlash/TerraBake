# bake-infrastructure Specification

## Purpose

Defines how the features of Overture's `infrastructure` type that no other layer takes become
the infrastructure layer of a city file, chosen per bake by type, so that a map holds only
the kinds of structures its user asked for.

## Requirements

### Requirement: Types chosen by a setting

The bake SHALL take infrastructure features only of the types listed in `[infrastructure]
types` of `bake.toml`. The names SHALL be aerialway, airport, barrier, bridge,
communication, emergency, manhole, pedestrian, pier, power, quay, recreation, tower,
transit, transportation, utility, waste_management and water, each Overture's subtype of
that name; a name outside them SHALL be refused, naming it.

#### Scenario: Two types

- **WHEN** `types = ["pier", "power"]`
- **THEN** the file's infrastructure layer holds piers and power features and nothing of
  any other type

#### Scenario: Unknown type refused

- **WHEN** `types = ["bridges"]`
- **THEN** the bake stops before reading any data, naming `bridges` and the setting

### Requirement: Off by default

With `types` left out or empty, the bake SHALL write no infrastructure layer, every file of
the bake SHALL have the same bytes as a bake without the setting, and the header's settings
SHALL not name it. With types chosen, the header's settings SHALL hold the list in the
order of the names above.

#### Scenario: Off

- **WHEN** an area is baked with a `bake.toml` without `[infrastructure]`
- **THEN** every tile, side file and index equals, byte for byte, a bake of the same fetch
  and settings before the setting existed

### Requirement: Nothing taken twice

The bake SHALL NOT take into the infrastructure layer the barriers of class wall,
retaining_wall and city_wall, the transportation features of class crossing, stop and
give_way, the transit areas of class parking, or the bridge features given as lines other
than class bridge_support; none of these SHALL be counted as drops of the layer.

#### Scenario: Bridge chosen

- **WHEN** `types = ["bridge"]` and the data holds a bridge outline, a bridge support and a
  road on a bridge given as a bridge line
- **THEN** the outline and the support are baked and the bridge line is not

### Requirement: Kind from the class table

A taken feature SHALL get the code of its class in the format's infrastructure class table,
or its type's "other" code when the table does not list its class; the report SHALL count
the classes given an "other" code.

#### Scenario: Class not in the table

- **WHEN** a power feature has a class the table does not list
- **THEN** it is baked with the code of power's "other" and the report names the class

### Requirement: Geometry kept as given

A point SHALL be stored as one part of one vertex of role point, a line as line parts, an
area as rings with roles; a multi-geometry SHALL be one feature with several parts. Lines and
areas SHALL be simplified with `[infrastructure] tolerance_m` (0.5 m when left out), rounded,
cleaned and validated as other lines and polygons are. The tolerance SHALL go into the
header only with the types, so that it changes no file baked without them.

#### Scenario: Pier as a line and as an area

- **WHEN** one pier is given as a line and another as a polygon
- **THEN** the first is one feature of line parts and the second one feature of rings

### Requirement: Height where stated

A feature whose data states a height above 0 SHALL keep it in decimetres in `height_dm`; any
other SHALL have 0.

#### Scenario: Street lamp with a height

- **WHEN** a street lamp states a height of 6 m
- **THEN** its `height_dm` is 60

### Requirement: Infrastructure figures

The bake report SHALL count the infrastructure features per type and geometry, those left to
other layers per rule, those dropped with their reasons, and the classes given an "other"
code.

#### Scenario: Report with bridges

- **WHEN** Tokyo is baked with `types = ["bridge"]`
- **THEN** its report gives the bridge areas and supports baked and the bridge lines left to
  the segments

### Requirement: Setting described for the panel

The settings description SHALL describe `infrastructure.types` as a list of names with the
choices above and the value "none" when left out, so that the bake panel shows it as boxes
to tick.

#### Scenario: Panel

- **WHEN** the bake panel shows the settings of a run
- **THEN** it shows the eighteen types as boxes, none ticked by default
