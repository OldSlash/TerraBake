# Proposal: 28 terrain tiles

## Why

After changes 24 to 27 the city is baked in tiles of n × n metres in one transverse
Mercator system, as a set beside an `index.json` or as one joined file, and the viewer
draws a set by placing its tiles. Terrain is still one file per area over the area's
extent (change 24). A game that reads the map tile by tile has no ground for a tile, a
set in grid mode has no terrain at all, and the terrain bake holds a whole level of
elevation tiles in memory at once, so its memory grows with the area (an estimate for
GSI's DEM1A at zoom 17 over 100 × 100 km at Kamikōchi's latitude: about 165 000 tiles of
256 × 256 heights in 32 bits, about 43 GB; Kamikōchi's 10 km box holds 1 455 of them,
counted in change 18's fetch). The owner decided on 2026-11-25 that terrain is baked in the
same tiles and the same system as the city: per tile a grid of (n / cell + 1)² points at a
5 m cell, 201 × 201 for 1 km, the edge rows shared with the neighbour and bit-identical,
heights from GSI and Mapterhorn as today, sampled through the project's own inverse
projection, and a joined terrain file that is one grid.

Read in the code (`viewer/drape.js` at `935f1da`): the viewer's ground knows one grid
only. `Ground.square` clamps a point to the mesh and `heightAt` extends the edge planes
outward; `shadeAt` takes the slope over one mesh step to each side; `segmentBases` anchors
a part's first and last vertex to the ground unless they lie in a tunnel; `levelLine`
takes a line's neighbouring sections for its pulls. Drawn per tile, a tile edge would show
the shade of an extended plane on one side and the neighbour's slope on the other, a deck
cut at a tile edge would be pulled down to the ground there, and a building reaching past
its tile would stand on its own tile's ground only.

Measured on 2026-11-25 on the owner's machine (Windows 11, Python 3.14.4, at `935f1da`):
the terrain files baked on 2026-11-24 for Tokyo, Osaka, Kamikōchi, Boston, Bangkok and
Kobe (a local area), read with `citymap.read_terrain`, cut on their own 5 m grid into
squares of (n / 5 m + 1)² points with the edge rows repeated, each written with
`citymap.terrain_bytes` at zstd 19 as one block holding only the sources its points use
(an emulation: the grids lie on the old plane from the box's corner); bytes per point
covered against the one file's:

| Tile edge | Tiles against one file | Median tile | Writing the tiles (one file: 3.2 to 5.1 s) |
|---|---|---|---|
| 500 m | 1.38× (Kamikōchi) to 2.01× (Osaka) | 6.1 to 13.5 KB | 3.7 to 7.2 s |
| 1 km | 1.12× (Kamikōchi) to 1.27× (Osaka); Tokyo 1.25× | 15.5 to 43.8 KB | 3.6 to 7.1 s |
| 2 km | 1.02× (Boston) to 1.09× (Tokyo) | 50.8 to 162.7 KB | 2.5 to 5.4 s |

The smallest tiles were 2.2 KB (Tokyo and Kobe, whose boxes reach the sea), about what the
header with its credits and the footer cost. The repeated edge rows add 1.0 % of the
points at 1 km (201² against 200², computed).

Problems this solves:

- No ground for a tile, and none in grid mode.
- A terrain bake whose memory grows with the area.
- A terrain fetch over the area's box, where the bake needs whole tiles.
- No way for a reader to tell which terrain tile lies under which city tile.
- Ground, shade, level roads, deck bases and building bases that would break at every
  tile edge in the viewer.

## What Changes

- **Terrain tiles** (`citybake bake-terrain`): the tiles of the area as the city set has
  them (the tile rules of change 25, the `[tiles]` settings of change 26), each a grid of
  the tile's closed square, (n / cell + 1)² points; the cell must divide the tile edge. A
  point's position comes from its whole index from the system's origin, so a point on a
  shared edge is the same point in both tiles and gets the same height and source. The
  bake works in chunks of tiles and loads, level by level, only the elevation tiles a
  chunk needs.
- Output beside the city tiles: `data/baked/<area>/tiles/<i>_<j>.terrain.parquet`, in grid
  mode `data/baked/grid/<strip>/<i>_<j>.terrain.parquet`; a `terrain` part in the set's
  `index.json`; `terrain.NOTICE.txt` and `terrain.report.json` for the set. With
  `[output] join = true` and with `citybake join`, one joined terrain grid
  `data/baked/<area>.terrain.parquet` with its notice and report.
- **BREAKING (terrain format):** terrain tile files: a `tile` object in the header, one
  block per file, nothing that depends on the area; credits per tile. `format_version`
  stays 0 (`AGENTS.md`); the spec, the golden files and both readers change, and the
  terrain is baked again.
- **Fetch** (`citybake fetch-terrain`): over the area's tiles plus the sampling margin;
  the manifest names the tiles it covers.
- **Viewer:** a tile set drawn on its terrain tiles: one ground mesh per tile whose edge
  points are the neighbour's, heights, shade and the file's surface looked up across the
  set, cut lines handled as one line for bases and level roads, buildings past their tile
  on the neighbour's ground, shared edge rows checked on load, a terrain link for sets in
  the folder list.
- **Checks:** shared edge rows identical, the joined grid equal to the tiles, a grid tile
  the same from two areas, all in `pytest` on synthetic tiles and on every baked set; the
  Windows/Linux byte check on terrain tiles; pictures on tile corners in Kamikōchi, Kobe
  and Boston.
- `docs/ARCHITECTURE.md` (Terrain, the viewer's drape) and `AGENTS.md`.

Out of scope:

- the city tile bake, `index.json`'s city part, `citybake join` for city files (change 26)
  and loading and placing city tiles in the viewer (change 27);
- levels of detail, loading only the terrain tiles near the camera, a finer ground near
  the camera;
- joining or drawing across two strips;
- terrain for the 100 × 100 km Bangkok set of change 26;
- other providers, another sampling rule, cell or height unit, vertical datums;
- carving the ground along roads; terrain inside the city file;
- a rewrite in Rust.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terrain-file-format`: terrain tile files, one block per tile file, their header and its
  checks; joined terrain files.
- `bake-terrain`: terrain tiles of an area, shared edge rows, chunks, per-tile sources and
  credits, the set's index part, notice and report, joining, the same tiles on every
  system and from every area.
- `terrain-fetch`: the fetched region from the area's tiles; the provider chosen by it.
- `licensing`: the terrain notice of a set and of a joined file.
- `format-conformance`: golden terrain tiles and their damaged variants; every baked
  terrain tile dumped by both readers; seams of baked sets checked.
- `viewer`: terrain tiles under a tile set, the ground across tile edges, cut lines on
  terrain, the terrain link of a set.
- `visual-acceptance`: screenshots of sets with terrain, views on tile corners, seam items,
  sets against joined files.

## Impact

- Builds on changes 24 (`24-anchor-projection`: the system, `first_point`, blocks from the
  origin, sampling through the own inverse projection and Web Mercator), 25
  (`25-tile-grid`: tiles, the `tile` header object, point and grid modes, strip borders
  where border tiles stay whole), 26 (`26-tile-bake`: `[tiles]` and `[output]` settings,
  chunks, `index.json`, `citybake join`, set paths) and 27 (`27-tile-viewer`: tile sets in
  the viewer), all planned and not applied. This change is applied after 27 is merged into
  `tile-map`. Its deltas are reconciled with changes 24 to 27 when it is applied (task
  1.2), above all the requirements another change of this line also modifies: "Blocks of
  points" (24), "Terrain only on request", "Screenshots with terrain" and "Terrain in the
  record" (27, if it touches them), "Readers agree on every terrain file" and the terrain
  notice (26, if it touches them). Change 26 was being written at the same time as this
  one, so the names it gives the settings, the chunk size, the set paths, `index.json` and
  `join` are taken as this change assumes them and corrected then.
- Code: `src/citymap/terrain.py`, `src/citybake/terrain.py`,
  `src/citybake_cli/terrain_bake.py`, `terrain_fetch.py`, `terrain_settings.py`, and the
  city bake and join command of change 26 (the shared `index.json`); `terrain.toml`
  (comments); `viewer/terrain.js`, `viewer/drape.js`, `viewer/segments.js`,
  `viewer/markings.js`, `viewer/main.js`, `viewer/params.js`, `viewer/folders.js`,
  `viewer/tools/shoot.mjs`; `tools/find_views.py`, `viewer/views.json`,
  `tools/compare_bakes.py`; tests and golden terrain files in `testdata/golden/`.
- Docs: `docs/ARCHITECTURE.md`, `DATA-LICENSE.md`, `AGENTS.md`.
- Data: the terrain files of change 24 move to `data/baked-before/28-terrain-tiles/`; the
  terrain of the five test areas and Kobe is fetched again over their tiles where the
  fetch of 2026-11-24 does not cover them, and baked again as sets and joined.
- Size and time: terrain tiles of 1 km cost 1.12 to 1.27× the one file (the emulation
  above); the bake is measured per area against change 24's.
- Dependencies: none new.
