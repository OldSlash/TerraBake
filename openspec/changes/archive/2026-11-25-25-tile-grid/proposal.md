# Proposal: 25 tile grid

## Why

The bake writes one file per area, and the area is refused above 50 km a side. A game
needs maps larger than that, read piece by piece around a place, and the same place must
give the same piece in every run. The owner decided on 2026-11-25 that the bake works by
tiles: squares of n × n metres (default 1 000 m) in one transverse Mercator system, laid
either from an anchor point of the area or on a fixed world grid of 1° longitude strips,
with a fixed rule per layer for what happens at a tile's edge. This change builds that
grid and those rules as a library, gives the city file a tile form that both readers
understand, and measures what tiles cost on real data. The command line that bakes tile
sets is change 26.

Measured on 2026-11-25 on the owner's machine, on the city files baked on 2026-11-24 from
Overture release `2026-11-18.0` (Tokyo, Osaka, Kamikōchi, Boston, Bangkok and Kobe, read
with `citymap.read_city`; a square grid on each area's plane; features assigned to a tile
by the centre of their bounding box, not cut; 12 random interior tiles per tile size
written with `citymap.city_bytes`):

- A tile file costs 3.7 KB with no feature and 6.1 to 6.3 KB with one building: about
  1.5 KB of footer and about 95 bytes per row group.
- Tokyo's tiles against its one file of 5.65 MB: about 1.06× at 2 km, 1.3× at 1 km, 2.5×
  at 500 m and 5.5× at 250 m (an estimate: the 12-tile median times the tile count).
- Road and rail segments crossing a tile edge: 7.2 to 8.6 % in the cities and 27 % in
  Kamikōchi at 1 km; 13.7 to 16.6 % and 39 % at 500 m.
- Buildings reaching past their tile: 2.5 to 3.5 % at 1 km (Kamikōchi 4.8 %); the largest
  overhang 377 m (Kobe).

These figures do not include cutting: nothing was cut, and the columns a cut line needs
did not exist. This change measures tiles as they will be.

Problems this solves:

- No grid on which the same place gives the same piece of map in every run.
- No rule for a road, river, wall or lake at a tile edge: today a line or area simply ends
  at the map box, and nothing tells a reader that it goes on.
- The city file cannot say that a line was cut, which line a piece belongs to, or where
  along the line the piece begins, so pieces cannot be joined back into the line.
- A bridge or tunnel that is cut would draw an abutment, portal or end face at the cut.

## What Changes

- New modules in `citybake` (`citybake/tiles/`), a library with no file or network
  access:
  - **Point mode**: tile (i, j) of edge n covers [i·n, (i+1)·n) × [j·n, (j+1)·n) metres
    of the anchor's transverse Mercator system from change 24; the anchor is a corner of
    four tiles; i and j may be negative.
  - **Grid mode**: strip k covers longitudes [k, k+1) for k = −180 … 179 and has its own
    transverse Mercator, central meridian k + 0.5°, origin on the equator on that
    meridian; tiles (k, i, j) are n × n squares in the strip's system, the same in every
    run. North–south neighbours share one system; borders exist only between strips.
  - The tiles of an area in either mode: every tile the area overlaps, baked whole.
  - Edge rules per layer: buildings whole in the tile holding the centre of their
    bounding box, with the largest overhang reported; segments, water lines and walls
    simplified whole and then cut exactly at tile edges in integers, spans trimmed,
    heights interpolated at the cut, each cut end flagged, each piece with a key from
    the Overture id and its distance from the line's start; water, green and land use
    clipped exactly to the tile, merged per kind within it and simplified with the
    points on the tile edge protected; road points and trees in the tile that holds
    them, west and south edges belonging to the tile.
  - Per tile, every layer ready for the writer.
- The city file format gains tile files and line pieces (`format_version` stays 0):
  - a `tile` object in the header (mode, strip, edge, i, j, corner); one block per tile
    file; nothing in the header that depends on the area the tile was baked for;
  - four columns the segment, water line and wall layers may add: `line_key`,
    `piece_start_dm`, `cut_start` and `cut_end`; a line without a key was not cut;
  - a span of one vertex at a cut end, which says that a span begins or ends exactly
    there;
  - edges of a polygon lying on the tile's border are the border, recognised by their
    coordinates;
  - the dump prints the 64-bit key exactly.
- Both readers (`src/citymap`, `viewer/reader.js`) and the canonical dump read and check
  the new header object and columns; new golden tile files with hand-written dumps and
  damaged variants.
- A measurement: the six baked areas cut into tiles of 500 m, 1 km and 2 km by the
  library and written by the writer, against their one file: bytes per layer and in
  total, tiles, pieces, overhangs and time, recorded in the change. A new script
  `experiments/tile-bench/bench.py` does it.
- The Windows/Linux byte check that change 24 sets up, run on the golden tile files and
  on the measurement's tiles of one area.

The bake of one file per area is not changed: it writes no piece columns, so the baked
areas need not be baked again, and every existing file stays readable.

One departure from the owner's order of 2026-11-25: polygons were to be clipped with GEOS
first, and in the project's own integer code only if the check across systems found a
difference. This change clips them in its own integer code from the start, because the
owner's rules that every cut point comes from one integer function rounding halves away
from zero, and that cuts are made in integers after rounding, cannot be met with GEOS's
clip: GEOS rounds halves upward (measured, see design). GEOS keeps the repair, the merge and
the simplification on the unit grid, as the owner's fallback has it.

Out of scope:

- the command line for tile sets: area polygons and sizes, `[tiles]` and `[output]`
  settings, chunks with their margin, segment heights over the network with a 3 km
  margin, joined output and `citybake join`, `index.json`, notices and credits per tile,
  the warning that replaces the 50 km refusal, the fetch with a margin and ordered rows,
  seam checks on real data and the 100 × 100 km Bangkok set (change 26);
- joining pieces back into lines and polygons (change 26; a test here only shows that
  the pieces carry what joining needs);
- drawing tiles in the viewer (change 27) and terrain tiles (change 28);
- grid mode on real data: the baked areas are in their anchor's system, so the
  measurement cuts them in point mode only;
- areas that cross the 180th meridian, and anything that converts between two strips'
  systems;
- a rewrite in Rust.

## Capabilities

### New Capabilities

- `tile-grid`: the two grids, which tile owns a point, the tiles of an area, strip
  borders, and the edge rules per layer that turn an area's baked features into tiles.

### Modified Capabilities

- `city-file-format`: tile files and their header; the line piece columns and their
  checks; spans of one vertex at a cut end; artificial edges of polygons in tiles; the
  water line layer's columns; the dump of the 64-bit key.
- `format-conformance`: golden tile files, one of them assembled without the writer, and
  their damaged variants.

## Impact

- Builds on change 24 (`24-anchor-projection`), written at the same time and not yet
  applied: its deterministic transverse Mercator, the anchor of each area, the header's
  system fields that replace `origin` and `m_per_degree`, blocks counted from the anchor,
  and the Windows/Linux byte check. This change is applied after 23 and 24 are merged into
  `tile-map`. Its `city-file-format` deltas (`Water lines are line parts`, `Dump values`)
  and the header fields it names are reconciled with changes 23 and 24 when it is
  applied.
- Code: new `src/citybake/tiles/` (`grid.py`, `cut.py`, `clip.py`, `tiling.py`);
  `src/citymap/schema.py`, `writer.py`, `reader.py`, `dump.py`; `viewer/reader.js`;
  `tests/golden_cities.py`, `tests/handmade_parquet.py`, new tests; new golden files in
  `testdata/golden/`; `experiments/tile-bench/`.
- Docs: `docs/ARCHITECTURE.md` (Data and formats, Library API, Geometry, Testing,
  Decisions), `AGENTS.md` (the measurement command).
- Data: the measurement writes into `data/tile-bench/` (ignored by git). It reads the city
  files in `data/baked/` with their id lists; an area whose id list is missing is baked
  again with `--ids`, which writes the same city file and the list beside it.
- Dependencies: none new (SHA-256 from the standard library's `hashlib`).
