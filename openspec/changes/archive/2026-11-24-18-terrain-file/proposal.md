# Proposal: 18 terrain file

## Why

The map has no ground relief. Overture holds no elevation model, only an optional
`elevation` on single features (Tokyo: 4 of 8 418 `land` features, Kamikōchi: 22 of 706,
counted in the release `2026-11-18.0` on 2026-11-24), so every area is drawn on a flat
plane. Kamikōchi lies in a valley between mountains, drawn here as a plane. A game has no ground height to place anything
on, and the heights of roads and rail are relative to a flat ground. Every comparable tool
that turns open map data into a 3D scene loads a separate elevation model for this.

The owner decided on 2026-11-24 that terrain becomes a separate, optional file next to the
city file, taken from the Geospatial Information Authority of Japan (GSI) for areas in
Japan and from Mapterhorn for every other area, and that the viewer drapes the map on it
only when asked. This departs from the architecture's earlier boundary, which listed
terrain as outside this phase.

Problems this solves:

- Mountain areas drawn flat.
- No ground height for a game to stand buildings, roads and trees on.
- No way to see whether the map's own heights (decks, trenches) still make sense on real
  ground.

## What Changes

- A new command `citybake fetch-terrain <area>... | --all [--force]`. It picks one
  provider per area from the area's box: GSI's elevation tiles when the box lies in
  Japan, Mapterhorn's elevation tiles otherwise. It fetches the tiles over the box into
  `data/raw/<area>/terrain/<date>/` with a manifest, and for Mapterhorn records which
  elevation sources its coverage index lists over the box.
- A new command `citybake bake-terrain <area>... | --all`. It writes
  `data/baked/<area>.terrain.parquet`, a grid of ground heights on the same local plane
  as the city file, with the source of every grid point, plus `<area>.terrain.NOTICE.txt`
  and `<area>.terrain.report.json`.
- A new file format, the terrain file (`cityterrain`, format version 0), with its spec,
  a writer and reader in `citymap`, a second reader in the viewer, a canonical dump from
  both, golden files and damaged-file tests. `citybake dump`, `citybake stats` and
  `node viewer/tools/dump.mjs` accept terrain files.
- Credits from a table that mirrors each provider's own credit rules, as the city file's
  credits mirror Overture's attribution page; an elevation source missing from the table
  stops the terrain bake.
- Settings in a new file `terrain.toml`: the providers in order with their coverage
  boxes, addresses and zoom levels, and the grid (point spacing 5 m and the height unit
  0.1 m to start with).
- The viewer drapes the map on the terrain only with `?terrain=1` or a switch: a ground
  mesh from the grid, flat layers cut to lie on it, buildings, walls and trees standing on
  it, decks and trenches kept straight between their anchors on the ground. Without it
  nothing changes.
- `node viewer/tools/shoot.mjs --terrain` takes the views with the terrain draped.
- A new runtime dependency, Pillow, to decode the providers' PNG and WebP tiles. Its
  licence, MIT-CMU, is permissive but not in the project's allowed list; adding it needs
  the owner's approval before anything is installed.

The city file, its format and its version stay as they are. The terrain format starts at
version 0 as a format of its own; no existing version is raised.

Out of scope: terrain inside the city file; bake rules that change segment heights for
the terrain (the drape is the viewer's); sea depths; other providers (AWS Terrain Tiles,
Copernicus or USGS files read directly, coastal bare-earth models); filling one
provider's gaps from another; partial loading and levels of detail; a Survey Act
application in Japan (GSI's elevation tiles need none, see design); how a game drapes its
own objects.

## Capabilities

### New Capabilities

- `terrain-fetch`: picking the elevation provider for an area and fetching its tiles with
  a manifest.
- `terrain-file-format`: the terrain file: its header, grid, blocks, heights and sources.
- `bake-terrain`: turning fetched tiles into the terrain file, its credits, notice and
  report.

### Modified Capabilities

- `format-conformance`: the terrain file gets an independent reader, golden files,
  damaged variants and the agreement check.
- `licensing`: terrain credits from a table, an unknown elevation source stops the
  terrain bake, a notice next to each terrain file, and the data licence statement covers
  terrain files.
- `project-checks`: MIT-CMU joins the allowed licences, for Pillow.
- `viewer`: terrain on request, the map draped on it.
- `visual-acceptance`: screenshots with terrain and terrain items per area.

## Impact

- Code: two new subcommands in `citybake_cli` (fetch with an HTTP client from the
  standard library and a small reader of Mapterhorn's coverage index; tile decoding);
  grid building in `citybake`; the terrain format in `citymap`; `viewer/terrain.js` and a
  drape module; the screenshot tool.
- Dependencies: Pillow 13.0.0 (read on PyPI on 2026-11-24: MIT-CMU, wheels for Python
  3.14 on Windows and Linux), with the libraries bundled in its wheels listed in
  `licences.toml` and `THIRD-PARTY-NOTICES.md`.
- Network, computed from the boxes (estimates, not measured): GSI about 1 700 tiles at
  zoom 17 plus about 400 at zooms 15 and 14 per Japanese area; Mapterhorn about 100 to
  200 tiles at zoom 15 per area, plus its 1.6 MB coverage index once per run.
- Size, computed: a 10 × 10 km grid at 5 m holds about 4 million points, 16 MB as 32-bit
  integers before compression; the bake measures the stored size.
- Files: `terrain.toml`, `src/citybake_cli/terrain_sources.toml`,
  `docs/ARCHITECTURE.md`, `DATA-LICENSE.md`, `THIRD-PARTY-NOTICES.md`, `licences.toml`,
  `pyproject.toml`, `requirements-lock.txt`, `AGENTS.md`.
- Independent of the city bake: a city file is baked and read as before whether or not a
  terrain file exists.
