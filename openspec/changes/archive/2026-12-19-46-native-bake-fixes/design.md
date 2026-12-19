# Design

## Context

See `proposal.md` for the problems. What shapes the approach:

- The native baker lives on the branch `feature/python-to-rust` only, so this change
  branches from it and is merged back into it.
- The Python baker stays in this change and is the reference. Where the reference already
  does the right thing, a fix is done when the native files have the reference's bytes;
  where both change (the world resume, the `[extras]` keys), both change together.
- The native baker writes Parquet through Arrow C++ and calls GEOS and DuckDB as separate
  library files. None of that changes here.
- Figures below were taken on this machine (Windows 11, rustc 1.99.1, release build of
  branch tip `a369625`, Overture release `2026-11-18.0`).

## Goals / Non-Goals

**Goals:**

- No native bake loses or changes an object the reference bakes, for the fixes listed.
- A native run can be stopped at any moment, by a kill as well, and started again.
- The native reader agrees with the format's readers on which files are good, and gives a
  game what it needs to draw decks across tile borders.
- The project's checks pass again on this branch.

**Non-Goals:**

- Equality with the reference in every case the review found; the proposal lists what is
  left.
- Speed. No fix is chosen for speed, and none is measured for it beyond what is said below.

## Decisions

### 1. The read box is the box of the border

`native/raw.rs` (the rows of a chunk) and `native/pipeline.rs` (the check that the fetch
covers the tiles and margin) take the box of the rectangle's border at steps of 100 m. The
function exists: `acquire::border`, which the native fetch already uses for its region; its
points are those of the reference's `ring_in_degrees`.

- Measured: with this change built, the chunk of the proposal has all 16 tiles and source
  tables byte-equal to the reference's (before: 6 tiles differ, 21 objects lost), and the
  point sets of Kamikōchi (100 tiles with identifiers) and Tokyo (100 tiles) stay
  byte-equal to the reference's.
- `Grid::bbox`, the corner box, stays where it writes the `box` of a header: the tiles
  above are byte-equal with it, so the reference's header box is the corner box.
- Not chosen: a wider read margin. The shortfall grows with the square of the chunk's
  width and with the tangent of the latitude (34.63 m at 60° for 32 km, computed), so no
  fixed margin bounds it.

### 2. No tile index

`write_tile_index` and its callers go from `native/pipeline.rs`; `discoverTiles` in
`viewer/folders.js` reads the listing only, and `tilesOfIndex` goes from `viewer/tiles.js`
with its tests.

- Read: `docs/reports/tokyo-startup-optimized.md` gives what the index saved for Tokyo: a
  file of 701 bytes instead of a listing of 20 200 bytes for 400 files. `docs/viewer.md`
  itself says to remove the index when tiles change by other means.
- Measured: every native bake run here wrote one file more than the reference
  (`tile-index.json`), the only difference of names between the two.
- Not chosen: having the reference write the index too. `44-no-tile-index` removed the
  index because a set must be right after any copy or partial bake; a second writer does
  not change that.

### 3. A terrain level is strict only where the fetch asks the whole region

A level of the native terrain fetch gets a flag: set for every GSI level and for
Mapterhorn's finest zoom. A tile the fetch does not list stops the bake only at a level
with the flag; elsewhere it counts as no data.

- Read: `open_fetch` in `src/citybake_cli/terrain_bake.py` gives the set of tiles asked
  for to every GSI level and to the finest Mapterhorn zoom only, with the reason in a
  comment; `sample_points` in `src/citybake/terrain.py` checks that set only when given.
- The trial change builds and the native tests pass. It was not run on data: none of the
  terrain fetches on this machine holds a stored tile beside an absent one at its finest
  zoom, so the task builds such a fetch as a fixture.

The flag alone would leave the native baker where the reference is: no stop, but no data
either for the grid points of a stored tile within half a pixel of an absent one, when the
two lie under different coarser tiles. So both fetches change as well: for an absent tile
they ask the next coarser zoom for the tile under it and for the tiles under the stored
tiles that share an edge or a corner with it, at every zoom down to `min_zoom`. The bake
then finds the four pixels around such a point at the coarser zoom.

- Read: `_fetch_mapterhorn` in `src/citybake_cli/terrain_fetch.py` and the native fetch in
  `native/elevation.rs` ask one coarser tile per absent tile; `sample_level` in
  `src/citybake/terrain.py` gives no data when any of a point's four pixels lies in a tile
  the level does not hold. At zoom 15 and 42° N a pixel of a 512-pixel tile is 1.77 m
  (computed from the length of the parallel), so the band is 0.9 m wide along the edge.
- Not chosen: taking the missing pixels of the finer zoom from the nearest stored pixel.
  It changes how every point is sampled; the fetch rule changes only what is stored.
- A fetch made before the change keeps its band; the levels and their order do not change,
  so a bake from it gives the bytes it gave.

### 4. Ground anchors as in the reference

Four pieces of the reference are written in the native baker, each checked by bytes:

- an anchor's four points taken from the strip's terrain tile that holds them when the
  fetch does not cover them (`HeldTerrain` in `src/citybake_cli/terrain_bake.py`), instead
  of "not baked";
- other areas' terrain tiles brought up to date as the terrain bake's last step
  (`refresh_other_tiles`);
- the terrain tiles of a strip brought up to date by a city bake (`answer_city_tiles` and
  `terrain_sources_after_headers` in `src/citybake_cli/tile_bake.py`);
- the joined terrain file sampling from the fetch the anchors no tile holds, and keeping
  the first of two tiles' points for one cell.

The second and third rewrite headers only, the bytes before a file's footer kept. The
native seam pass already rewrites a city file's header without encoding its data again;
terrain files get the same.

- Read: both sides, and `docs/native.md`, which tells the user to bake the terrain again
  after road cuts change, which is the gap.
- Not chosen: leaving it to a second terrain bake. The terrain bake requirements already
  say otherwise, and a strip shared by areas would depend on the order of the bakes.

### 5. Limits on native requests, without a new setting

When `s3_connect_s` or `s3_request_s` is 0 the native client connects within 30 s and
waits at most 120 s for the next data of a response. A positive setting keeps its meaning.
The wait limit is per read, not for the whole request.

- Read: `fetch.toml` says 0 is "the client's own"; the native client has none, so 0 was no
  limit. The reference rejects an unknown key of `fetch.toml`, so a new key would stop it.
  The 120 s is the value `world.toml` already uses for a request without an answer.
- Not chosen: a limit on the whole request. A row group is hundreds of megabytes and the
  time it takes depends on the line.
- The trial change builds and the native tests pass; a test with a server that stops
  answering is a task.

### 6. Staging under fixed names, behind a lock

A staging or work folder is named after what it stages (`.<name>.partial` beside the
destination) and its maker holds an exclusive lock on `.<name>.lock` while it works. Before
staging, a folder of that name is removed: holding the lock proves no live process owns it.
The world run's work folder is named the same way under the world folder, which
`run.lock` already guards. The places: `web.rs` (`staging`), `acquire.rs`, `world.rs`,
`world/regions.rs`, `pipeline.rs` (`Stage`), `publish.rs`.

- Read: the reference uses fixed names and removes them at its next start
  (`src/citybake_cli/fetch.py`, `terrain_fetch.py`); the native names are random, so
  nothing can tell a leftover from a live folder. The lock is `fs2`, already a dependency.
- Not chosen: removing folders by age. It guesses, and would remove the folder of a slow
  live run.
- The operating system drops the lock when the process ends, so a killed run leaves no
  lock held, only an empty lock file.

### 7. A marked piece is skipped

Both world runs skip a piece whose marker names the plan's release. `--recheck` checks
marked pieces as the others are checked and removes the marker of one that fails. A marker
is still written only after every tile of the piece passed the full check.

- Measured: reading a 4 km tile of the Japan grid in full takes 13.08 ms on a first pass
  and 6.73 ms on a second (the reference's reader over 400 tiles chosen at random of
  45 436): 306 s for Japan at every start, 18 h for the world plan's 9 622 086 tiles
  (estimate at the same rate). Read: `docs/reports/native-rust-fixes.md` gives the native
  check as 101.3 ms for 121 tiles of 1 km.
- Not chosen: keeping the check at every start (the cost above), or digests of every tile
  in the marker (a second record of what the tiles themselves hold).
- What is given up: a tile damaged after its piece was marked is found by `--recheck` or
  by a publication, not by the next start.

### 8. The native reader follows the reference reader

`decode` in `reader/src/codec.rs` and the selective path in `reader/src/select.rs` get the
checks of `src/citymap/reader.py` in its order, and stop failing on what it reads: a layer
code they do not know (skipped, or named `layer<code>` in a dump) and a layer without
columns it does not need. The fixtures are in the repository: `testdata/damaged` (33
files) and `testdata/golden` (18 city files with their dumps), run as tests of the reader
crate and of the native dump.

- Measured: `citybake-rs dump` decodes 23 of the 33 damaged files and fails on 2 of the 18
  golden ones; the 16 it reads give the golden dump byte for byte.
- A selective read checks the header and the layers it returns; the count of cut anchors
  is checked when the segments are among them.

### 9. Header facts on request, in the same interface version

Bit 31 of the layer mask of `wm_start` and its siblings asks for a block after the result
as it is today: the count and the integers of `cut_anchors`, the count and the integers of
`anchorless_rows`, the byte length and the UTF-8 JSON of the header. `MapReader.cs` gives
them as two integer arrays and a string.

- Read: `native-map-jobs` requires the reader to keep its result layout, and the project
  raises no version unasked. Without the bit the result is unchanged, so
  `wm_abi_version` stays 1. An older reader refuses the unknown bit, which a newer wrapper
  sees as a failed read.
- Not chosen: appending the block always (an unchanged caller gets bytes it does not
  expect), or a separate header call (a second job and a second read of the footer for
  every tile).

### 10. Edges along the same line

Where the two edges' cross product is 0, the native bake asks GEOS for the intersection of
the two edges and takes its first coordinate as the crossing, then the fraction along each
edge.

- Read: `src/citybake/heights.py` takes `shapely.intersection` of the two edges and its
  first coordinate; with the same GEOS the native point is the same. `native/network.rs`
  skips the pair.
- Not chosen: computing the shared stretch by hand. Which end GEOS gives first is its
  own, and another choice would move a vertex.

### 11. Settings in the header, the coordinate range, the `[extras]` keys

- The native header's settings are built field by field as `header_dict` in
  `src/citybake/settings.py` builds them, instead of copying the tables read.
- Before cutting, the native bake applies the reference's limit of 2^29 units
  (`check_coordinates` in `src/citybake/tiles/cut.py`).
- `EXTRAS` in `src/citybake/settings.py` gets the four keys with the texts of
  `native/panel_schema.json`; a bake with one of them on stops. Not chosen: taking the keys
  out of `bake.toml`, which is also the native baker's table of defaults (read:
  `native/lib.rs`). The native panel's schema in turn holds only those four keys of
  `[extras]` (read: `native/panel_schema.json`, which `native/panel/config.rs` gives out as
  it is), so the five others are added to it.

### 12. GEOS

No code changes. `licences.toml` and `THIRD-PARTY-NOTICES.md` name the native baker's use
of GEOS as the same separate library file with the same duties, the GEOS line of
`AGENTS.md` is reworded to match, and `tools/package-native.ps1` stops when the reader's
package holds a GEOS file.

### 13. How the change is checked

- Paired bakes by both bakers into folders of their own (nothing is baked over
  `data/baked/`): the five test areas in point mode and their strips in grid mode, compared
  with `native/tests/byte_parity.py` and `tools/compare_bakes.py`.
- New fixtures for what the test areas do not reach: a wide chunk across a strip's
  meridian, a terrain fetch with an edge at its finest zoom, anchors in a strip shared by
  two areas, a server that stops answering, a killed run.
- The picture: the fixes do not change a byte of the test areas' files, so only the
  viewer's way of finding tiles can change what is drawn; a set and a strip are opened and
  shot. If a byte of a test area's files does change, its views are shot and judged as the
  visual acceptance spec says.

## Risks / Trade-offs

- [The anchor work is the largest part and touches three native commands] → each of the
  four pieces has its own byte comparison against the reference, on a fixture and on the
  test areas' strips.
- [A marker is trusted] → written only after the full check; `--recheck`; publication
  checks every file it stages.
- [Removing the index adds a folder listing to the viewer's start: 20 200 bytes for
  Tokyo, read from the report] → accepted; it is what `main` does.
- [The 30 s and 120 s limits are chosen, not measured] → they are named in the comments of
  `fetch.toml`, and a positive setting overrides them.
- [The terrain fixes cannot be shown on fetched data here: no fetch on this machine has an
  edge at its finest zoom] → a synthetic provider and fetch, the comparison of the two
  bakers on them, and the terrain of the five test areas compared before and after.
- [A terrain fetch stores more tiles along an edge] → at most three coarser tiles more for
  an absent tile and each coarser zoom (the tiles under its eight neighbours); the fixture
  counts them.
- [Linux] → not built or run; recorded as postponed.

## Migration Plan

- Tile folders: a `tile-index.json` left by an earlier native bake is read by nothing and
  may be deleted.
- World plans: markers written before this change were written after the full check and
  stay valid.
- The reader: callers that do not set the new bit need no change.
- Terrain: a fetch made before this change is still read and gives the bytes it gave;
  `fetch-terrain --force` stores the coarser tiles along an edge, and the terrain baked
  from it differs along that edge.
- Rollback is the branch before the change's commit; no file format changes.
