# The world plan and run

`terrabake world plan` and `terrabake world run` (`native/world.rs`) bake grid tiles of
large parts of the world, up to all of its land, into one grid folder. The raw data of a
whole release does not fit on the disk beside the output, and a run of days must survive a
stop, so the tiles are grouped into pieces that are fetched, baked and cleared one at a
time, and each piece is baked in steps placed in the grid as they are done.

## Sizes

- **Tile**: a grid tile of `world.toml` `[tiles] size_m` (4 000 m). It is what is chosen and
  what is baked again. The plan bakes in grid mode with that edge whatever `[tiles]` of the
  bake settings says.
- **Cell**: `[cells] size_deg` (0.25°, about 28 km at the equator). Only a coarse step of
  the land rule and of `--cells`; a cell stands for every tile that meets it.
- **Piece**: a group of tiles fetched and cleared at once, whose download is at most
  `[pieces] download_gb`.
- **Step**: `[run] chunks_per_step` chunks of the bake (`[tiles] chunk` of the bake
  settings) of one piece, baked as one grid bake of a list of tiles and placed in the grid
  when done. A run stopped loses at most one step.

## Offline panel preset

The native panel ships `viewer/world-land.bin`, generated from the three
Natural Earth 5.1.2 layers listed below. To rebuild it from a directory
containing the unmodified GeoJSON files, run
`terrabake-dev mask PATH` from the repository root.
The generator verifies input digests, intersects land and island cells with
the configured coast margin and removes cells meeting excluded countries
unless they also meet an included country. The bitmap is fixed at build time.
Rebuild it after changing the preset. See [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/)
and the [regional API](native.md#interactive-world-api).

## The plan

`terrabake world plan <name>` writes `data/world/plans/<name>/` and fetches no map data.

- **Cells.** By default every cell of the world whose box, widened by `[cells]
  coast_margin_deg` (0.05°, because the outline is coarse at the coast), meets the land or
  the minor islands of the outline, unless the land it meets lies wholly in the excluded
  countries (`[land] exclude`: Antarctica, Syria, Iran). A cell holding land of another
  country as well is taken whole. A cell is left out when an excluded country covers its
  widened box, or when the land in that box less the excluded countries has no area at all;
  the countries enter that difference as the outline gives them, not merged beforehand,
  because a union over their whole extent puts their points on a grid (2^-22° with
  Antarctica among them) and moves the coast and the edge at the pole they share with the
  land, which leaves slivers of land (the bake case `plan-exclusions`: land round the pole
  whose coast an excluded country shares, and a second country on a stretch of it). The
  outline is Natural Earth 5.1.2's `ne_10m_land`,
  `ne_10m_minor_islands` and `ne_10m_admin_0_countries`, downloaded once into
  `data/world/natural-earth-5.1.2/` with a manifest of their SHA-256; a country is named
  by its `ADM0_A3` property, because `ISO_A3` is `-99` for France, Norway and 20 other
  entries of version 5.1.2 (read on the file). The outline only chooses cells; nothing of
  it enters a baked file, so it adds no credit.
- **Choosing.** `--box W,S,E,N` (repeatable) keeps the land cells of the default rule that
  share area with a box. `--country CODE` (repeatable) keeps the cells whose widened box
  meets the outline of that country; the excluded countries do not apply to it, and an
  unknown code stops the command, naming it, before anything is written. `--cells FILE` and
  `--tiles FILE` add exactly the cells or tiles listed, land or not. Any of these four turns
  the default rule off. `--skip-tiles FILE` removes the tiles it lists from any choice.
- **Files of lines.** A tile file holds per line `strip i j` as in the tile file names, or
  `longitude latitude` for the tile of the strip of that longitude holding the point. A
  cell file holds the `longitude latitude` of a cell's south-west corner, which must lie on
  the cell grid. `#` starts a comment. A line of neither form stops the command, naming the
  file, the line number and the line.
- **Tiles.** Per strip, the tiles that meet the union of the strip's cells
  (`native/grid.rs`); a cell never crosses a strip's meridians.
- **The release.** `--release ID`, else the newest the catalogue names. The plan writes
  `catalog.json` naming it, and every fetch of the run takes the plan's release, so a
  release that appears during a run of days is not taken.
- **The footers.** The cold estimate includes every serialized footer of the ten types
  and the selected row groups. It is an upper bound of what a run downloads: a fetch of the
  run takes only the types its bake settings need ([fetch.md](fetch.md)) and finds the
  footers the plan read in the cache. A run's fetch has no collections beside the plan's own
  `catalog.json`, so it goes through every footer of its types, those in the cache without a
  download. Remote plans and fetches recheck object identity. They
  can reuse verified metadata in `data/world/source-footers/` across pieces. The
  `transfer` report counts footer body bytes, group body bytes and cache hits.
  The figures measured below were taken with all ten types fetched and without metadata
  reuse. See the [transfer measurements](
  reports/game-map-data.md) for cache lifetime, suffix reads and retry accounting.
- **Pieces.** The tiles are put in blocks of `[pieces] block_deg` (10°) by the longitude and
  latitude of their centre. A block whose download is over the limit is halved along its
  longer side (at its middle whole degree), down to `smallest_deg` (1°); a block of that
  size still over the limit is kept and named in the summary. A piece's download is that
  of one fetch of its tiles: the footers once and its row groups.
- **Written.** `areas/<piece>.toml` (the piece as an area of `tiles`, [data-layout.md](
  data-layout.md)), `plan.json` (release, choice, `world.toml` as it was, the pieces with
  their block, tiles and download), `catalog.json`, `bake.toml` (the bake settings given
  with `--settings`, copied), and `summary.txt`, which the command also prints: release,
  tiles and km², cells, outline used, pieces and the download per piece and in total, and
  the output size as an estimate from `[estimate]`. An existing plan is made again only
  with `--force`. Everything is written into a partial folder renamed at the end.

## The run

`terrabake world run <name>` goes through the plan's pieces in their order.

- **Done tiles.** Resume verifies the tile's release, grid, settings, tool version,
  row groups, source rows and any requested [extra fields](game-map-data.md).
  The marker in `done/<piece>` is written only after every tile of the piece passed
  that check, and names the release. A piece whose marker names the plan's release
  counts as done: no tile of it is read or written, and the run goes on with the next
  piece. Only incomplete tiles of the other pieces are scheduled for repair. A tile
  damaged or deleted after its piece was marked is found by `--recheck` or by a
  publication, not by the next start; a full check of every tile at each start would
  cost about 5 minutes for Japan (below).
- **`--recheck`.** Checks the tiles of marked pieces as those of the others, removes the
  marker of a piece holding a tile that is not done and works on that piece as on one
  without a marker; a marker whose piece passes stays as it was. Changed bake settings
  in the plan's `bake.toml` reach marked pieces only through `--recheck` or `--again`:
  `terrabake world run <name> --recheck`.
- **A piece.** Its done tiles are read; with tiles left, the disk of `data/world/raw/` is
  checked (free space at least the piece's download times `[run] raw_per_download`, plus
  `keep_free_gb`, else the run stops before fetching, naming both figures); the piece is
  fetched into `data/world/raw/<piece>/<release>/` unless a complete fetch of the release
  is there (a stopped fetch leaves only a partial folder, whose finished types the next fetch
  takes over, [fetch.md](fetch.md));
  then its missing tiles are baked step by step: the piece's tiles in the bake's chunks,
  `chunks_per_step` chunks a step, each step a grid bake
  of an area of the step's missing tiles, whose report goes to
  `<grid>/<piece>-s<step>.report.json`. When every tile is done, `data/world/raw/<piece>/`
  is removed (unless `--keep-raw`) and the marker written. The run removes no other file.
- **One run per data folder.** A run holds `data/world/run.lock` through the system's file
  lock for as long as its process lives, since two runs would share the raw folder and the
  fetch's work folder; a second run of the same data folder stops, saying so. The lock goes
  with the process however it ends, so a run killed and started again is not held up. Trials
  beside a run go into another `--data-dir`.
- **Options.** `--pieces N` stops after N pieces with work; `--workers N` is the bake's, and
  the threads of each piece's fetch. Without it the bakes take `[run] workers` of the plan's
  copy of the bake settings, 4 when it is left out, at most one per processor, and the fetch
  one thread; another number changes no byte of a tile and makes no tile count as baked with
  other settings. The run prints no size warning ([reports.md](reports.md));
  `--baked-dir` is the grid's folder, `data/world/baked/` by default (the grid there takes
  only tiles of the plan's edge).
- **Stopped and started again.** A run stopped in a step loses that step; one stopped in a
  fetch goes on from the types the fetch had finished. The seams step of every bake completes the anchors of the
  cut ends against the tiles already in the grid, in any order, so the finished grid is the
  same file by file as that of a run never stopped.
- **Baking tiles again.** A plan of chosen tiles (`--tiles`), from another release
  (`--release`), run into a grid that holds them, bakes them again: the grid replaces each,
  and records the release in its `set.json`. Tiles the grid holds from the plan's own
  release, settings and tool version count as done (as does every tile of a piece with its
  marker); `--again` bakes every tile of the plan
  anyway, after clearing the plan's markers (a run with `--again` stopped and started again
  with it bakes its tiles from the start), and the bake stops if one comes out with other
  bytes than the tile it replaces. A tile of a newer release
  beside older ones may not meet their lines across the border; the seams step completes
  anchors only where the lines still meet.

## The seams check

`terrabake-dev seams <grid folder>` checks every border two tiles of a strip share: a cut
end of a line in one tile meets a cut end of the same line at the same point in the
neighbour, and the anchors stored in both headers (`cut_anchors`, `anchorless_rows`) equal
those the lines of the strip's tiles give joined (`native/lines.rs`). It
covers the layers `segments`, `water_lines` and `walls`, reading only those layers and the
piece columns, tile row after tile row: a meeting point is checked once every tile touching
it is read, and a line's pieces are resolved and dropped once no cut end of theirs waits on
an unread tile, so a strip is never held whole. A border whose neighbour is missing is
counted as open, not as failing; an anchor that differs on a line with a cut end beside a
missing tile is counted apart (`anchors_open`), since the line may go on in that tile.
Borders between strips are not checked: strips are separate systems and no line is joined
across them. It prints per strip and in all the tiles, the borders checked, open and
failing, the cut ends checked and at open borders, those off the ground and their anchors
equal or differing, and every failure with both tiles, the layer, the line key, the point
and the stored and computed values; it exits 1 on a failure, 2 for a folder without the
grid's `set.json`.

## Measured

On this machine (24 logical processors, 31 GB of memory), release 2026-11-18.0.

- **The world's plan** (default rule, shipped settings): 269 025 cells, 9 622 086 tiles of
  4 km, 153 953 376 km² of tiles, 399 pieces (none over 15 GB; 0.88 to 14.33 GB, median
  1.72 GB), 1 152.67 GB to download of which 345.5 GB are footers; made in 862 s. Of the
  pieces, 9 south of 60° S hold 292 tiles: cells where the land outline and the country
  outline of Antarctica differ by a sliver.
- **Boston** (4 080 km², 255 tiles, 4 pieces): the computed download, 5.07 GB, is what the
  fetches read; a piece's fetch takes about 2 minutes, most of it the 866 MB of footers, so
  a small piece costs its footers. Baking with 8 workers and chunk 8: 98 s; with 2 workers:
  141 s at chunk 4, 170 s at chunk 2. Chunks of 2, 4 and 8 tiles and 1 or 4 chunks a step
  give the same bytes. Peak per worker: 2.85 GB at chunk 8, 1.62 GB at chunk 4, 1.09 GB at
  chunk 2; the parent process about 5 GB. Output 11.7 KB per km² of city tiles.
- **Chunk and step**: with 4 km tiles the plan's bake settings take `[tiles] chunk = 4`,
  and `chunks_per_step = 12` gives every worker a chunk in a step.

## Japan

`terrabake world plan japan --country JPN` and `terrabake world run japan --workers 6`, 4 km
tiles, chunk 4, 12 chunks a step, release 2026-11-18.0, on this machine.

- **Plan**: 1 082 cells, 45 436 tiles, 726 976 km² of tiles, 9 pieces of 210 to 23 208
  tiles; 21.87 GB to download, of which 7.79 GB footers; the largest piece 9.91 GB. Made in
  66 s with the footers read from the bucket.
- **Run**: 2 h 29 min in all, stopped once during a fetch and once during a step and
  started again each time; 22.02 GB downloaded (the computed 21.87 GB and a piece fetched
  again after the stop). Fetching took most of the time, at about 3 MB/s for the large
  piece's buildings; baking took 2 462 s of the step reports. The largest piece's raw data
  was 13.9 GB on disk; every raw folder was removed at the piece's end.
- **Memory**: a worker's chunk at most 4.13 GB resident; the run's process up to 21.7 GB
  while its fetch ordered the large piece's 43 million buildings, and 0.8 to 2.9 GB in the
  steps of a process that had not fetched.
- **Output**: 45 436 tiles in 26 strips, none without a feature; 2.22 GB of city tiles,
  0.33 GB of side files, 2.59 GB in the grid folder: 48.9 KB a tile, 3.06 KB per km².
- **Read back**: every tile read with the reader, its side file and its credit line: no
  failure; `set.json` and the notice list the release and the six datasets the tiles name.
- **A full check of the tiles**: reading a 4 km tile of the grid in full with the reader
  took 13.08 ms on a first pass and 6.73 ms on a second, over 400 tiles chosen at random of
  the 45 436; at the second rate a check of every tile takes 306 s (computed), the cost a
  start would pay without the markers, and that of `--recheck` of the whole plan (estimate).
- **Seams** (the seams check, measured with its earlier script, after Japan was baked again
  with the seam fix): 87 295 borders, 7 154 open, 1 586 302 cut ends checked, 60 345 off the
  ground with their anchors equal, no failure.
