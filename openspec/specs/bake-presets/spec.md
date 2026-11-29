# bake-presets Specification

## Purpose

Keeps named variants of the settings as changes on top of the shipped settings files, so
that a variant never goes out of date with the file it changes.

## Requirements

### Requirement: A preset is changes on top of the shipped files

A preset SHALL be a TOML file `data/presets/<name>.toml` holding only what differs from
the shipped settings: keys set, under the tables `bake`, `fetch` and `terrain` with the
paths of the description; keys left out, as a list `unset` of such paths; and command
options, under `options.<command>`. A name SHALL be lower-case letters, digits and hyphens,
starting with a letter or digit.

#### Scenario: Grid mode with the road graph

- **WHEN** `data/presets/grid-graph.toml` holds `bake.tiles.mode = "grid"` and
  `bake.segments.graph = true`
- **THEN** a run with that preset bakes with every other key as the shipped `bake.toml`
  holds it

#### Scenario: Every class by leaving the key out

- **WHEN** a preset holds `unset = ["bake.segments.road_classes"]`
- **THEN** the run's `bake.toml` has no `road_classes` key, and its city files' headers say
  `"all"` for the road classes

### Requirement: A preset checked as a whole

A preset SHALL be refused, naming the preset and the path, when it names a path the
description does not know, gives a value of the wrong kind, sets and unsets one path, or
makes settings the libraries' checks refuse.

#### Scenario: Margin below twice the reach

- **WHEN** a preset sets `bake.tiles.margin_m = 2000` with the shipped reach of 1400 m
- **THEN** saving it is refused with the checks' message naming `tiles.margin_m` and
  `heights.reach_m`, and no file is written

### Requirement: How a run's settings are made

The settings of a run SHALL be the shipped files, then the preset's changes, then the run's
own changes, each later one replacing what it names: a value replaces a value or a list
whole, a table is changed key by key, and `unset` removes the key. A key nothing names
SHALL stay as the shipped file has it, given or left out.

#### Scenario: No preset and no change

- **WHEN** a run has no preset and no change
- **THEN** its settings files hold the same keys and values as the shipped files, and its
  city files the same header settings as a bake with the shipped `bake.toml`

#### Scenario: A run changes what its preset set

- **WHEN** a preset sets `bake.tiles.chunk = 12` and the run sets `bake.tiles.chunk = 4`
- **THEN** the run bakes with chunks of 4 tiles

### Requirement: Presets are not committed

Presets SHALL live under `data/`, which git ignores; no preset ships with the repository.

#### Scenario: A preset saved

- **WHEN** a preset is saved
- **THEN** it is written to `data/presets/<name>.toml` and `git status` lists nothing new
