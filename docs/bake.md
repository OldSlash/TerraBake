# The bake

`citybake bake` reads, `citybake.pipeline.bake_chunk` transforms one chunk of tiles,
`citymap` encodes each tile; the library reads no file. Every bake works by tiles; one file
of an area exists only as the join of its tiles ([join.md](join.md)). So every area has one
bake path whose memory per chunk does not grow with the area; a bake of one file beside the
tiles would differ from them at the area's edge (heights set with and without the network
beyond it, polygons simplified whole or per tile). The steps of one feature are in
[geometry.md](geometry.md), the rules of each layer in [bake-layers.md](bake-layers.md), how
tiles cut and place features in [tiles.md](tiles.md).

## Layers and tiles

- **Layer registry** (`citybake.layers.LAYERS`). A layer module declares `NAME`, `CODE`,
  `RAW_TYPE`, `COLUMNS` (the raw columns it reads), `DROP_REASONS` and
  `bake(raw, projection, settings, timer) -> LayerOutput`; a module reading several raw types
  declares `RAW_TYPES` and `COLUMNS_BY_TYPE` too (`raw_types`, `columns_of`). The pipeline,
  the input checks, `--layers` and the report iterate over the registry: a new layer is a
  new module and one entry there, not an edit to shared code. With no `--layers`, every
  layer is baked, the infrastructure layer only when the settings choose types
  (`default_layers`). Its columns in the city file are declared in
  `citymap.schema.LAYER_COLUMNS` and in `viewer/reader.js`.
- **The area and its tiles**: the outline comes from the area file (`--areas-dir`, `areas/`
  by default), else from the outline the fetch recorded in its manifest, else from the
  fetched box. Every tile that meets the outline is baked whole, by the rules of `tile-grid`
  ([tiles.md](tiles.md)): in point mode the tiles of the anchor (`[tiles] size_m`, 1 000 m by
  default), in grid mode the tiles of each strip of 1° the outline reaches
  (`citybake_cli.areas.area_tiles`). No feature is cut at the outline, and the layers give
  whole features without clipping them to the area: a tile's content depends on its square,
  the fetch and the settings alone.
- **Checks before reading**: the input checks of the manifest; the fetched box must hold
  the area's tiles widened by `[tiles] margin_m`, else the bake stops naming the area and
  saying to fetch it again with `--force`; a point set's `set.json` that holds a terrain
  part for another mode, anchor, tile edge or unit stops it, naming the field; in grid mode
  the grid's `set.json` with another tile edge or unit stops it, naming both, and strips that
  hold city tiles with no `set.json` stop it, saying to bake into an empty folder. Another
  release, other tile header settings or another tool version than the grid's tiles hold stop
  nothing: the tiles baked replace those of their squares. Grid tiles of every area share one
  folder per strip, and a tile baked from the same release, settings and tool version as the
  tile of that square already there is the same from every area but for its seams: a
  difference is a fault to find, not to hide (see Output). Then the size warning
  ([reports.md](reports.md)).

## Chunks

- **Chunks** (`citybake_cli.warning.area_chunks`, `chunks_of`, `runs`): on each axis the
  range of the area's tiles (per strip in grid mode) is split into the fewest runs of at most
  `[tiles] chunk` tiles (8 by default), longer runs first and differing by at most one tile;
  a chunk is a run of columns by a run of rows and holds the area's tiles in it, and a run
  of columns by a run of rows that holds none of them is no chunk. Computed: a 10 × 10 km
  area at 1 km tiles gives four chunks of 5 × 5 tiles, an area of 100 × 100 km 169 chunks.
  Fewer and squarer chunks read less network (computed: a 4 km area as one chunk reads
  100 km² of network, as four chunks counted from the origin 256 km²). Chunks are taken one
  after the other, strips from west to east, rows of chunks from south to north, each row
  from west to east.
- **Chunks in parallel** (`citybake bake --workers N`, default 1): with N above 1 a pool of
  N `spawn` processes (the start method of every system, so that Windows and Linux behave
  alike) bakes the chunks, handed out in baking order: each worker reads its chunk, bakes
  it and encodes its tiles (`citybake_cli.tile_bake.work_chunk`); the main process takes the
  results in baking order (a result that arrives early waits), writes the tiles and keeps
  the books, so the report, `set.json` and notice are those of one process. What a chunk gives
  for the report crosses the process boundary as data: each layer's figures of a subset of
  its features are a top-level function and the per-feature arrays it reads
  (`citybake.layers.base.Figures`), not a closure. A failure in a worker stops the pool,
  names the chunk and leaves the set as it was. Each worker holds one chunk, so the memory
  is about N chunk peaks, and N is chosen per run for that reason; the report gives
  `workers` and every worker's peaks under `memory`, and each chunk entry its worker's.
  Measured on this machine with `experiments/parallel-bench/`: the 100 × 100 km Bangkok
  set's chunks in 394.7 s by one process, 206.6 s by 2, 116.3 s by 4 and 68.2 s by 8
  (5.8 times faster), every tile and side file the same; each worker peaked at 0.9 to
  1.2 GB working set.
- **Memory figures**: the reports always give the process's memory as the operating system
  counts it ([reports.md](reports.md)); Python's allocations are traced only with
  `--trace-memory`, since the tracer slowed Tokyo's bake from 37.8 to 131.5 s (measured on
  this machine) and sees Python's allocator only. It is a flag rather than a setting because
  `bake.toml` goes into the notice and `set.json`.
- **What a chunk reads** (`citybake_cli.raw_read.read_region`): segments whose `bbox`
  overlaps the chunk's tiles widened by the margin, every other type whose `bbox` overlaps
  the chunk's tiles (each rectangle widened by 10 m, `READ_PAD_M`, and taken in degrees as
  the fetch takes its region: its outline at points at most 100 m apart through the inverse
  projection, `region_box`). Only the heights need the network beyond the tiles; reading
  buildings over the margin would read about three times the buildings for nothing (196
  against 64 km² for an 8 × 8 chunk, computed). Row groups whose `bbox` statistics miss the
  box are skipped; the others are read one at a time and each row's own box is tested as
  its group is read, so that one whole group (at most 16 384 rows) is held besides the rows
  kept; then the rows are sorted by Overture id, so that the order of the raw file never
  matters. The bake gives every row read the last chunk in baking order whose read box (the
  tiles' box, or for segments the box widened by the margin, all computed before the first
  chunk) the row's box overlaps, by the same four comparisons (`last_readers`).
- **Bookkeeping between chunks**: raw features are accounted by their 64-bit key over the
  chunks, so that a feature read by several chunks counts once and medians and percentiles
  cover the whole set. What a chunk gives for the report waits only as long as a later chunk
  reads the same rows. A raw row's outcome (key, code, labels, tallies) waits until its last
  reading chunk is baked, merged with the same key's entries of the chunks between by the
  rule of the report (the smallest code; the earlier entry on a tie), and is then added to
  the layer's totals (counts per outcome, per label, per tally) and released. A whole
  feature's figures come from the first chunk that writes it; its key waits in the same way,
  so that a later chunk writing it too does not count its figures again. The per-feature
  values behind medians and percentiles and the listed steep ramps are appended to files in
  the partial folder (`figures/`, one file per leaf of a layer's figure tree: doubles, or one
  JSON line per entry; `citybake_cli.figure_store.FigureStore`) as each chunk gives them, and
  read back one leaf at a time when the report is finished, every value as given and in the
  order given. After each chunk the report gives the raw rows and whole features still
  waiting (`waiting_rows`, `waiting_features`, in the chunk's `memory`); both are 0 after the
  last chunk.
- **Heights per chunk**: the segment layer sets the heights of every segment the chunk read,
  on that whole network, before any cut; a segment in two chunks is set in both, and gets
  the same heights in both, since a height depends only on the network within twice
  `[heights] reach_m` and the bake refuses a margin below that (the checks of the margin,
  the tile sizes, the grid tiles of two areas and every shared border measure it). One pass
  over the whole area would grow with the area, and heights stored per segment would not
  make the grid tiles of two areas equal. A segment whose box lies more than 1 m outside the
  chunk's tiles belongs to the network only and is not finished. The rules are in
  [bake-layers.md](bake-layers.md).

## Steps

- **Order of steps** (the read, then `citybake.pipeline.STEP_ORDER`), each timed over the
  whole set: read, decode, densify long edges, project, place span boundaries (segments),
  set heights (segments), filter by metric rules (a building's area in projected metres on the whole
  footprint), repair (polygons), then finished whole: simplify, round, clean, validate, wind
  (lines simplified, rounded and cleaned whole; polygons repaired and rounded at full
  detail, unsimplified; buildings finished); cut (the tile rules of `citybake.tiles`: lines
  cut at every border, polygons clipped, merged and simplified in each tile with its border
  kept, buildings and points to the tile owning their box centre or point, each tile's
  features sorted by the Morton code of their box centre from the tile's corner, then id,
  then distance); the seams of the chunk; encode; and after the last chunk the seams of the
  set (`seams_after`).
- **Blocks**: a tile file holds one block (index 0, `block_min` [i, j], `blocks_x` 1); the
  block edge `[format] block_m` is the joined file's. Measured on files re-encoded with
  their coordinates and blocks moved to the box's centre (a one-file layout, kept as the
  reason for the joined file's default): a 10 km area spans six columns of 2 km blocks
  instead of five, +1.8 % (Osaka) to +10.1 % (Kamikōchi) in size from the extra row groups;
  2.5 km blocks gave −2.3 to −20.8 %, 5 km −8.1 to −55.4 %.

## Output

- **Outputs**: every tile is encoded and written, with its side file of sources and with
  `--ids` its id file, into a partial folder (`data/baked/.<area>.partial/`, grid
  `data/baked/grid/.<area>.partial/`). In point mode, when every chunk is done the city part
  of `set.json` is removed, the set's previous city files (city tiles, their side and id
  files, `NOTICE.txt`, `report.json`) are removed, the new ones moved in, and then the common
  fields and the city part of `set.json` written, last, through a temporary file and a
  rename; so a bake stopped while its files move leaves a set without a city part, which the
  join and the viewer refuse. Terrain files and the terrain part stay, but for the terrain
  tiles of a strip whose anchors the bake's last step brought up to date (the city bake's last
  step in a strip, [terrain.md](terrain.md)). In grid mode the new tiles replace those of
  their squares in the strip folders; the release and the datasets the bake credits join
  the city part of the grid's `set.json`, and the grid's one `NOTICE.txt` is written from
  that part alone, without reading a tile, so that no order of bakes changes a byte
  ([reports.md](reports.md)). A tile baked from another release, other tile header settings
  or another tool version than the tile of its square already in the strip replaces it. A
  tile baked from the same release, settings and tool version as the held tile must have the
  same bytes but for its seams (the same bytes before the footer and the same header but for
  `cut_anchors` and `anchorless_rows`, once the seams of both are complete), or the bake
  stops before moving anything, naming the tile and both SHA-256. What may differ is the
  price of tiles of different releases lying side by side: a road or outline of a newer
  release may not meet the older tile's across their border, and the seams step completes
  anchors only where the lines still meet. A failure removes the partial folder and leaves
  the set or strips as they were.
- **Seams**: each chunk returns the pieces of its tiles with a cut end off the ground
  (`citybake.tiles.seams.Piece`, a few numbers each, kept by the main process until the
  last chunk) and writes its tiles with the anchors of the lines through its own tiles.
  After the last chunk (`SetBake.complete_seams`, the report's step `seams_after`) all
  pieces are resolved together; in grid mode the strip's tiles of other bakes that those
  lines enter are read too (their segment layer only), one after another while a line
  leaves the pieces read off the ground into a tile the strip holds (`_load_others`), and
  only the lines through this bake's tiles are resolved, the other cut ends of those tiles
  kept. A tile whose `cut_anchors` or `anchorless_rows` change gets only its footer written
  again (`citymap.writer.rewrite_header`: the header's value replaced in the footer's
  key-value metadata, its length written again, the bytes before the footer kept), which
  gives the bytes of the tile written whole with that header; the report's sizes follow. A tile of another bake goes through the partial folder with its new
  header and replaces the strip's when the bake is placed. So a tile's bytes depend only on
  the tiles of the output folder, not on the chunks, the margin, the workers or the order of
  the bakes. The anchors come from the line all those tiles hold for these reasons:
  - a chunk knows exact heights only on its tiles and 200 m around them; anchors from its
    own network made Tokyo's tiles differ between one chunk and four (43 tiles, 140 cut
    ends);
  - a limit on the distance kept a tile reproducible but left its worst errors (Tokyo 39.5 m
    at 5 km);
  - a list beside the tiles would leave a tile unable to draw itself, and anchors from the
    tiles a reader has loaded would change a deck as neighbours load;
  - on a model of the seams, a tile alone met its set's bases within 1.0 mm in the six
    areas.

  Measured on this machine: Tokyo's 43 tiles that differed between one chunk and four had the
  same bytes before their footer, and rewriting the 100 footers in place and hashing them
  took 0.36 s and 0.34 s.
- **Tile header**: `citybake.tiles.tile_header`: the unit, the tile edge as `block_m`, the
  grid's `system`, `extent_m` the tile's own square, `box` the box in degrees of its corners,
  `block_min`, `blocks_x`, `tile`, the release, `ODbL-1.0`, the credit line built from the
  tile's own features, the tool, and as `settings` every setting but `[tiles]` and
  `[output]` (`BakeSettings.header_dict`): the margin, the chunk size, the output choice and
  the layers baked are in the point set's `set.json` and the report only, so that they cannot change a
  tile's bytes. No `area`: a grid tile is the same whichever area it was baked for.

## Large grids

A grid of many pieces is baked by `citybake world run`, in steps that are each one grid bake
of a list of tiles over the piece's one fetch; a tile is baked again by a plan of `--tiles`,
from the same or a newer release ([world.md](world.md)). The seams of a whole grid folder
are checked with

```
python tools/check_seams.py <grid folder> [--json <path>]
```

which reads only the line layers of each tile, strip by strip, row after row, and exits 1
when a cut end does not meet its neighbour's or a stored anchor differs from the one the
lines give ([world.md](world.md#the-seams-check)).
