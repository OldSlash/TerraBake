# Tasks

## 1. Branch

- [x] 1.1 Create the branch `change/25-tile-grid` from the `tile-map` tip after changes 23
  and 24 are merged into `tile-map`; verify `git log -1` shows the `tile-map` tip and
  `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 Read `openspec/specs/city-file-format/spec.md` and `bake-geometry` as changes 23
  and 24 left them and reconcile this change's deltas with them: the MODIFIED requirements
  copied from the current text, the system fields, header fields and projection functions
  named as change 24 named them; verify
  `openspec validate 25-tile-grid --strict --no-interactive` passes.

## 2. Tile grid

- [x] 2.1 Write `src/citybake/tiles/grid.py`: the tile edge in units with its refusal, the
  point-mode grid on change 24's anchor system, the grid-mode strip of a longitude (180 as
  −180) and its system as the anchor system at (k + 0.5°, 0°), the tile of a point by
  integer floor division, and a tile's square; verify with tests "Edge of 1 000 m", "Edge
  that is not whole", "Anchor at a corner", "Longitude on a strip border", "Longitude
  180", "South of the equator" and "Same tile from two areas".
- [x] 2.2 Add the tiles of an outline: densified, projected and rounded, interiors meeting
  (`T********`), per strip in grid mode after cutting the outline in degrees at the strip's
  meridians; verify "10 km box in 1 km tiles", "10 km box in 2 km tiles", "Contact along an
  edge only" and "Area across a strip border".
- [x] 2.3 Describe the two grids, ownership and the tiles of an area in the Geometry section
  of `docs/ARCHITECTURE.md` and the module in its Library API; verify the docs link only to
  files in git.

## 3. Cutting lines

- [x] 3.1 Write the one cut function in `src/citybake/tiles/cut.py` (exact fraction of
  integers, halves away from zero, the same from either end); verify "Halfway crossing",
  "Negative halfway crossing", "Vertex on the border", and a randomized test on fixed seeds
  that cutting every edge from both ends gives the same point.
- [x] 3.2 Cut lines into pieces: crossings inserted, stretches owned by their edge midpoints
  in doubled coordinates, stretches of no length dropped, uncut features whole, one row per
  piece, keys from SHA-256 of the Overture id, distances as a running sum of correctly
  rounded edge lengths, cut codes 0, 1 and 2; verify "Same end on both sides", "Line through
  a tile corner", "Line along an edge", "Switchback", "Line inside one tile", "Key from the
  id", "Distances in order", "Uncut line", "Cut inside an edge", "Cut at a vertex on the
  border" and "Line ending on a border".
- [x] 3.3 Merge equal spans before cutting, trim spans to the pieces, write spans of one
  vertex at code-2 cuts, and interpolate heights at added points with empty heights for a
  piece on the ground; verify "Bridge span starting exactly on an edge", "Span across a cut
  inside an edge", "Two equal spans meeting", "Deck across a border" and "Ramp ending before
  a border".
- [x] 3.4 Add a test-only joiner that rebuilds each cut feature from its pieces by key,
  distance and cut codes; verify "Round trip on random lines" on fixed seeds for segments
  with spans and heights, multi-part water lines and closed wall rings.
- [x] 3.5 Describe the line rules (order of steps, cut function, pieces, keys, distances,
  codes, spans and heights at a cut) in the Geometry section and the Decisions table of
  `docs/ARCHITECTURE.md`; verify the docs link only to files in git.

## 4. Areas, buildings and points

- [x] 4.1 Write `src/citybake/tiles/clip.py`: rings clipped against the four border lines with
  the cut function, holes taken out by a difference on the unit grid, each piece set on the
  unit grid, pieces merged per kind by a union on it, then the polygon steps of
  `citybake.geometry` with the border vertices protected; verify "Polygon covering a whole
  tile", "Ring touching an edge at one vertex", "Hole across an edge", "Polygon leaving and
  coming back", "Two lakes meeting", "Border points kept" and "Lake cut by a border".
- [x] 4.2 Write `src/citybake/tiles/tiling.py`: buildings by the centre of their box with the
  largest overhang per tile, road points and trees by their vertex, strip borders that cut
  nothing; verify "MultiPolygon building with parts in two tiles", "Centre on a west edge",
  "Overhang to the east", "Crossing on an east edge", "Tree on a corner", "Every point
  once", "Building across a strip border" and "Road across a strip border".
- [x] 4.3 Give every tile's layers in the writer's form (block 0, Morton order from the
  tile's corner, ties by id then distance, piece columns on every line layer) and its
  header fields (`tile`, `block_m`, `blocks_x` 1, `box` of the corners, no `area`); verify
  "Same tile twice", "Empty tile" and "Same header from two areas".
- [x] 4.4 Build one synthetic area holding every edge case of the `tile-grid` spec and cut
  it in point mode and in grid mode; verify "Every edge case at once" with a test that
  compares both sides of every shared border.
- [x] 4.5 Describe the area, building and point rules in the Geometry section and the
  Decisions table of `docs/ARCHITECTURE.md`; verify the docs link only to files in git.

## 5. Format, readers and golden files

- [x] 5.1 Add `line_key`, `piece_start_dm`, `cut_start` and `cut_end` to the segment, water
  line and wall layers in `src/citymap/schema.py` and let the writer take them with nulls;
  verify "Columns in a tile" and that the golden city files' bytes do not change.
- [x] 5.2 Read and check them in `src/citymap/reader.py` (the key apart from its null mask,
  never through floating point; key and distance null together) and check the `tile`
  header object; print them in `src/citymap/dump.py`, the key in decimal; verify "Area
  file without the columns", "Piece read back", "Uncut line in a tile read back", "Key
  without a distance", "Key above 2^63", "Corner that disagrees", "Tile header read",
  "Grid tile header read", "Coordinates from the origin", "Building wider than the tile",
  "Tunnel beginning on the border", "Border edge found", "Piece in the dump", "Uncut line
  in a tile dumped", "Water dump", "Water line in a tile dumped", "Float in the header" and
  "Key in the dump" with `pytest`.
- [x] 5.3 Do the same in `viewer/reader.js` from the spec (the key kept as a BigInt, its
  dump with `toString()`); verify the same scenarios with `node --test` and that
  `node viewer/tools/dump.mjs` prints a tile file's dump.
- [x] 5.4 Teach `tests/handmade_parquet.py` optional INT32 and INT64 columns with
  definition levels and the unsigned logical types; add the golden tile files
  `tile_point`, `tile_grid` (written by the writer) and `tile_handmade` (assembled without
  it) to `tests/golden_cities.py` and `testdata/golden/` with hand-written dumps; derive the
  damaged variants, a key without a distance and a corner that disagrees; verify "Golden
  tile file reads as written", "Everything a tile can hold", "Tile variants rejected" and
  that a change of the writer's bytes for a golden tile file fails a test.
- [x] 5.5 Describe tile files and the piece columns in the Data and formats section of
  `docs/ARCHITECTURE.md` and the golden files in its Testing section; verify the docs link
  only to files in git.

## 6. Measurement

- [x] 6.1 Make sure the six areas (Tokyo, Osaka, Kamikōchi, Boston, Bangkok, and Kobe with
  `--areas-dir data/areas-extra`) have city files from change 24's bake with id lists,
  baking with `--ids` where a list is missing; verify each list has one id per feature of
  its city file and that the city files' SHA-256 did not change.
- [x] 6.2 Write `experiments/tile-bench/bench.py` as the design describes, with a test that
  runs it on a golden city in a temporary folder; add its command to `AGENTS.md`; verify
  the test and that `--help` matches the documented command.
- [x] 6.3 Run it on the six areas with the machine otherwise idle; record in this change's
  `acceptance.md` per area and edge the tiles, bytes per layer and in total against the one
  file, the piece columns' bytes, the pieces and share of lines cut, the buildings past
  their tile and the largest overhang, and the times, with the machine, build and inputs;
  compare them with the figures of the proposal (Tokyo about 1.06×, 1.3× and 2.5×; the
  +11 % estimate for keys on every line); verify every figure in `acceptance.md` comes from
  `results.json`.
- [x] 6.4 Dump every tile of Tokyo and Kamikōchi at 1 km with both readers and compare;
  verify no dump differs and record the count of files compared in `acceptance.md`.

## 7. Verification

- [x] 7.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [ ] 7.2 (postponed by the owner on 2026-11-25, see acceptance.md) Run the Windows/Linux byte check as change 24 set it up: `pytest` on Linux, and
  the measurement of Tokyo at 500 m, 1 km and 2 km from the same input bytes; compare the
  SHA-256 of every golden tile file and every tile; verify "Hashes compared", record where
  Linux ran and the counts in `acceptance.md`, and on any difference name the step and ask
  the owner before changing it.
- [x] 7.3 List in `acceptance.md` what was not tested (at least: grid mode on real data;
  areas across a strip border on real data and the size of the band both strips hold;
  areas across the 180th meridian; tiles baked from raw data, chunks, margins and heights
  over a margin (change 26); joining beyond the test's round trip; drawing tiles (change
  27); terrain tiles (change 28); tile edges other than 500 m, 1 km and 2 km on real data;
  the time of a reader placing tiles; Rust).

## Workflow follow-up

- The owner reads the measurement in `acceptance.md` before the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/25-tile-grid` into `tile-map`.
