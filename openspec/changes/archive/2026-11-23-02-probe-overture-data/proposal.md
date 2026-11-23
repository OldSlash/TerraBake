# Proposal: 02 probe Overture data

## Why

Everything the bake will do rests on facts about Overture Maps data that so far come from
its documentation and from one file footer, not from fetched files. Several of them
decide code paths: where rail bridges are flagged, how ranges along a segment are
measured, which water features overlap by design, where forest comes from. This change
fetches the real data of the five test areas and measures those facts before any bake
code is written on them.

## What Changes

- Five area files under `areas/`: Bangkok centre, Tokyo around the Imperial Palace,
  Osaka centre, Kamikōchi with the Hotaka range, Boston centre; about 10 × 10 km each,
  every box checked on a map before anything is fetched.
- `citybake fetch`: reads the current Overture release from its catalogue, fetches nine
  types for the chosen areas with DuckDB, keeps every column, adds the geometry as plain
  WKB and a JSON text copy of each nested column the bake reads, and writes the raw
  files with a manifest per area and release.
- `citybake inspect`: runs the inspection queries over the raw files of an area and
  writes the counts to a machine-readable file next to the manifest.
- `docs/reports/M0-data.md`: the data report for all five areas, with every documented
  Overture fact that the work relies on marked confirmed or corrected, and the decisions
  the owner is asked to take.
- The list of Overture facts in `AGENTS.md`, updated with what was confirmed or corrected.

Departure from the plan, found while applying: the remote read is done with pyarrow,
not DuckDB, and DuckDB writes the area files from the fetched rows. DuckDB's remote reads
of the nested segment columns took 413 s for six row groups where pyarrow took 21 s
(design.md, "Remote read with pyarrow").

Out of scope: any bake rule, any decision about the city file format, places as a layer
(they are fetched and counted only), building parts as geometry, terrain.

## Capabilities

### New Capabilities

- `overture-fetch`: fetching raw Overture data for an area: release, types, columns,
  box filter, output files, manifest, and failure behaviour.
- `data-inspection`: measuring the raw data of an area and writing the counts the
  report and later decisions rest on.

### Modified Capabilities

None. (The `citybake-cli` capability from change 01 is not yet archived; the two new
subcommands are specified in their own capabilities.)

## Impact

- New code in `citybake_cli` (fetch and inspect, SQL files inside the package).
- New tracked files: `areas/*.toml`, `docs/reports/M0-data.md`.
- New local data, kept out of git: `data/raw/<area>/<release>/`.
- Network use: anonymous reads from Overture's public S3 bucket; the report records the
  bytes and time it took.
- Problems solved: the bake would otherwise be built on unchecked documentation; the
  choice of forest source and the area boxes need measured facts.
