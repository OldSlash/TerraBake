# Proposal

## Why

Every tile set and grid strip keeps an `index.json` that lists each of its tiles, and the
code reads it whole and writes it whole. In a grid strip every bake also rebuilds the
strip's notice from the side files of every tile the strip holds. Neither is needed to join
neighbouring tiles: the bake already finds a neighbour by its file name. Both grow with the
map and make each further bake into a strip slower than the one before.

Problems the change solves:

- A list of every tile is held in memory and rewritten on each bake. At about 0.9 KB per
  tile (measured: 8.26 MB for 9,216 tiles of Bangkok, 1 km tiles, release `2026-11-18.0`)
  it is about 7.5 GB for the world's land in 4 km tiles (estimate).
- A grid bake reads the side file of every tile of each strip it touches, only to count
  features per source in the notice.
- A strip holds its own notice, although one credit and licence text serves the whole grid.

## What Changes

- **BREAKING** `index.json` is no longer written or read, in point sets and in grid mode,
  for city and for terrain tiles. The tiles of a set are the files in its folder; a tile's
  place is its file name.
- A set holds `set.json`, whose size does not grow with its tiles: mode, system, tile edge
  and unit; for a point set also the release, settings, layers, tool and datasets credited;
  for the grid the releases and datasets of its tiles; and the same for the terrain. A
  point set has one in its folder; the grid has one for all strips, in `data/baked/grid/`.
- **BREAKING** The grid has one `NOTICE.txt` and one `terrain.NOTICE.txt` for all strips,
  in `data/baked/grid/`, with no feature counts, no list of areas and no tile count. It is
  written from `set.json`, never from the tiles.
- **BREAKING** Tiles of the grid may come from different releases, settings or tool
  versions, each tile's header saying which. A tile baked again replaces the old one. A
  bake is refused only for another tile edge or unit than the grid's, and a tile baked
  from the same inputs as the one it meets must still have the same bytes.
- The join takes a point set's tiles from its folder and a grid area's tiles from the
  area's outline. It no longer compares each tile with a stored SHA-256.
- The viewer opens a set by its `set.json` (a strip with `&strip=<k>`), takes the tile
  list from the server's folder listing and checks each tile by its header.
- A tile, side file, terrain tile and joined file keep their bytes.

Out of scope: any change to the city or terrain file format; the side files of sources;
the notice of a point set and of a joined file (they keep their counts); the tile edge;
cutting the world into pieces and running them (the change `45-world-bake-prep`).

## Cost

City and terrain files do not change: 0 bytes. Per set folder, measured on the five test
areas' sets with terrain, release `2026-11-18.0`, on this machine:

| Area | Set folder, bytes | `index.json`, bytes | Share of the folder |
|---|---:|---:|---:|
| Bangkok | 23,892,732 | 147,871 | 0.62 % |
| Tokyo | 30,292,227 | 167,171 | 0.55 % |
| Osaka | 32,297,869 | 164,202 | 0.51 % |
| Kamikōchi | 6,397,334 | 132,155 | 2.07 % |
| Boston | 18,075,778 | 161,289 | 0.89 % |

`set.json` adds at most about 6.4 KB per set (estimate: the size of those indexes with
their tile lists left out).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tile-bake`: sets and strips without an index; `set.json`; the grid's one notice.
- `bake-terrain`: the terrain's facts in `set.json`; no terrain part of an index.
- `tile-join`: tiles found without an index; the report without the index's SHA-256.
- `licensing`: the grid's notices; a set is handed on with its notice and `set.json`.
- `viewer`: sets opened by `set.json`; tiles from the folder listing.
- `visual-acceptance`: what `shots.json` records for a set.
- `bake-pipeline`, `bake-report`, `bake-runs`, `bake-panel`: references to the index.

## Impact

- Code: `citybake_cli` (`tile_set`, `tile_bake`, `terrain_bake`, `join`, `terrain_join`,
  `runs`), `viewer/` (`tiles.js`, `main.js`, `folders.js`, `params.js`, `tools/dump.mjs`,
  `tools/shoot.mjs`, `views.json`), `tools/find_views.py`, the tests that read an index.
- Documents: the topic documents under `docs/` that describe the index, and
  `DATA-LICENSE.md`.
- Baked data: sets and strips baked before the change cannot be joined or opened until
  baked again. No dependency changes.
