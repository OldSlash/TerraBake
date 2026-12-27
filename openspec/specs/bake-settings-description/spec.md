# bake-settings-description Specification

## Purpose

Describes every setting of the bake, the fetch and the terrain, and every option of the
five commands, so that a program can show, change and check them without knowing the code.

## Requirements

### Requirement: Every setting described

There SHALL be a description of every key of `bake.toml`, `fetch.toml` and `terrain.toml`:
its path (`bake.tiles.margin_m`), kind (number, whole number, true or false, one of a list,
a list of a list's names, a table of numbers by name, text, a list of numbers, or the
providers as a whole), unit, bounds, choices, value when left out, whether it goes into a
city or terrain file's header, and one line of help.

#### Scenario: A number with a bound

- **WHEN** the description of `bake.tiles.margin_m` is read
- **THEN** it says a number in metres, 0 or more, 3000 when left out, not in a file's
  header, with a line of help

#### Scenario: Every key accepted by the checks is described

- **WHEN** the tests list every key the checks of the three files accept
- **THEN** each has a description, and no description names a key the checks do not
  accept

### Requirement: Bounds agree with the checks

The bounds and choices of the description SHALL be the ones the libraries' checks apply:
for every number with a bound, a value on the bound is accepted or refused as the
description says and a value past it is refused; every choice is accepted and a name
outside the choices is refused.

#### Scenario: Grade above 0

- **WHEN** `bake.heights.grade_rail` is set to 0 and to the smallest number above 0 the
  description allows
- **THEN** the checks refuse the first and accept the second, as the description says

### Requirement: Rules between settings named

The description SHALL name every rule that ties settings together, in words and with the
paths it ties, so that a refusal can be shown on every field it concerns.

#### Scenario: Margin and reach

- **WHEN** the rules of the description are read
- **THEN** one says that `bake.tiles.margin_m` must be at least twice
  `bake.heights.reach_m`, naming both paths

### Requirement: Command options described

There SHALL be a description of every option of `fetch`, `fetch-terrain`, `bake`,
`bake-terrain` and `join` that a run can set: its name, kind, choices, default and one line
of help. The defaults SHALL be the commands' own.

#### Scenario: Layers and workers of the bake

- **WHEN** the options of `bake` are read
- **THEN** `layers` lists the nine layers and is every layer by default, and `workers` is a
  whole number of 1 or more or none, none by default, and its help says that none means
  `bake.run.workers`

#### Scenario: Workers among the settings

- **WHEN** the description of `bake.toml` is read
- **THEN** `bake.run.workers` is a whole number of 1 to 64 that may be left out, is 8 when left
  out, is described as the threads inside a chunk, and is marked as not written into a city
  file's header

### Requirement: Values given with the description

With the description SHALL come, for each key, the value the shipped settings file holds,
whether the file gives the key or leaves it out, and for a key left out the value the
checks then use.

#### Scenario: Classes given in the file

- **WHEN** the values are read with the shipped `bake.toml`
- **THEN** `bake.segments.road_classes` holds the 17 names the file lists and is marked as
  given, and `bake.segments.graph` is marked as left out with the value false

### Requirement: Unknown paths refused

A change to the settings that names a path the description does not know SHALL be refused,
naming the path, before any file is written, including in the tables whose checks pass over
keys they do not read.

#### Scenario: Misspelt key in the format table

- **WHEN** a run asks for `bake.format.zstd_levle = 9`
- **THEN** the run is refused with a message naming `bake.format.zstd_levle`, and nothing
  is written
