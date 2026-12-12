# Proposal

## Why

The world's land cannot be baked today. An area is one outline narrower than 180° of
longitude, nothing chooses which tiles of the world to bake, nothing runs the bake in
steps or goes on after a failure, and the raw data of the whole release does not fit on a
1 TB disk beside the output. This change prepares the run; it does not do it.

Problems the change solves:

- The ten fetched types of release `2026-11-18.0` are 590 GB in the release (measured from
  the Parquet footers) and about 950 GB as the fetch writes them (estimate). The raw data
  has to be fetched, baked and removed piece by piece.
- Every fetch reads every footer of the release first: 866 MB (measured). Thousands of
  small areas would download terabytes of footers.
- The fetch takes the newest release. A run of days or weeks would meet a new one.
- With 1 km tiles the world's land is about 1.8 to 3 TB; with 4 km tiles about 0.3 to
  0.45 TB (estimates from bakes of four areas at several tile edges).
- There is no way to say "bake these tiles", or "bake these tiles again from a newer
  release", and an area outline cannot describe land with its islands.

## What Changes

- An area file may give `tiles`, a list of grid tiles (strip, i, j). In grid mode the bake
  bakes exactly those tiles.
- New `citybake world plan <name>`: chooses the tiles, groups them into pieces of a bounded
  download, fixes a release, and writes the pieces as area files with a summary into a
  named plan. By default the tiles are those meeting land cells (0.25°) that are not
  excluded. `--box` (repeatable) keeps the land cells in boxes, `--cells <file>` and
  `--tiles <file>` take the cells or tiles listed, `--skip-tiles <file>` removes tiles,
  `--country <code>` keeps the cells with land of a country.
  `--release <id>` names the release; by default it is the newest. The plan downloads
  footers and a land outline, no map data.
- New `citybake world run <name>`: for each piece of the plan fetch the release once, bake
  its tiles in steps of a few chunks, each step placed in the grid when it is done, and
  remove the piece's raw data when all its tiles are done. A tile counts as done when the
  grid holds it from the plan's release, settings and tool version, so a run stopped and
  started again, or run again after a failure, bakes only what is missing, and loses at
  most one step. It stops before a piece when the disk is too full.
- Baking tiles again, from the same or a newer release, is a plan of those tiles; their
  new tiles replace the old (the grid accepts this after `44-no-tile-index`).
- New `world.toml`: tile edge 4,000 m, cell 0.25°, excluded countries (Antarctica, Syria,
  Iraq), download per piece 15 GB, chunks per step, free space kept.

- New tool `tools/check_seams.py`: checks every border between two tiles of a strip, in
  particular that bridges and other lines cut at a border meet and carry the same anchors.
- The change ends with one real run: all of Japan in 4 km tiles, checked tile by tile and at
  every seam, then a few tiles at bridges baked again and checked again.

Out of scope: baking the world or any country but Japan; terrain; joining; a viewer or a
game for the result; baking pieces in parallel; Linux.

## Capabilities

### New Capabilities

- `world-bake`: choosing the tiles of the world and baking them in pieces and steps.

### Modified Capabilities

- `overture-fetch`: an area given as a list of grid tiles.

## Impact

- Code: `citybake_cli` (`areas`, `commands`, a new module for the world plan and run);
  `world.toml`. The city and terrain file formats do not change (0 bytes).
- Documents: `docs/data-layout.md`, `docs/fetch.md`, `docs/bake.md`, a new
  `docs/world.md`, `docs/ARCHITECTURE.md`.
- Network in the tasks: about 0.9 GB of footers and the land outline for a plan, the raw
  data of a few small pieces for the trial, and the raw data of Japan, piece by piece (its
  size comes from the plan's summary before the run; not estimated here). Disk: Japan's
  baked tiles, and one piece's raw data at a time.
- No new dependency. Needs `44-no-tile-index`: without it each step would rewrite the
  index and the notice of every strip it touches, and the grid would refuse a tile of
  another release.
