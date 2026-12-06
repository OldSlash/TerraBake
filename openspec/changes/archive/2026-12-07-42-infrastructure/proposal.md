# Proposal: 42 infrastructure

## Why

Overture's `infrastructure` type holds far more than the walls and the crossings, stops and
give-ways the bake takes from it: bridge outlines, piers, power lines and towers, platforms
and stops, aerialways, street furniture and more. A game built on the file may want some of
them and not others, and most maps want none, so they must be chosen per bake, by type, and
cost nothing when not chosen.

Problems it solves:

1. **Infrastructure beyond walls is dropped.** In the fetches of the five test areas
   (release 2026-11-18.0) there are, per area, 2 923 to 10 742 bridge features, 166 to 932
   piers, 120 to 4 613 power features, 112 to 36 355 transit features, and in Kamikōchi 38
   aerialway features; none reaches the file.
2. **No way to choose what to bake by kind of thing.** `--layers` chooses whole layers; the
   segment classes are the only finer choice today.

## What Changes

1. **A setting `[infrastructure] types`** in `bake.toml`: a list of the infrastructure types
   to bake, by the names of Overture's subtypes (aerialway, airport, barrier, bridge,
   communication, emergency, manhole, pedestrian, pier, power, quay, recreation, tower,
   transit, transportation, utility, waste_management, water). Left out or empty, nothing is
   baked and every file has the same bytes as before the setting existed. A name outside
   the list is refused. The bake panel shows the list as boxes to tick.
2. **One new layer `infrastructure`** (code 11) holding every chosen feature, points, lines
   and areas together; each row says its geometry through the roles of its parts (two new
   roles: 2 line, 3 point). Its kind is a class code from one table in which every code
   belongs to one type, with an "other" code per type. Its height, where the data states
   one, is in the existing column `height_dm`.
3. **Nothing twice**: walls stay in the wall layer, crossings, stops and give-ways in the
   road point layer, parking areas in the land use layer, and bridge lines (copies of the
   roads and rail on decks) are not taken; bridge outlines and supports are.
4. **Whole features**: an infrastructure feature is stored whole, in the tile and block that
   own the centre of its box, as buildings are; the join copies it.
5. The format's spec, both readers, the dump and the golden files are updated.
6. **The viewer reads the layer and draws its large structures**: areas of bridge, pier and
   quay types and of the class platform; lines of power and aerialway types; towers and
   pylons as columns. Small things (street furniture, signs, manholes, barriers and the
   like) are read and counted, not drawn. The viewer is an example of use, not the product:
   if drawing needs more than a small module and a few lines in the scene builder, it stops
   at reading, and the file's data is checked by the dump and the tests instead.

Out of scope:

- Drawing small infrastructure and every class beyond the list above.
- Names, operators, voltages and other tags; only geometry, class and height.
- Choosing single classes inside a type.
- Types Overture adds after this release: they are not offered until the table lists them.
- Walls and the road points, which keep their layers and rules.

This change builds on 41-terrain-features, which takes layer code 10.

## Capabilities

### New Capabilities

- `bake-infrastructure`: the setting, which features of which type are taken, their kinds
  and heights, the report's figures.

### Modified Capabilities

- `city-file-format`: the layer code 11, the infrastructure layer and its class table, the
  roles 2 line and 3 point.
- `tile-grid`: infrastructure features whole by the centre of their box.
- `tile-join`: infrastructure features copied.
- `format-conformance`: a golden file with the layer.
- `viewer`: the layer read, its large structures drawn, its small ones not.

## Impact

- Code: `src/citymap/` (tables, roles, reader checks, dump), `src/citybake/layers/` (a new
  `infrastructure`), `src/citybake/settings.py` and the settings description, the tile rules
  and the join, `viewer/reader.js`, `viewer/tools/dump.mjs`, a new `viewer/infrastructure.js`
  with its test, the scene builder in `viewer/main.js`, `viewer/views.json`, `testdata/`,
  `bake.toml`.
- Docs: `docs/ARCHITECTURE.md` (including the viewer's section).
- Data: with the shipped settings nothing changes; the cost of each type is measured on the
  five test areas by the tasks before any area is baked with types on.
