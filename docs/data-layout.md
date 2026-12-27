# Data on disk

- Areas: `areas/<name>.toml` with a `name` and the area's outline in one of three forms.
  `anchor` (longitude, latitude) with `size_m` (width, height in metres): the rectangle of
  that size centred on the anchor, in the anchor's transverse Mercator. `polygon`
  (longitude, latitude pairs, edges straight in degrees, a closing point optional), with
  an optional `anchor`: point mode counts the tiles from the anchor and refuses a polygon
  without one, naming the area and `anchor`; grid mode does not need it. A `box` alone
  (west, south, east, north in WGS84 degrees): the anchor is the box's centre and the size
  the box's width along the anchor's parallel and its height along its meridian, rounded
  to whole metres. A file may hold a box beside the other forms; an anchor must then lie in
  it. The area's box (`Area.box`, used by the terrain commands and the named views) is the
  file's box, or else the box of the outline in degrees; a polygon area's size is the
  smallest rectangle centred on its anchor, in whole metres, that holds the polygon. The
  outline of a rectangle is its edges at points at most 100 m apart taken through the
  inverse projection, so that projected again it gives the rectangle to the unit. Refused
  before any network access, naming the area: a box that is empty, inverted or out of
  range; a size not above 0; an anchor out of range or outside the file's box; `size_m`
  beside a polygon; a polygon with fewer than three distinct points, a point out of range,
  180° of longitude or more across, or edges that cross or touch (the validity of
  `native/planar.rs`, in degrees).
  For grid mode a file may instead give `tiles`, a list of `[strip, i, j]` grid tiles
  (`tiles = [[139, 0, 0], [139, 1, 0]]`): the area's tiles are exactly those, at the tile
  edge of the bake settings, and the fetch region and the bake take them as they take the
  tiles of an outline. Such a file holds nothing but `name` and `tiles`; its box is the
  strips' longitudes from pole to pole (no fetch takes it) and its area the tiles' count
  times the edge squared. Refused, naming the area and `tiles`: point mode, `anchor`,
  `size_m`, `polygon` or `box` beside it, an empty list, an entry that is not three whole
  numbers, a strip outside −180 to 179, and a tile given twice. The world plan writes its
  pieces in this form ([world.md](world.md)). No area is refused for its size: the size warning
  ([reports.md](reports.md#errors-and-reports)) says what it costs. The five test areas,
  Bangkok, Tokyo, Osaka, Kamikōchi and Boston, are each an `anchor` at their box's centre
  with a `size_m` of 10 × 10 km, and keep their box (for the terrain commands and the
  named views), so that their raw data of release `2026-11-18.0` stays valid (computed:
  their boxes measure 9 993 to 10 009 m through their centres, so the areas reach up to
  6.3 m past them).
- Raw data: `data/raw/<area>/<release>/<type>.parquet`, one file per type, as fetched
  (`building`, `segment`, `water`, `land`, `land_cover`, `land_use` and `infrastructure`,
  and `place`, `connector` or `building_part` when asked for, [fetch.md](fetch.md)):
  every column of the release file, plus `geometry_wkb` (the geometry as plain WKB) and a
  JSON text copy `<column>_json` of each nested column the bake reads (`sources` for every
  type; `road_flags`, `rail_flags`, `level_rules`, `subclass_rules`, `width_rules`,
  `connectors` and `access_restrictions` for segments; `source_tags` for land use). A
  feature is fetched when its bounding box overlaps the box of the fetch region
  ([fetch.md](fetch.md)), so features crossing its edge are whole. Rows are ordered by the
  place key of their box centre, then by id, in row groups of at most 16 384 rows whose
  statistics give the minimum and maximum of `bbox.xmin`, `bbox.xmax`, `bbox.ymin` and
  `bbox.ymax`, so that a reader of part of the area skips the other row groups. A file
  ordered by id alone holds the same columns; a reader does not depend on the order.
- Next to them: `manifest.json`: area and name; `box`, the box fetched; `outline`, the
  area file's anchor (null for a polygon without one), size (null for a polygon), polygon
  and box, or for an area of tiles its `tiles` and box; `region`, the tile mode, tile edge, unit and margin the region was made from,
  per grid the strip (grid mode), the range of tiles, their rectangle widened by the margin
  in metres and its box; release, catalogue, source, time of fetch, tool and DuckDB
  versions, the settings of `fetch.toml` with their defaults; for the run its areas, seconds,
  bytes read, retries, the peak of Arrow's allocator during the remote reads and, after a
  broken fetch, `taken_over`, the names of the types it had finished; per type the
  rows, SHA-256, file size, `source_files` (the release's files `listed`, those whose footer
  was `read`, those `left_out` by the catalogue's boxes, and `all_read_because`, the reason
  when every footer was read without the boxes choosing, else null), and the run's time,
  bytes read, Arrow peak and Arrow size of the rows read (what they would take read whole). A manifest without `outline` and `region` is
  read with the area file's box as its `box`. Beside it: `plans/<type>.txt` (the
  numbers of `source_files` with the reason, the row groups fetched from each file, the total
  and the bytes read), and `inspection.json` once inspected (`types_not_fetched` names the
  optional types the fetch does not hold). `data/` is ignored by git.
- A fetch that broke leaves `data/raw/<area>/.<release>.partial/` with the types it finished
  (`<type>.parquet`, `plans/<type>.txt`) and `.fetch/` (`fetch.json`, what the fetch was for, and
  `<type>.json`, the manifest's entry of the type) for the next fetch to go on from
  ([fetch.md](fetch.md)). It is no fetch: no manifest is in it, and no command reads it but
  `terrabake fetch` and the fetch of a world run.
- Tile sets. A point set of an area is the folder `data/baked/<area>/`:
  `tiles/<i>_<j>.city.parquet` per tile of the area (a city file with a `tile` object,
  `extent_m` its own square, one block), `tiles/<i>_<j>.sources.parquet` beside it, with
  `--ids` `tiles/<i>_<j>.ids.tsv` (`layer`, `index`, `id` per feature in file order, a cut
  line's id on each of its pieces, a merged polygon's smallest id), and `set.json`,
  `NOTICE.txt` and `report.json`. A tile of the area that holds no feature is written too,
  with no layer. Terrain tiles of the same area (`<i>_<j>.terrain.parquet`,
  `terrain.NOTICE.txt`, `terrain.report.json`) may lie in the same folder; the city bake
  never removes them. The city files in `tiles/` define coverage; no file lists them.
- Grid strips. Grid tiles of every area lie in `data/baked/grid/<strip>/`
  (`<strip>` the strip's number, from −180 to 179): `<i>_<j>.city.parquet` with the same
  side files, and with terrain the strip's `terrain.report.json`. The tiles of the strips
  are the city files of their folders; no file lists them. `data/baked/grid/` holds one
  `set.json`, one `NOTICE.txt` and, with terrain, one `terrain.NOTICE.txt` for all strips; a
  strip holds no notice. Tiles of one strip may come from different releases, tile header settings or tool
  versions, each tile's header saying which, and a tile baked again replaces the old one;
  only the tile edge and the unit are the same everywhere, and a tile baked from the same
  release, settings and tool version as the tile of that square already in the folder has
  the same bytes but for its seams ([bake.md](bake.md)). The report of a run is
  `data/baked/grid/<area>.report.json`, since a run may write into several strips.
- `set.json` holds what does not grow with the number of tiles, and no tile, no area and no
  time. The fields common to every part: `mode`; `size_m`, the tile edge; `unit_m`; and, in
  point mode, `system` and `anchor` (the grid has one system per strip, which each tile's
  header gives). One part per kind of tile. A point set's `city` part holds the `release`,
  the tile header `settings`, the `layers`, the `tool` with its version, `margin_m`,
  `chunk`, `output` and the `datasets` credited; the grid's holds the `releases` and the
  `datasets` of its tiles. The `terrain` part, for a point set and for the grid, holds the
  `provider` (name, version, fetch date), `cell_m`, `height_unit_m`, the terrain
  `settings`, the `tool`, the `sources` used and their `attribution`. The city bake rewrites
  only the common fields and the city part, the terrain bake only the common fields and the
  terrain part. A point set is complete when its `set.json` has the city part: the bake
  removes the part before its files move and writes it last. The file is written with
  sorted keys, an indent of one and a final newline, through a temporary file and a
  rename. A bake compares the tile edge and the unit with it before reading any raw row.
- Side file of sources (`<i>_<j>.sources.parquet`): one row per feature of the tile, in file
  order (layers by code, then by index): `layer` (uint8, the layer code), `index` (uint32,
  the feature's index in its layer), `first_dataset` (string, the dataset of its first
  source; for a polygon merged in the tile, that of its input of smallest Overture id) and
  `datasets` (list of strings, every dataset its credited rows name, sorted). The datasets
  it names are exactly those the tile's credit line names; credits and the notice's counts
  can be recomputed from the side files alone. The side file exists because a city file
  holds neither ids nor sources, and a join from the tiles alone
  ([join.md](join.md)) must recompute the credits and their counts. Written with zstd; a few
  kilobytes per tile (an estimate).

- Baked files: `data/baked/` (ignored by git).
- The towns the bake panel finds by name: `data/towns/<source>/` (ignored by git), the source's two files and
  `manifest.json` ([bake-server.md](bake-server.md#towns)).
- The world: `data/world/` (ignored by git): `natural-earth-<version>/` (the outline that
  chooses cells, with a manifest), `footers/<release>/<type>-<hash>.json` (the scan of a
  type's footers in a release, `hash` the first 16 hexadecimal digits of the SHA-256 of
  the source's address; `footers` of `native/world.rs`), `plans/<name>/` (`plan.json`,
  `summary.txt`, `catalog.json`, `bake.toml`, `areas/<piece>.toml`, and a marker
  `done/<piece>` per finished piece), `raw/<piece>/<release>/` (a piece's fetch, removed
  when the piece is done), `run.lock` (held by a running run) and, by default, the grid in
  `baked/grid/` ([world.md](world.md)).
