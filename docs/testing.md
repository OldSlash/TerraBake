# Testing

- Five checks, run from the repository root, all of which must exit 0 (the commands are in
  `AGENTS.md`): `ruff format --check`, `ruff check`, `pyright` (standard mode, `src/`,
  `tests/`, `experiments/` and `tools/`), `pytest` (`tests/`) and
  `node --test "viewer/**/*.test.mjs"`.
- Golden terrain files in `testdata/golden/`, each with its dump written by hand
  (`tests/golden_terrains.py`): `handmade.terrain.parquet`, assembled from the spec by the
  same byte-level writer (3 × 3 points at 5 m in blocks of 2 × 2, one source, a negative
  height, a point without a source), and `full.terrain.parquet`, written by the writer
  (5 × 4 points in blocks of 3 × 3, so the last blocks are narrower; two sources, a point
  without a source, negative heights); truncations, a changed byte per block, absurd counts
  and seeded random damage go to both readers as for city files. The golden terrain tiles,
  3 × 3 points each: `tile_point` (point mode) and `tile_grid` (grid mode, strip 18, south
  of the equator), written by the writer; `tile_west`, assembled from the spec without the
  writer; `tile_east`, by the writer, its west column `tile_west`'s east column; and
  `tile_anchors` (below).
- Golden city files in `testdata/golden/`, each with its canonical dump written by hand
  (`tests/golden_cities.py`): `handmade.city.parquet`, assembled byte by byte from the spec
  by `tests/handmade_parquet.py` without pyarrow or the writer, and `full.city.parquet`,
  written by the writer, covering every header field, holes, several outer rings, the
  whole-map block, an unknown code and an unknown layer (code 99). One file per layer
  family, written by the writer: `buildings` (each height source, with and without parts),
  `segments` (overlapping spans, a negative order, a width, a rail bridge, a two-part
  segment, an unknown span kind), `water`, `green` (a forest with a clearing, mapped trees,
  the tree spacing), `walls`, `land_use`, `road_points` (crossings, a stop, a give-way, an
  unknown kind), `infrastructure` (a power tower as a point, a power line of two parts, a
  bridge outline with a hole, a bus stop, a class code past the table), `graph` (a junction
  of three segments, a one-way road, a loop, a rail line, a row of two parts) and
  `terrain.city.parquet` (a peak with an elevation and a saddle without one in the whole-map
  block, a cliff in the wall layer and a land use polygon of each of the kinds rock, scree
  and glacier). Their damaged variants in `testdata/damaged/`, which the writer takes and
  both readers refuse: `terrain-two-elevations` (a terrain point with two elevations),
  `spans-outside` (a span past its feature's last vertex), `heights-wrong` (five heights for
  six vertices), `infrastructure-point-and-line` and `infrastructure-line-in-land-use`, and
  six of `graph` (`graph-node-outside`, `-order`, `-lengths`, `-alone`, `-negative`,
  `-gap`). A test fails when the writer's bytes for a golden city change: that is a format
  change and goes through the spec.
- Golden tile files in `testdata/golden/`, each with its dump written by hand:
  `tile_point.city.parquet` (the point-mode tile (−2, −3) of 1 000 m) and
  `tile_grid.city.parquet` (the grid-mode tile (3, −4) of 500 m in strip 139, south of the
  equator, at 0.25 m), written by the writer, and `tile_handmade.city.parquet` (the
  point-mode tile (−2, 3)), assembled by `tests/handmade_parquet.py`, which writes optional
  INT32 and INT64 columns with definition levels and the unsigned integer types. Together
  they hold every line layer with cut and uncut lines, cut ends of codes 1 and 2, spans of
  one vertex at a code-2 end (a tunnel that begins in the next tile, a bridge that begins
  on the border), keys above 2^63 (2^63 and 2^64 − 1 among them, one stored as a signed
  64-bit pattern), polygons with edges on the tile's border and a building wider than its
  tile. `tile_graph.city.parquet` holds the road graph across a cut: a road cut at its
  vertex on the west border with its first node there, an uncut road holding the same node,
  and a road cut at an added point with no node there. A test fails when the writer's bytes
  for `tile_point` or `tile_grid`, or the assembled bytes of `tile_handmade`, change.
  Besides the damage every golden file gets, `tile_point`, `tile_grid`, `tile_handmade` and
  `tile_anchors` each have three variants in `testdata/damaged/`, derived by
  `tests/golden_cities.py`: a row with a key and no distance, a header whose `tile.i` is 2
  while its corner stays, and an `extent_m` that reaches one tile edge past the tile's east
  border; both readers refuse each with their format error, and the conformance test
  compares both readers' dumps of the three files.
- The golden joined file in `testdata/golden/`, with its dump written by hand:
  `joined.city.parquet`, written by the writer, the point-mode set of 1 000 m tiles around
  its anchor at 0.1 m with `extent_m` [−5000, −5000, 5000, 5000] and blocks of two tiles
  (`block_min` [−3, −3], `blocks_x` 6). It holds a `tile_grid`, a road leaving the set at
  an added point on its east border and a rail line entering at its south border (keys,
  distances and cut codes kept), a road with a bridge and a stream joined at every cut
  (null key and distance, both codes 0), a river leaving the set and coming back as two
  rows of one key, a building across a tile border, a lake on the set's south-west corner
  in the whole-map block and a forest with a clearing, both with edges on the set's
  border. A test fails when the writer's bytes for it change. Besides the damage every
  golden file gets, it has three variants in `testdata/damaged/`, derived from it by
  `tests/golden_cities.py`: a header with both `tile` and `tile_grid`, an `extent_m` whose
  east edge is not on a tile border, and a tile edge of 1 500 m with blocks of 2 000 m;
  both readers refuse each with their format error, the same message in both, and the
  conformance test compares both readers' dumps of the joined file.
- The golden tile with anchors, `tile_anchors.city.parquet`, and the terrain tile beside
  it, `tile_anchors.terrain.parquet`, each with its dump written by hand: the point-mode
  tile (0, 0) of 10 m at 0.1 m beside the golden terrain tiles `tile_west` (the same grid)
  and `tile_east`; a deck cut off the ground at both ends, its end's anchor in the east
  tile, whose four points the terrain tile holds as `tile_east` holds them; a road whose
  end at a vertex on the north border (code 2) lies off the ground; a rail line cut inside
  a tunnel with no anchor beyond (−1, 0, 0); a road cut on the ground; a rail line in a
  tunnel all the way, its row listed in `anchorless_rows`, its cut end's anchor the line's
  last vertex in the east tile; and an anchor north of the tile whose two outer points come
  from a coarser source listed with `points` 0. Its damaged variants in `testdata/damaged/`
  (`tests/golden_cities.py`): `cut_anchors` three integers too few, a distance of −2, −1
  with a point other than 0, 0, the field in a file without a cut end off the ground,
  `anchorless_rows` out of order, naming a row past the layer and naming a row cut at both
  ends. The terrain tile's nine damaged variants are assembled in memory without the writer
  by `tests/golden_terrains.py` (not kept in `testdata/damaged/`): `anchor_heights` without
  `anchor_sources`, lists of different lengths, a length not a multiple of four, cells not
  two per anchor, a source past the header's list, a point of source 0 with a height, a
  source below −1, −1 for one point of an anchor only, and an anchor not baked with a
  height. Both readers refuse each with their format error. `testdata/anchors/lines.json`
  holds lines with their ground anchors that the bake's tests and the viewer's tests both
  check the anchor rule against.
- Anchors (`tests/test_cut_anchors.py`, `tests/test_join_anchors.py`, the anchor tests of
  `tests/test_terrain_bake.py` and the viewer's): the anchors the seams give decks crossing
  borders, across three tiles, leaving the baked tiles (−1, 0, 0), into a tunnel to their
  end, a tunnel all the way (its ends, its rows listed), two pieces off the ground in one
  tile, cut ends on the ground only, a deck across a chunk border (any split of the pieces
  into two groups resolved apart gives the anchors of the whole); a point the cut adds where
  its edge leaves the ground taking ±1 dm; a header written again with the bytes of the file
  written whole; a grid tile baked for two areas in other chunks the same but for its
  seams; two areas baked into one strip in either order with the same bytes, the first
  area's edge tile completed by the second; a viaduct leaving a set, one leaving and coming
  back and a tunnel leaving it, through the join; anchor points equal to the neighbour's
  grid points, taken from another area's terrain tile in a strip past the fetch with its
  sources (a source the fetch does not list credited), of source −1 where no terrain is
  baked and filled in by that area's terrain bake, past the fetch of a point set as not
  baked, brought up to date in that area's terrain tile by a neighbour's terrain bake and by
  a neighbour's city bake without terrain (a source it adds credited in the grid's
  `set.json` and terrain notice), in the joined terrain file with and without the city tiles; an anchor not baked
  read as none by the viewer, one of source 0 at 0 m; the source −1 refused for some points
  of an anchor only, below −1 or with a height. On every set in `data/baked/` with terrain
  tiles (`tests/test_baked_anchors.py`): each terrain tile's anchor cells are its city
  tile's, every anchor lying in a tile of the set has that tile's four points, and every
  city tile's `cut_anchors` and `anchorless_rows` are those of the lines through the set's
  tiles.
- Damaged input: every truncation of the golden files, a changed byte in each row group,
  absurd counts, an oversized header, seeded random damage and arbitrary bytes; both
  readers must give a value or their format error, nothing else.
- Conformance: `tests/test_conformance.py` dumps with both readers (`citybake dump` and
  `node viewer/tools/dump.mjs`) every golden file, every city and terrain file in
  `data/baked/` (the joined files among them) and the city and terrain tiles of every tile
  set there: of each point set `data/baked/<area>/` whose `set.json` has a city or terrain
  part, and of each grid strip `data/baked/grid/<strip>/` holding such tiles when the grid's
  `set.json` has that part, every tile when the folder holds at most 100, otherwise 100 drawn with a fixed seed (the same on every run),
  and compares the bytes, naming the file by its path from the repository's root and the
  first differing line. Shown on a temporary folder (a set of 100 tiles, one of 10 000, a
  strip, a folder of terrain only) and on a planted difference of one vertex.
- The join (`tests/test_join.py`): lines, parts and polygons cut by the tile rules from
  synthetic layers and joined back (a road with a bridge across three tiles, a bridge
  starting on a border, a river leaving the set and coming back, a water line of two
  parts, a lake across four tiles, a forest past the set's border, two kinds meeting at a
  border); and synthetic sets baked from synthetic fetches and joined by the command
  (Tokyo's area in 1 km tiles, small areas with `[output] join`, a grid area, an area
  across a strip border, two lakes of two datasets merged across a border, with and
  without id files): the header, extent and blocks, buildings, credits and their counts,
  pieces accounted for, ids, the stats against the report, the same bytes on a second
  join, the refusals, and the files kept or removed after a join in the bake.
- Seams (`tests/test_seams.py`, checks in `tests/seam_checks.py`). On every set and strip
  in `data/baked/` (marked `realdata`; its tiles read one after the other and summed up,
  so that a set of 10 000 tiles is never held whole): every border two tiles share pairs
  (line pieces ending on it from one side start on it from the other at the same point,
  with the same key, cut code, height and spans of one vertex and a distance not smaller
  than the ending piece's; the polygons of each layer and kind cover the same stretches of
  it from both sides, but for what the grid's rounding leaves by construction: a stretch
  within one unit of a tile corner, or, checked on the layer's whole polygons of the two
  tiles baked again from the area's fetch, an outline lying on the border line or an edge
  passing within one unit of the corner and crossing the line at the stretch's end; on the
  100 km Bangkok set baked on this machine 7 such stretches in 19 800 borders), chunk
  borders included, a failure naming the two tiles, the layer and the point; and no
  building, tree or road point in two tiles (compared by a 64-bit fingerprint of kind,
  columns, parts and vertices), the buildings adding up to the report's written count. A
  failure of the byte comparisons below names the file and the first line of the two
  canonical dumps that differs, without the header's row group list, with its layer and
  feature. Per fetched area, the five test areas and Kobe (marked `realdata`, baked into a
  temporary folder from the area's own fetch; skipped when the area has no complete fetch
  or its fetch does not hold the region a check needs): the 6 × 6 km area around the anchor
  at 1 km with margins of 3 and 6 km gives tiles and side files of equal SHA-256; the
  4 × 4 km area at 500 m, 1 km and 2 km, each joined, gives equal buildings, points and
  lines with equal distances, and its joined water, green and land use polygons lie per
  kind within the layer's tolerance plus one unit's diagonal (0.15 m at 0.1 m) of the
  unsimplified ones (the polygons the layers give the tiles, clipped to the set's extent),
  measured both ways between the filled shapes, each kind unioned exactly: every point of
  either within the bound of the other (`within_filled`, by buffers), and the largest
  distance from outline samples every 0.5 m printed per kind. Not between the outlines: a
  gap between two polygons narrower than the tolerance may close in a tile, which moves no
  area (seen in Bangkok's commercial land use); and not on the unit grid, where a sliver
  narrower than a unit collapses (a wedge's tip in Boston's grass); in grid mode a diamond
  inside the 6 km area gives the same tiles as the 6 km area, but for the anchors of cut
  ends whose line leaves the diamond's tiles. Each check is shown on a synthetic set to
  pass, and to fail on a set broken on purpose: a cut point moved by one unit, a building
  copied into a second tile, one changed byte of a tile, one changed vertex of a joined
  line, the reference polygons moved by 5 m.
- Terrain seams (`tests/test_terrain_seams.py`, `realdata`): on every point set and strip
  in `data/baked/` with a terrain part, every border two terrain tiles share holds the same
  heights and source keys from both sides, and every tile's points equal the joined
  terrain grid where it is present.
- The terrain fetch and bake (`tests/test_terrain_fetch.py`, `tests/test_terrain_bake.py`)
  run against a local tile server with synthetic tiles; the terrain file format, tiles and
  grid sampling in `tests/test_terrain.py`, `tests/test_terrain_tiles.py` and
  `tests/test_terrain_grid.py`. The zoom the fetch chooses and the recommended spacing are
  pure functions tested in `tests/test_terrain_spacing.py` (and, against the tile server, in
  `tests/test_terrain_fetch.py`); the warning for a spacing finer than the data and the
  report's `finer_than_data` in `tests/test_terrain_warning.py`.
- Runs, the bake server and the base map: `tests/test_runs.py` (runs of the five steps as
  child processes, their records, the queue and the stop), `tests/test_serve.py` (the files
  served, the checks of every request and the API), `tests/test_presets.py`,
  `tests/test_bake_panel.py` (what the bake panel sends, as the server takes it),
  `tests/test_basemap.py` and `tests/test_settings_description.py` (the description of
  every setting and option against the libraries' checks and the commands' parsers).
  `testdata/viewer/settings.json` is the server's settings description for the shipped
  files, which the form's Node tests read; `tests/test_viewer_fixture.py` checks that it
  equals the server's answer.
- Areas of tiles and the world (`tests/test_area_tiles.py`, `tests/test_world_plan.py`,
  `tests/test_world_run.py`, helpers in `tests/world_fixture.py`, `tests/test_check_seams.py`):
  an area of `tiles` fetched and baked as exactly those tiles and its refusals; the plan on
  a synthetic outline (land, a minor island, an excluded and a kept country) written where
  the plan looks for it, so nothing is downloaded, and on synthetic releases: excluded
  country, open sea, files of tiles and cells, skipped tiles, a country, refused lines and
  codes, the split of a dense block, and every piece's computed download equal to what a
  fetch of it reads; the run: two neighbouring pieces equal to one bake of their tiles,
  stops during a step, a fetch and between pieces, a newer release in the catalogue, the
  disk check, a second run of one data folder, a deleted tile and tiles of a newer release
  baked again; `tools/check_seams.py` on two synthetic grid tiles holding a bridge cut at
  their border, passing, failing on a changed anchor or a cut end that does not meet, and
  open beside a missing tile.
- The licences of the libraries in `viewer/vendor/` are checked by a test like the Python
  ones.
- The viewer's modules are tested under Node without a browser (`viewer/*.test.mjs`: the
  reader, projection, tile merge, mesh building, terrain and its draping, segments,
  markings, water, green, walls, land use, infrastructure, the area, the base map, the
  form, folders, points and address parsing), and the screenshot tool's options and image
  checks (`viewer/tools/*.test.mjs`); the image checks decode small PNG files that
  `viewer/tools/testdata/make-pngs.mjs` builds in memory (one of them written with all five
  PNG row filters by its own encoder). A pytest test (`tests/test_views.py`) checks that
  every view's target lies in its area's box and, with fetched data, that its landmark id
  is in the data with that name.
- Tests that need fetched data are marked `realdata` and use the `raw_area` fixture, which
  skips them with a note naming the data when `data/raw/<area>/` is absent.
- A test reads the licence of every installed package and compares it with
  `licences.toml`; an unlisted package or a licence outside the allowed list fails it.
- A test checks the import direction between the three packages (`citybake_cli` →
  `citybake` → `citymap`).
- Our own math and the projection: each function of `citybake.ieeemath` against Python's
  `math` on seeded inputs over the range the bake uses it in, within 4 units in the last
  place; the SHA-256 of the result bits of 100 000 seeded inputs per function and of the
  forward and inverse projection, recorded in the tests, so that a run of `pytest` on
  another system checks the bits there too; the worked example of IOGP Guidance Note 7-2
  for method 9807; distances of 1 000 seeded pairs per test area against `geographiclib`;
  and a test (`tests/test_bake_math.py`) that reads the modules of the bake path (every
  module of `citybake`, and `areas`, `bake`, `join`, `raw_read`, `tile_bake`, `tile_set`,
  `terrain_bake` and `terrain_fetch` of `citybake_cli`) with `ast` and fails on any call of
  a library transcendental function, `hypot`, `dist`, `pow`, `np.power`, `np.dot`,
  `np.polyval`, `np.einsum` or a `**` with a non-integer exponent, naming the module and
  line.
- The same bytes on two systems: `tools/compare_bakes.py` compares the folders of two
  bakes of one area (SHA-256 of every file; the reports without `steps_seconds`,
  `total_seconds`, `memory` and `placement_error_m`) and prints the first differing line
  of the dumps of a city or terrain file that differs. The check of Tokyo on Linux
  against Windows is postponed; the pinned bits are the part that any system's `pytest`
  checks.
- Fetch and inspection are tested on small synthetic releases written by
  `tests/overture_fixture.py` in the bucket's layout, with the column types of the real
  schema for the columns the tool reads; `testdata/overture/catalog.json` stands for the
  release catalogue.
- Randomized tests use fixed seeds, with the standard `random` module or NumPy's generators.
- The measurements live in `experiments/` (`format-bench`, the city file candidates;
  `parallel-bench`, `reading-bench` and `tile-bench`), outside the product packages but
  under the same checks; each has a test in `pytest` (`format-bench` is on pytest's path,
  the others are loaded from their file).

## The native suite

- `cargo test --workspace --locked --release` (the native checks of `docs/native.md`) tests
  the native baker, its reader code and `devkit/`, the developer kit, with no Python: every
  input is generated by `devkit/` (synthetic releases, elevation tiles, areas, settings, the
  golden and damaged fixtures of `testdata/`), and the bake cases are checked against the
  outputs recorded from the native baker in `testdata/expected/`, SHA-256 per file and the
  reports without the run's own figures; `CITYBAKE_RECORD=1` records them again after an
  intended change, which then shows in the diff. Each case is also baked with four workers
  to the same files.
- `citybake-dev fixtures <folder>` writes the committed golden, damaged and reader fixtures
  and `testdata/viewer/settings.json`; a test finds them equal to the committed bytes.
- The two Node tests of the native program take their fixture from
  `citybake-dev fixture-demo`; `docs/native.md` gives how they run.
- `citybake-dev seams`, `compare`, `views` and `mask` are the native forms of the seams
  check, the comparison of two baked folders, the named views and the world land mask.
