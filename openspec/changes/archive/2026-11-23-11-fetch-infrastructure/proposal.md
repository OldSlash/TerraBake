# Proposal: 11 fetch infrastructure

## Why

The next changes draw walls (castle walls among them), parking and heights of roads, and
part of what they need is not on this machine. Walls, retaining walls, city walls and
parking polygons exist only in Overture's `infrastructure` type, which the fetch does not
read. The road heights need the connectors of each segment and its one-way restriction,
which the raw files hold only as nested columns without the JSON copies the bake reads.
A new type has to come from the same release as every other type of an area, so all five
areas are fetched again in one run.

Problems this solves:

- No wall of any kind reaches the bake: in Tokyo's box the `infrastructure` type holds
  537 walls (28.1 km), 352 retaining walls (22.3 km) and 15 city walls; the castle walls
  of the palace are mapped mostly as retaining walls. Measured on a read of the type for
  that box with the fetch's own reading code, release `2026-11-18.0`.
- Parking (4 412 polygons in Tokyo, 7 548 in Osaka, same measurement) cannot become land
  use.
- The bake cannot follow a segment to its neighbours through connectors, nor tell a
  one-way carriageway from a two-way road.

## What Changes

- The fetch writes ten types per area: `infrastructure` (theme `base`) joins the nine.
- New JSON text copies: `connectors` and `access_restrictions` for segments, `source_tags`
  for land use (the castle areas of change 14), `sources` for infrastructure.
- All five areas fetched again in one run, from the release current then.
- The inspection counts what the next changes rest on: infrastructure barriers by class
  and geometry type with lengths and heights, walls along moats, parking, bridge outlines
  and supports; one-way roads by class; indoor and covered flags; land use areas tagged
  as castles.
- The data report gets a section with those numbers, and the facts list in `AGENTS.md`
  the facts they confirm.
- Every area is baked again from the new fetch; nothing in the bake changes.

Out of scope: baking any infrastructure feature (walls come in change 14, land use and
parking in change 15); road heights (change 12); fences, hedges, bridge outlines and
platforms, which are fetched with the type but not used by any planned change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `overture-fetch`: ten types instead of nine, and the new JSON copies.
- `data-inspection`: counts of infrastructure features, one-way roads, indoor and covered
  flags, and castle areas.

## Impact

- Code: the type table and a new SQL file of the fetch; the segment SQL; the inspection
  queries; the synthetic release of the tests.
- Data: about 7 to 8 MB more raw data per dense city (Tokyo 7.8 MB, Osaka 6.7 MB for the
  type, same measurement); about 8 to 10 s more per city for the remote read.
- If a release newer than `2026-11-18.0` is current when this runs, every layer of every
  area moves to it, and the accepted screenshots are taken again in this change.
- Documents: `docs/reports/M0-data.md`, `docs/ARCHITECTURE.md` (the fetch), `AGENTS.md`.
