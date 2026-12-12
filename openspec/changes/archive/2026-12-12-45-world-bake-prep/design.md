# Design

## Context

Grid mode gives every area the same tiles on strips of 1° of longitude, completes the
seams with a neighbour baked earlier by reading its tiles alone (so its raw data is not
needed again), and a tile's content depends on its square, the fetch and the settings
alone. `fetch` and `bake` take `--data-dir`, `--areas-dir`, `--baked-dir` and `--catalog`
(a file may name the release). A bake places its files only when all its chunks are done.

## Goals / Non-Goals

**Goals:** a plan of any set of tiles that can be read before anything is fetched; a run
that can be stopped and started again at tile granularity of the work done; baking tiles
again from any release; raw data never larger than one piece.

**Non-Goals:** the world run; speed work in the bake; terrain (it keeps its own rule of one
provider and date per grid); running pieces at once.

## Decisions

- **Three sizes.** The tile (4 km, a file) is what is chosen and baked again. The cell
  (0.25°, about 28 km) is only a coarse step in the default land rule and in `--cells`,
  and expands to the tiles that meet it. The piece (a group of tiles) is what is fetched
  and cleared at once, so that the raw data fits the disk. A step (a few chunks of a piece)
  is what is placed in the grid at once.
- **Tiles are listed, not outlined.** An area's `tiles` list is exact and needs no
  polygon with holes. A plan of tiles from a file and a plan of the land are the same kind
  of area, so the bake has one new input. A tile line is `strip i j` as in the file names,
  or `longitude latitude`, the tile holding that point; `#` starts a comment.
- **Land rule at cell precision.** A cell is taken when it holds land of the outline,
  widened by 0.05° because the outline is coarse, and not wholly in an excluded country. A
  cell shared with a neighbouring country is baked whole, a strip of the excluded side
  with it. Choosing tiles by hand removes the imprecision where it matters.
- **Natural Earth 5.1.2 for land, minor islands and countries** (public domain, the version
  the base map already uses). It only chooses cells; nothing of it enters a baked file, so
  it adds no credit. Reading Overture's own water and land instead needs the data the plan
  is meant to avoid fetching.
- **Pieces sized by download, from the footers.** The row groups a fetch of a region reads
  are known from the footers' box statistics, so a piece's download is computed. Blocks of
  10° × 10° are split in halves until under the limit, down to 1°. 15 GB a piece gives
  about 40 to 60 pieces and 35 to 50 GB of footers (estimates).
- **Tiles of 4,000 m.** Measured on disk for the same ground: Bangkok 96 × 96 km took
  315 MB at 1 km, 158 at 2 km, 114 at 4 km and 102 at 8 km; Kamikōchi 16 × 16 km 5.4, 1.8,
  0.69 and 0.33 MB. 4 km fits the world's land on 1 TB with room and keeps a dense tile
  near 1 MB (Tokyo's median 1.06 MB). It is a value in `world.toml`.
- **Steps, because the bake places files only at its end.** A piece is baked as a series of
  bakes of a few whole chunks each (`world.toml`'s chunks per step, enough for the workers),
  every one a normal grid bake of a list of tiles over the piece's one fetch. The seams
  step already completes anchors against tiles in the grid, in any order, so a stopped run
  leaves tiles that the next step completes. A step is minutes of work (an estimate the
  trial measures).
- **Done is read from the grid.** A tile is done when its file exists and its header names
  the plan's release, the current settings and tool version. No list of tiles is kept; a
  finished piece gets one marker file so that it is skipped without reading its tiles.
- **Baking again replaces.** A plan of chosen tiles, from the same or another release, bakes
  them and the grid replaces the old ones. The release is the plan's: the newest unless
  `--release` says. A tile beside older ones may not meet their lines across the border;
  the owner accepts it.
- **Its own data folder, `data/world/`.** The run removes raw data; it removes only a
  folder it made under `data/world/raw/`, never `data/raw/`.
- **Release fixed in the plan.** The plan writes a catalogue file naming it, and every fetch
  of the run takes that file, so a release that appears later is not taken by mistake.

## Risks / Trade-offs

- An old release may leave the bucket (how long releases are kept is not checked) → a plan
  names its release, and a run that cannot fetch it stops saying so; baking part of the map
  again then takes a newer release.
- A step's tiles are placed before the piece is done, so the grid is in between: some
  tiles of a piece present, the rest not → intended, and the run reports how many are left.
- Reading the header of every tile of a half-done piece at resume costs a read per tile
  (a footer each) → measured in the trial.
- The coarse outline can miss small islands → the plan's summary says which outline it used.
- High latitudes and the cells at 180° have never been baked → the trial takes one piece
  near each; what is not tried is listed.

## Open Questions

None that change what is built. Tile edge, excluded countries, the limit per piece and the
chunks per step are values in `world.toml`.
