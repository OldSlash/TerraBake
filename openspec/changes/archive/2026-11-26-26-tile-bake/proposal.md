# Proposal: 26 tile bake

## Why

Change 25 gives the tile grid and its edge rules as a library (`citybake/tiles/`) and a
tile form of the city file, but nothing bakes an area into tiles. `citybake bake` still
reads every raw row of an area at once, sets segment heights on the network of the
fetched box only, and writes one file; areas are refused above 50 km a side (`MAX_SIDE_M`
in `src/citybake_cli/areas.py`); the fetch takes the area's box with no margin, holds a
whole type in memory and writes raw rows ordered by id, so a part of an area can only be
read by reading all of it.

The owner decided on 2026-11-25 how areas become tiles: an area is an anchor with a size
or a polygon; every tile that touches it is baked whole, by default 1 000 m tiles from the
area's anchor (point mode) or on the fixed 1° strips (grid mode); the bake always works by
tiles, in chunks of 8 × 8 tiles with a 3 km margin; segment heights are set before cutting
on the network around the tiles plus that margin; the output is tiles by default, or one
joined file made on our side, with a command `citybake join` for tiles already baked;
every set has an index, a notice and a report, and every tile its own credit; the 50 km
refusal becomes a warning that gives the size, the tiles, the estimated memory and time
and the distortion at the farthest edge, and then continues; the fetch takes the area plus
the margin and orders raw rows by place. Seams are checked on real data, and Bangkok
100 × 100 km is the first large set.

Measured so far (2026-11-25, the owner's machine: Intel Core Ultra 9 275HX, 24 cores,
31.4 GB of memory, read with `Get-CimInstance`; Overture release `2026-11-18.0`):

- The bake of one 10 × 10 km area (the reports of 2026-11-24): Osaka 26.9 s with peaks of
  0.68 GB in Python's `tracemalloc` and 0.13 GB in Arrow's allocator; Tokyo 29.5 s, 0.62
  and 0.11 GB; Bangkok 17.6 s, 0.40 and 0.09 GB.
- The segment layer alone (`citybake.layers.segments.bake` at `935f1da` on the raw files,
  under `tracemalloc`, the read left out): Tokyo, 72 171 segments, 15.9 s and 216 MB, of
  which 8.3 s set the heights; Bangkok, 43 025 segments, 8.2 s and 127 MB.
- The raw files of central Bangkok's 100 km² take 83.5 MB as Parquet and 414 MB once read
  into Arrow (`Table.nbytes`; buildings 146 MB, places 140 MB).
- Estimates from these, at central density, so upper bounds: Bangkok 100 × 100 km with a
  3 km margin covers 11 236 km², 112 times the central box; its raw files would take up
  to about 9.4 GB, its types up to about 46 GB in Arrow memory (more than the machine
  has), and one heights pass over all its segments up to about 14 GB.

Problems this solves:

- The tile library has no caller: no command bakes an area into tiles.
- Areas above 50 km a side are refused, and memory grows with the area in the fetch and
  in the bake, so a large area cannot be baked on this machine.
- Roads at an area's edge get heights from a network cut at the box: a ramp whose pin lies
  outside the box loses it.
- A set of tiles has no index, no notice and no report, and a tile has no credit of its
  own.
- Tiles cannot be glued back into one file.
- A fetch cannot be read in parts: rows are ordered by id, and a type is held in memory
  whole.
- Nothing shows on real data that tiles meet exactly, that no feature is stored twice, or
  that the tile size, the margin, the chunks and the area a grid tile was baked for leave
  the result unchanged.

## What Changes

- **Area files**: an area is `anchor` with `size_m`, or `polygon` (with `anchor` in point
  mode); a file with a box only keeps change 24's defaults. The 50 km refusal goes.
- **Settings** in `bake.toml`: `[tiles]` with `mode` (`point` or `grid`), `size_m` (the
  tile edge, 1 000 m), `margin_m` (3 000 m) and `chunk` (8 tiles a side), and `[output]`
  with `join` (false) and `keep_tiles` (false). Unknown keys are refused. The margin, the
  chunk and the output choice are recorded in the set's index and report, not in a tile,
  so that they cannot change a tile's bytes.
- **The bake works by tiles, always**: the area's tiles split into balanced chunks of at
  most `chunk` × `chunk` tiles, one after the other; per chunk, segments are read over the
  chunk's tiles widened by the margin and every other type over the chunk's tiles; each
  layer gives whole features
  (lines simplified whole, polygons repaired and unsimplified, buildings and points
  finished), segment heights are set on the chunk's network before any cut, and the
  library of change 25 turns them into tiles. Change 24's clipping of every layer to the
  area's extent goes.
- **Outputs**: a point set in `data/baked/<area>/` (`tiles/<i>_<j>.city.parquet`, a
  `tiles/<i>_<j>.sources.parquet` side file per tile with each feature's credited
  datasets, `index.json`, `NOTICE.txt`, `report.json`); grid tiles in
  `data/baked/grid/<strip>/`, shared by every area, with one index and notice per strip,
  where a tile baked again must have the same bytes and tiles of different releases,
  settings or tool versions are refused; a joined file `data/baked/<area>.city.parquet`
  with its notice and report. Everything is written into a partial folder and moved into
  place when complete, replacing only the city files and the city part of `index.json`,
  so that terrain tiles in the same folder stay. A city tile's `extent_m` is its own
  square.
- **`citybake join <area>...`**: joins the tiles of a point set, or of an area in one
  strip, into one file: buildings and points copied; line pieces joined by key and
  distance, the added cut points removed and split spans merged, so that a joined line
  equals the uncut line; polygons merged along the tiles' borders; credits and notice
  recomputed from the joined features. Never across strips.
- **BREAKING (format):** a joined file's header holds `tile_grid` (mode, strip, tile edge);
  an edge of its polygons lying on a tile grid line is the set's border; it keeps the
  line piece columns for lines cut at the set's border. Blocks are counted from the
  system's origin and must be a whole number of tiles. `format_version` stays 0
  (`AGENTS.md`); the spec, a golden joined file and both readers change.
- **The size warning**, before every fetch and bake, for every area: square kilometres,
  tiles and chunks, estimated memory per chunk and time, and the distortion at the
  farthest edge; then the command continues.
- **Fetch**: the area's tiles plus the margin (from `[tiles]` of the bake settings, or
  `--margin`), recorded in the manifest; an existing fetch that does not cover them is not
  taken as done; the remote read streams to the work file; raw rows ordered by a place key
  and then id, in row groups small enough for a chunk to skip most of them.
- **Report**: accounting per layer over the set by Overture feature, each written tile
  feature counted once, figures of whole segments once, sizes per set and per tile, the
  time and memory peak of every chunk against the warning's estimate.
- **Checks on real data in `pytest`**: every shared tile edge pairs exactly, no building
  twice, joining the same area cut at 500 m, 1 km and 2 km gives the same lines and
  buildings and polygons within the tolerance, margins of 3 and 6 km give the same tiles,
  and grid tiles baked for two different areas are the same.
- The conformance check covers tile sets and joined files; the Windows/Linux byte check of
  change 24 runs on Tokyo's tile set and its joined file.
- **Real data again**: the old raw and baked files move aside; the six areas are fetched
  again with a 6 km margin, baked as 1 km point sets in the order Tokyo, then Kamikōchi
  and Kobe, then Boston, Bangkok and Osaka, joined, and drawn by the viewer from the
  joined files; Bangkok 100 × 100 km is baked as a point set with its time, memory and
  sizes recorded.
- `docs/ARCHITECTURE.md`, `DATA-LICENSE.md`, `README.md` and `AGENTS.md`.

Changed after the first run on real data (the owner's decisions of 2026-11-25). The seam
checks found three kinds of differences on the data fetched for this change, and each needs
a rule of its own, not a wider tolerance:

- **Heights local by rule.** A deck that must clear a line it crosses is raised as a whole
  stretch today, so a crossing 4 km away moves its height at a chunk border; Bangkok's
  100 km set had about 50 cut points whose two sides differ by 0.5 to 2 m. The deck is now
  raised only around the crossing: a hump that comes back to the deck's target at the
  deck's grade. Every search of the height rules is bounded by `[heights] reach_m`, and the
  bake refuses a margin below twice the reach, so that a height depends only on the network
  the chunk reads. If heights still differ at chunk borders after that, neighbouring chunks
  are stitched instead: the height at a shared cut point is fixed by one rule from both
  chunks, and each side is interpolated towards it.
- **Distances along the unsimplified line.** A piece's distance was summed along the stored,
  simplified vertices from the line's start, and how a segment 10 to 17 km long is
  simplified far outside the area depends on the network read around it, so the distance
  of the same piece differed by 1 dm between bakes (9 cases). It is now the position along
  the line before simplification and rounding, which every bake computes alike.
- **Polygons merged in a tile beyond the tolerance** (Bangkok, commercial land use, 4.23 m;
  Boston, grass at 1 km tiles, 2.42 m): reproduced, and in both the bake kept every point
  within the bound; the check measured outlines (a gap narrower than the tolerance had
  closed) and unioned on the unit grid (a sliver narrower than a unit collapsed). The check
  now measures filled shapes, unioned exactly, and the spec says a gap narrower than the
  tolerance may close.

Out of scope:

- drawing tile sets in the viewer, tile borders, cut ends drawn as such, the folder list
  of sets (change 27);
- terrain tiles, joined terrain and the terrain fetch of large areas (change 28);
- joining across strips, glued files of an area in several strips, areas across the 180th
  meridian;
- chunks baked in parallel, resuming an interrupted bake;
- joining the 100 × 100 km set, and inspecting it;
- a choice of Overture release other than the catalogue's current one;
- a rewrite in Rust.

## Capabilities

### New Capabilities

- `tile-bake`: baking an area into a tile set: settings, chunks and margin, outputs and
  their paths, the index, grid strip folders, the size warning, and what the result must
  not depend on.
- `tile-join`: joining tiles of one system into one file, and `citybake join`.

### Modified Capabilities

- `overture-fetch`: area outlines without the 50 km refusal; the fetch region of tiles
  plus margin; the manifest; rows ordered by place; bounded memory; an existing fetch
  that must cover the tiles.
- `bake-pipeline`: tile sets as the bake's output; the input check of the fetch's cover;
  the order of steps with cutting; reproducible sets; ids per tile.
- `bake-geometry`: no clipping to the area (change 24's requirement removed).
- `segment-heights`: heights set on the network of a chunk widened by the margin; a deck
  raised around a crossing instead of as a whole; every search bounded by a reach that the
  margin must hold twice.
- `tile-grid`: a piece's distance measured along the line before simplification.
- `bake-report`: accounting, figures, sizes and run figures of a tile set.
- `licensing`: credit per tile, the set's notice, the joined file's notice, tile sets in
  the data licence statement.
- `city-file-format`: the extent of a tile file; joined files, their header and their
  border edges; the meaning of a piece's distance.
- `format-conformance`: tile sets and joined files in the conformance check; a golden
  joined file.

## Impact

- Builds on changes 23, 24 and 25 (`23-trees-from-data`, `24-anchor-projection`,
  `25-tile-grid`), all written on 2026-11-25 and not yet applied; this change is applied
  after 25 is merged into `tile-map`. It uses 24's `system`, `extent_m`, `block_min`,
  `anchor`, `size_m`, `citybake.ieeemath` and `tools/compare_bakes.py`, and 25's
  `citybake/tiles/`, the header's `tile` object, `line_key`, `piece_start_dm`,
  `cut_start` and `cut_end`, and its strip border rule. Its deltas of `overture-fetch`
  ("Areas are defined in files"), `bake-pipeline` ("Fixed order of steps", "Reproducible
  output") and `bake-geometry` (the removal of "Clipping to the area", which 24 adds)
  modify requirements that change 24 also modifies or adds; they are reconciled with the
  specs as 23, 24 and 25 leave them when this change is applied (task 1.2). Change 28
  (`28-terrain-tiles`) is written at the same time and builds on this one: it puts terrain
  tiles in the same set folders and a `terrain` part into the same `index.json`, so this
  change's bake rewrites only the index's common fields and `city` part and never removes
  a terrain file, and gives a city tile the `extent_m` of its own square, as 28 does for
  terrain tiles.
- Code: `src/citybake_cli/areas.py`, `commands.py`, `bake.py`, `fetch.py`, `sql/`
  (every fetch query), new modules for the tile bake, the join and the warning in
  `citybake_cli`; `src/citybake/pipeline.py`, `settings.py`, `heights.py` (its inputs, the
  raise around crossings and the reach), `geometry.py` and `tiles/cut.py` and `tiles/join.py`
  (distances along the unsimplified line) and every module in `src/citybake/layers/` (whole
  features instead of clipped ones); `src/citymap/schema.py`, `reader.py`, `dump.py`; `viewer/reader.js` (the joined
  header only); `bake.toml`; `tools/compare_bakes.py`.
- Tests: new tests of areas, settings, the fetch region and order, the warning, the
  chunked bake, the join and the seams; `tests/test_conformance.py`; a golden joined file
  in `testdata/golden/`; every test that bakes through `citybake.pipeline.bake`.
- Data: `data/raw/<area>/` and `data/baked/` are written again; the old files move to
  `data/raw-before/26-tile-bake/` and `data/baked-before/26-tile-bake/` until the owner
  accepts the change; `data/areas-extra/bangkok-100km.toml` is a new local area file.
- Time: `pytest` makes seven small bakes per fetched area for the seam checks and reads
  every stored set, about 17 minutes more with all six areas fetched and the 100 km set
  present (an estimate from the bake times above).
- Docs: `docs/ARCHITECTURE.md` (components, data and formats, bake, fetch, configuration,
  errors and reports, testing, decisions), `DATA-LICENSE.md`, `README.md`, `AGENTS.md`.
- Dependencies: none new.
