# Terrain

The ground's heights come from elevation tiles, not from Overture, and go into terrain
files of their own beside the city files; the city bake does not read them. Terrain is a
separate, optional file and not a layer of the city file, because elevation comes under
other terms than the ODbL city file, and because a grid is large: a 10 × 10 km grid holds
8 MB of 16-bit heights at 5 m and 200 MB at 1 m (computed). The file itself is described in
[terrain-file.md](terrain-file.md).

Terrain is baked in the same tiles and system as the city: a terrain tile per city tile,
and from the tiles alone a joined terrain file. The terrain bake runs after the city bake:
it reads the anchors beyond the cut ends of the area's city files (`cut_anchors`;
`anchors` of `native/terrain/join.rs`: the cut point moved by the anchor's x and y, and its grid cell (I,
J), the point in units over the spacing in units rounded down, whose four grid points (I,
J), (I + 1, J), (I, J + 1), (I + 1, J + 1) surround it), from the city tiles
in the set or strip folder, or from the joined city file where the tiles are gone; without
either it stops before any write, naming the area and `terrabake bake`. Every anchor lies in
a baked city tile, so the fetch of the area's tiles holds its points, or, in a strip,
another area's terrain tile does; the terrain fetch reads no city file.

## Fetch

`terrabake fetch-terrain` (`native/elevation.rs`), settings in `terrain.toml`, retries by
`[retries]` of `fetch.toml`.

- **Tiles**: the terrain fetch and bake find the area's tiles themselves, by the city
  bake's rule and the `[tiles]` settings of `bake.toml` (`native/grid.rs`),
  and read of the city set only its anchors. A terrain tile covers its tile's closed square:
  (n / `cell_m` + 1)² points, 201 × 201 for 1 km at 5 m, both borders included, so a
  border's points are held by both tiles. `cell_m` must divide the tile edge; the fetch and
  the bake refuse otherwise before they read anything. A point lies at x = I · `cell_m`,
  y = J · `cell_m` from its whole indices from the system's origin, never the tile's corner
  plus an offset; from there every step is per point, so a point on a shared border gets
  the same bits in both tiles, from any chunk, area or system.
- **One provider per area**, the first of `terrain.toml`'s `[[providers]]` whose boxes hold
  the box of the area's fetched region (`fetch` of `native/elevation.rs`): GSI's elevation
  tiles for Japan (its extent rounded outward, 122–154° E, 20–46° N), Mapterhorn's for the
  rest of the world (−180 to 180°, −85.0511 to 85.0511°). The choice is data in the
  settings, not code. GSI's tiles are used in Japan because GSI's tile list puts its
  elevation tiles among the data usable with a credit only, and Mapterhorn's copies of GSI's
  data were made under an approval issued to Mapterhorn. Another national provider is one
  more entry.
- **Fetched region** (`region` of `native/elevation.rs`): per terrain tile the box in degrees
  of its border points at the grid spacing, taken through the inverse of the tile's system
  (`border` of `native/acquire.rs`), widened by the sampling margin of max(50 m, 3 · `cell_m`)
  (`margin_m`), since the grid's last points lie up to one spacing past the box and the
  bilinear sampling needs the pixel beyond them. The margin is turned into degrees by the
  metres per degree of longitude and of latitude at the box's middle latitude, from the
  WGS84 radii of curvature. The elevation tiles of each zoom are the union over the terrain
  tiles of the tiles that meet each widened box. The manifest names the tiles it covers
  (`area_tiles`: mode, tile edge, per grid its system, strip and tiles). `fetch-terrain`
  skips an area fetched the same day only when that fetch has the same mode and tile edge
  and names every tile the area now needs (`covers`), and fetches it again otherwise; so it
  does when a Mapterhorn fetch of the same day asked for a coarser zoom than the current
  settings give (worked out from the coverage its manifest records; a manifest without a
  recorded zoom is fetched again).
- **GSI**: 256 px PNG tiles of every level the settings list (DEM1A at zoom 17, DEM5A,
  DEM5B and DEM5C at 15, DEM10B at 14) over the region, addressed by layer, z, x and y in
  the settings' URL. A pixel is x = 2¹⁶R + 2⁸G + B: x · 0.01 m below 2²³, (x − 2²⁴) · 0.01 m
  above it, and no data at 2²³, the colour (128, 0, 0) (`native/terrain/decode.rs`). A 404 is
  recorded as absent: DEM1A is missing at Tokyo's palace and in all of Osaka, and DEM5A has
  holes.
- **Mapterhorn**: 512 px Terrarium tiles in lossless WebP, h = 256R + G + B/256 − 32768 m
  (`native/terrain/decode.rs`), asked at the zoom the provider's `zoom` sets by hand or,
  when it gives none, the zoom the fetch chooses (below). For each 404 the fetch asks the
  tile of the next coarser zoom that holds it (x and y halved), and the tiles of that zoom
  under the stored tiles that share an edge or a corner with the absent one, down to
  `min_zoom` (12); a 404 at `min_zoom` stops the area. A grid point of a stored tile within
  half a pixel of an absent one has a pixel in the absent tile, so it takes its height from
  the coarser zoom, whose four pixels around it the fetch now holds even where the two tiles
  lie under different coarser tiles; a fetch that stored the coarser tile under the absent
  tile only (as fetches did before) leaves such points without data. For an absent tile and
  each coarser zoom that is at most three tiles more (those under its eight neighbours); a
  synthetic fetch of a 3.6 km wide area with one absent zoom-15 tile stored one zoom-14 tile
  more. The version (`download_urls.json`) goes into the manifest.
- **Mapterhorn's zoom** (`choose` of `native/elevation.rs`): the provider
  gives `max_zoom`, the finest zoom it serves (16), and may give `zoom`. A `zoom` is used as
  it is, however fine the spacing. Without one the fetch takes the coarsest zoom from
  `min_zoom` to `max_zoom` whose pixel, 2π · 6 378 137 m · cos φ / (512 · 2^z), at the
  latitude φ of the region nearest the equator (`pixel_m`, `nearest_equator`; the cosine from
  `native/math.rs`, so the same on every system), is at most half of the larger of
  `grid.cell_m` and the finest resolution the coverage index lists over the region, and
  `max_zoom` where none is: a grid point is mixed from four pixels, so the pixel must be well
  within the spacing, and tiles finer than half a coarse source's own resolution hold
  nothing more. Where `max_zoom` is given the manifest also records the rule's zoom. The
  manifest holds `zoom`: the zoom asked for, whether it was set by hand, the rule's zoom; the
  fetch prints the same in one line per area.
- **Recommended spacing** (`recommendation`): per source of the fetch the larger of its
  resolution and the pixel of the provider's finest tiles for it (Mapterhorn: the sources of
  the coverage over the region, the pixel of `max_zoom`, or of `zoom` where `max_zoom` is
  not given; GSI: the levels of which at least one tile was stored, resolution from the table
  of elevation sources, the pixel of the level's zoom in 256 px tiles), and of those the
  finest, with its source. The recommended spacing is the smallest whole multiple of 0.5 m at
  or above it that divides the tile edge (`spacing_m`): 0.5, 1, 2, 2.5, 4, 5, 8,
  10, 12.5, 20, 25, 40, 50 m and so on for 1 000 m tiles. The manifest's `recommendation`
  holds the finest source, its resolution, the spacing for the tile edge fetched and every
  source's resolution and pixel, so that the check of a run can work the rounding out again
  for another tile edge (`recommendation` again, `native/panel/preview.rs`). The fetch prints it in one line per area.
- **Mapterhorn's coverage index** is a PMTiles archive of version 3, downloaded whole and
  read in memory by `native/elevation.rs`: the fixed header, root and leaf
  directories (plain or gzip) of variable-length integers, the tile ids along the Hilbert
  curve of each zoom after the tiles of all lower zooms (`tile_id`), and a binary search of
  each directory, at most four levels deep. Each zoom-12 tile over the region holds a JSON
  object of the sources that cover it; the manifest keeps, per zoom-12 tile, the source
  keys, and per source its name, producer, licence, resolution and website.
- **Requests**: the standard library's HTTP client, `[requests] at_a_time` at a time (4),
  each with a timeout of `timeout_s` (60 s), User-Agent `terrabake/<version>` and nothing
  else that identifies anyone; a timeout, a reset connection, HTTP 429 or 5xx is retried
  after the pauses of `[retries]` in `fetch.toml` (`type_retries` times); any other HTTP
  error stops the area.
- **Fetch output**: the tiles as received under `tiles/<level>/<z>/<x>/<y>.<png|webp>` and
  `manifest.json` (area, box, region, tiles covered, provider and version, date and time,
  tool, settings, every stored tile with its SHA-256, size, `ETag` and `Last-Modified`,
  every absent tile, the coverage, the zoom (Mapterhorn), the recommended spacing and the
  run's requests, seconds and retries), in
  `data/raw/<area>/terrain/<date>/` (the day of the fetch in UTC). Written into
  `.<date>.partial/` and renamed when complete; on any error the partial folder is removed.

## Bake

`terrabake bake-terrain`; `native/terrain/bake.rs` runs it, the modules beside it decode, sample,
name the sources and write the tiles. The crates
`png` and `image-webp` decode the elevation tiles; their licences are on the allowed list of
`licences.toml`.

- **The fetch** (`Fetch::open`): the newest terrain fetch (`latest` of `native/raw.rs`),
  every tile checked against its SHA-256 before anything is written (`verify` of
  `native/raw.rs`). The levels go
  finest first: GSI's in the settings' order, Mapterhorn's zooms from the highest. A tile is
  decoded to metres when a point needs it, and refused when its size in pixels is not the
  provider's.
- **Spacing finer than the data** (`finer_than_data`): per source that gave grid points,
  its resolution (the table of elevation sources, or Mapterhorn's coverage) and the pixel of
  the coarsest stored tile its points were sampled from (at the latitude of the fetched
  region nearest the equator). A source whose resolution or pixel is coarser than
  `grid.cell_m` gets one line on standard error, `terrabake: warning:`, with its points, and
  an entry in the report's `finer_than_data` (an empty list when there is none; the joined
  file's report holds the entries with its own counts). The entry says whether a fetch made
  now would ask for a finer zoom than the stored tiles hold and would give finer tiles than
  the source's own resolution (the line then names `terrabake fetch-terrain <area> --force`),
  and whether the settings set the zoom by hand (the line then names the rule's zoom); for
  Mapterhorn it also gives the zoom held, the zoom now and the rule's, and the rule that
  gives a point its source (the finest its zoom-12 tile lists, so where a fine source covers
  only part of such a tile the coarse part is not named). The warning never stops the bake
  and changes no file but the report.
- **Chunks** (`chunks` of `native/pipeline.rs`): the tiles go in the city bake's chunks
  (`[tiles] chunk`, 8 × 8 by default), one after the other, every grid point of a tile's
  square sampled on its own (`Reader::sample` of `native/terrain/sources.rs`).
- **Workers** (`TileWork` of `native/terrain/bake.rs`): `--workers` threads, 6 without the
  flag and at most one per processor, share the tiles of a chunk. First the anchor cells of
  all its tiles are sampled, and those the fetch does not cover answered from the strip's
  tiles one after another in the order of the tiles, for the sources they add are listed in
  that order; then each worker takes a tile at a time, samples it, encodes it with these
  answers and writes it. A worker holds one tile's points and one compressor. The results are
  joined in the order of the tiles, so that no byte of a tile, a notice or `set.json` and no
  figure of the report but its times and its memory depends on the workers, and a stop names
  the same elevation tile. Six and not more, for each adds a compressor and the tiles it is
  reading. Measured on this machine, 10 × 10 km at 5 m, median of three: Bangkok 57 MB and
  2.1 s with six workers against 25 MB and 9.0 s with one (one run), Tokyo 83 MB and 2.7 s
  against 50 MB and 13.1 s.
- **Sampling** (`native/terrain/sample.rs`): a point goes back to longitude and
  latitude by the inverse transverse Mercator of the system, then to global Web Mercator
  pixels at a level's zoom by gx = (λ + 180) / 360 · 2^z · size − ½ and
  gy = (½ − atanh(sin φ) / 2π) · 2^z · size − ½, the latitude clipped to ±85.0511°, so that
  pixel (i, j) has its centre at (i, j) (`pixel`, on our own math, `native/math.rs`). Its height is the bilinear mix of the four pixel centres around it
  (`Level::sample`). A point takes the first level whose four pixels all hold data; one no
  level covers gets height 0 and source 0. Heights are rounded to the unit
  (`[grid] height_unit_m`, 0.1 m), halves away from zero. Per level only the elevation tiles
  the points read are decoded, when a point first reads them, and the last 32 decoded are
  kept, across chunks, in one store for all workers (`Store`), so the elevation tiles held at
  once grow neither with the area nor with the workers but for the few a worker is reading
  (`Near`). A tile that several workers ask for at once is decoded once. A tile the fetch neither stored nor
  recorded as absent stops the bake before any write (`NotCovered`), naming the level, the
  first such tile in (x, y) order among those the chunk's open points read, and
  `terrabake fetch-terrain <area> --force`, at a level the fetch asks over its whole region:
  every GSI level and Mapterhorn's finest zoom. At a coarser Mapterhorn zoom, which the fetch
  asks only under and beside an absent tile, such a tile holds no data and the next level
  answers the point. The native baker applies the same levels (`strict` levels of
  `native/terrain/sample.rs`).
- **Anchor points** (`Reader::cell`): per chunk the four grid points of every
  anchor of its city tiles are sampled once, from their whole indices, as grid points are
  (the same function of the same point, so an anchor's points equal those of the terrain
  tile holding them), and written into the terrain tile beside the city tile in the order
  of its `cut_anchors`: `anchor_cells` (I and J per anchor), `anchor_heights` and
  `anchor_sources` (four each, as `heights` and `sources` hold them); a tile whose city tile
  holds no anchor holds none of the three. In a strip, the points of an anchor the fetch
  does not cover are taken, with their sources, from the terrain tile of the strip that
  holds them (another area's, `Held`, which reads a tile when a cell first asks for it and
  keeps every tile it read for the bake); a source the fetch does not list comes with the
  header entry that tile gives it. Where no terrain tile holds them (that area's terrain is
  not baked), the four points are written as not baked, source −1 and height 0. An anchor
  never stops the bake, because a neighbour without terrain, or with a source this fetch
  lacks, is no reason to bake nothing. Not baked needs a mark of its own: source 0 is a point
  the provider has no data for, drawn at 0 m (Kobe has 9 anchors over its port with source
  0). As its last step, a terrain bake in a strip brings up to date every other terrain
  tile that no longer answers its city tile's anchors (the city bake of a neighbour
  completed that tile's seams) or holds an anchor in a tile this bake wrote, whose points it
  takes again (`anchor_changes`): an anchor keeps the points
  the header holds unless they lie in a tile of this bake or are not baked, a source only
  new points use is added after the others with `points` 0, and only its footer is written
  again; a source added that way joins the terrain part of the grid's `set.json`. Points not baked are thus
  filled in by the terrain bake of the area holding them, whichever area is baked first.
  The report counts the anchor points (`points.around_anchors`), the anchor cells without
  terrain (`anchor_cells_without_terrain`) and the other areas' tiles rewritten
  (`tiles_brought_up_to_date`); the log names the tiles without terrain.
- **The city bake's last step in a strip**: after the seams, the terrain tile beside every
  city tile the bake wrote or rewrote, where the strip holds one that no longer answers that
  city tile's anchors, gets its header written again by the same rule
  (`answer_city_tiles`), the new anchors' points from the strip's terrain tiles or as not
  baked; it goes through the partial folder with the city tiles, and when one lists a source
  the grid's terrain part lacks, that source (with its credit line from the tile's header)
  joins the part's `sources` and the grid's `terrain.NOTICE.txt` is written again, reading no
  other terrain tile (`sources_after_headers`). A city bake of a neighbour without
  terrain thus leaves no terrain tile that the viewer refuses. A point set's city bake
  leaves its terrain tiles alone: its own terrain bake follows it.
- **In the strip**: the terrain bake takes an anchor's points from the strip's terrain
  tile that holds them, writes an anchor no tile holds as not baked and counts it, brings
  other areas' terrain tiles up to date as its last step, and the city bake answers the
  strip's terrain tiles, all by the rules above (header rewrites keep every byte before the
  footer, as `codec::rewrite_header` writes it). The bake goes through the tiles in the
  bake's chunks and lists the sources the fetch lacks that copied points name in the order
  the chunk's anchors name them; it stops with a whole message (no city files, a strip's
  tiles made otherwise, a tile the fetch did not ask for, the tile named), clips the
  latitude past 85.0511°, and gives its `finer_than_data` entries and warning lines. Of the
  strip's terrain tiles it did not write, the bake reads only the footer
  (`codec::file_header_at`), the whole tile only when it writes its header again.
- **Shared borders**: a point on a border two tiles share has the same bits in both, since
  every tile samples it from its whole indices (`Fetch::frac`); the bake compares no border
  rows, and the report counts the pairs of neighbouring tiles of the set, east and north
  (`borders_compared`).
- **Sources and credits per tile**: a tile lists the sources of its own points and of its
  anchor points; a source only anchor points use is listed with `points` 0 and credited.
  GSI's points take their level's source; a level no point of the tile took is left out.
  Mapterhorn's tiles do not say which source gave a pixel, and neither does the coverage
  index, so each point takes the finest source the coverage index lists for its zoom-12 tile
  (the smallest `resolution`, ties by key; `Fetch::open`), and a tile credits
  every source listed for the zoom-12 tiles of its points, as Mapterhorn credits its own
  tiles (Copernicus GLO-30 is listed everywhere as the world's filler). A height whose
  zoom-12 tile lists no source cannot be credited and counts as no data: height 0, source 0,
  counted with the points without data (`points.without_data` in the report). Credit, licence, kind, datum and
  the page each wording follows come from `resources/terrain_sources.toml` (keys may
  end in `*` for a source split into parts, `table_entry`). A source missing from it never
  stops the bake and its points are kept: it is credited from the provider's own listing
  (`source` of `native/terrain/sources.rs`; Mapterhorn's coverage index: name, producer, licence, resolution; its
  kind taken as bare earth, its datum as not stated), after the table's sources, and the
  notice says the table has no entry for it. The table holds GSI's levels, the USGS's 3DEP
  sources, the Environment Agency's LIDAR terrain model of England (`ukengland`), Copernicus
  GLO-30 and Portugal's LiDAR models (`pt`, credited as CC BY 4.0 itself asks, since the
  listing gives no wording; Mapterhorn's attribution list names 151 sources).
  The table's `read` is the date its pages were read; an entry read later gives its own
  `read`, which a notice prints beside the entry's page. The attribution is the sources'
  credits in the table's order, each once (`credits` of `native/terrain/sources.rs`). Nothing in a tile's header
  depends on the area (`tile_header`).
- **Outputs of a set**: `<i>_<j>.terrain.parquet` beside the city tiles
  (`data/baked/<area>/tiles/` in point mode, `data/baked/grid/<strip>/` in grid mode),
  written into `.terrain.partial/` and moved into place when the bake ends; the
  `terrain` part of `set.json` (the point set's, or the grid's one: provider, version and
  fetch date, cell, height unit, settings, tool, the sources used and their attribution; no
  tile is listed), written with the common fields checked (another mode, anchor, tile edge
  or unit stops the bake, naming the field, and nothing is written) and the city part kept;
  `terrain.NOTICE.txt` and `terrain.report.json`. The terrain tiles of a set are the terrain
  files of its folder, and a tile's i and j are its file name. A point set's notice is
  beside its `set.json` and lists every source of the tiles with licence, credit, kind,
  datum, points each counted once and further duties, the points without data, provider,
  version and fetch date, mode, system and tile edge, the area's box, tool, settings and
  where the tool's source is. The report (tiles, chunks, points per source, per level and
  without data counted once, lowest and highest height, elevation tiles decoded per level
  and held at most at once, bytes of the tiles, borders compared, step times, settings) is
  in the set folder in point mode and in the strip folder in grid mode; in grid mode its
  point counts cover the area's own tiles. A point is counted once by the first present
  tile holding it, taking tiles by i, then j, highest first. The points per level and the elevation
  tiles decoded are counted chunk by chunk over the chunk's rectangle: tile by tile, and the
  points of the rectangle that no tile holds sampled for these figures alone (`Counts`).
- **Grid**: the terrain tiles of every strip are shared by every area baked into them, and
  one `terrain.NOTICE.txt` in `data/baked/grid/` serves them all. It lists every source of
  the terrain part of the grid's `set.json` with its licence, credit, kind and datum, the
  provider, version and fetch date, the tile edge, the cell and how the files were made, and
  no point, area or tile count; it is written from that part alone, reading no tile. A bake
  whose provider, provider version, fetch date, spacing, height unit, settings or tool
  version differ from the grid's terrain part stops, naming the field and the folder, and
  writes nothing (`check_identity`), so the grid's terrain
  tiles come from one fetch date and one provider version. The part's `sources` is a union:
  a bake adds the sources of its tiles, and a city bake that rewrites the header of a
  terrain tile listing a source the part lacks adds that source too. The same grid tile from
  two areas has the same bytes.

## Joined terrain file

`terrabake join`, or the bake with `[output] join`; `native/terrain/join.rs`.
From the baked tiles alone, one grid over the smallest rectangle of whole tiles holding the
area's tiles (the joined city file's `extent_m`) in the set's system, blocks of
`[grid] block_m` of `terrain.toml` (a whole multiple of the tile edge, else refused) counted
from the origin, `tile_grid` in the header. Each point comes from the tiles holding it,
which must agree; a point no tile holds gets height 0 and source 0 and is counted apart.

- **Anchor points**: it holds the anchor points of the joined city file's `cut_anchors`, in
  that order, each anchor's four points from a terrain tile holding an anchor in the same
  cell, else (the bake's join after `keep_tiles = false` removed the city tiles, so the
  terrain tiles hold none) sampled from the fetch as grid points are, or as not baked
  (source −1) where the fetch does not cover them either; `terrabake join` of a set has its
  city tiles, and writes a joined anchor no terrain tile holds as not baked, never stopping.
  A cell's points from baked terrain come before those not baked, and of two tiles' baked
  points for one cell the first tile's are kept, in either baker. A cell a tile holds as not
  baked is written as not baked, not sampled.
- **Sources** are those the tiles and the anchor points list, in the table's order; counts
  and credits recomputed.
- **Outputs**: `<area>.terrain.parquet`, `<area>.terrain.NOTICE.txt` and
  `<area>.terrain.report.json`; with `keep_tiles = false` the bake then removes the set's
  terrain tiles, notice, report and the terrain part of `set.json`;
  the grid's terrain tiles are shared by every area and stay. Joining across strips is
  refused. A point join takes every terrain file of the set's folder; a grid join takes the
  terrain tiles of the area's outline (from its area file, else the outline its latest fetch
  recorded) with the tile edge of the grid's `set.json`, and stops, naming the tile, when
  one is missing.
- **Two passes** over the tiles in (j, i) order: the first checks every tile (its own
  place and the system), takes its sources in order of first appearance and compares every point it
  shares with a tile read before against the edges kept of those tiles (the north row of
  each tile of the row before, the east column of each tile of its own row), naming the
  first point that differs in the tile's row-major order; the second fills the joined grid
  one row of blocks at a time from the tiles that touch it and writes each block
  (`native/codec.rs`), summing the counts row by row. Held at once: one row of blocks
  and the edges kept (estimate for a 100 km wide set with blocks of 2 km at 5 m:
  400 × 20 001 points, about 140 MB, against the whole grid).
