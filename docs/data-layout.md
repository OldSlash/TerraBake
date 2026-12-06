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
  180° of longitude or more across, or edges that cross (Shapely's `is_valid` in degrees).
  No area is refused for its size: the size warning
  ([reports.md](reports.md#errors-and-reports)) says what it costs. The five test areas,
  Bangkok, Tokyo, Osaka, Kamikōchi and Boston, are each an `anchor` at their box's centre
  with a `size_m` of 10 × 10 km, and keep their box (for the terrain commands and the
  named views), so that their raw data of release `2026-11-18.0` stays valid (computed:
  their boxes measure 9 993 to 10 009 m through their centres, so the areas reach up to
  6.3 m past them).
- Raw data: `data/raw/<area>/<release>/<type>.parquet`, one file per type, as fetched:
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
  and box; `region`, the tile mode, tile edge, unit and margin the region was made from,
  per grid the strip (grid mode), the range of tiles, their rectangle widened by the margin
  in metres and its box; release, catalogue, source, time of fetch, tool, DuckDB and
  pyarrow versions, the retry settings; for the run its areas, seconds, bytes read,
  retries and the peak of Arrow's allocator during the remote reads; per type the rows,
  SHA-256, file size, and the run's time, bytes read, Arrow peak and Arrow size of the rows
  read (what they would take read whole). A manifest without `outline` and `region` is
  read with the area file's box as its `box`. Beside it: `plans/<type>.txt` (the row
  groups fetched from each file, the total and the bytes read), and `inspection.json` once
  inspected. `data/` is ignored by git.
- Tile sets. A point set of an area is the folder `data/baked/<area>/`:
  `tiles/<i>_<j>.city.parquet` per tile of the area (a city file with a `tile` object,
  `extent_m` its own square, one block), `tiles/<i>_<j>.sources.parquet` beside it, with
  `--ids` `tiles/<i>_<j>.ids.tsv` (`layer`, `index`, `id` per feature in file order, a cut
  line's id on each of its pieces, a merged polygon's smallest id), and `index.json`,
  `NOTICE.txt` and `report.json`. A tile of the area that holds no feature is written too,
  with no layer. Terrain tiles of the same area (`<i>_<j>.terrain.parquet`,
  `terrain.NOTICE.txt`, `terrain.report.json`) may lie in the same folder; the city bake
  never removes them.
- Grid strips. Grid tiles of every area lie in `data/baked/grid/<strip>/`
  (`<strip>` the strip's number, from −180 to 179): `<i>_<j>.city.parquet` with the same
  side files, one `index.json` and one `NOTICE.txt` per strip. A strip holds one release,
  one set of tile header settings, one layer list, one tile edge and one tool version; a
  tile baked again for another area has the same bytes. The report of a run is
  `data/baked/grid/<area>.report.json`, since a run may write into several strips.
- `index.json` of a set or strip: the fields common to every part (`mode`; `system`;
  `anchor` in point mode or `strip` in grid mode; `size_m`, the tile edge; `unit_m`) and one
  part per kind of tile. The `city` part holds the `release`, the tile header `settings`,
  the `layers`, the `tool` with its version, the largest building overhang `overhang_m` (and,
  only when the bake has the infrastructure layer, the largest infrastructure overhang
  `infrastructure_overhang_m`), and
  per tile (sorted by j, then i) its `i`, `j`, `file`, `bytes`, `sha256`, `features` per
  layer, `overhang_m` (and `infrastructure_overhang_m` under the same condition), its credit line `credit`, its `datasets` in the attribution table's
  order and its side file (`sources`: `file`, `bytes`, `sha256`). A point set's city part
  also holds the `area` (key and name), `margin_m`, `chunk`, `output` and the fetched `box`;
  a strip's holds `areas`, per area its name, fetched box, margin, chunk, output choice and
  tiles. The index is written with sorted keys, an indent of one and a final newline, and
  holds no time; each bake rewrites only the common fields and its own part.
- Side file of sources (`<i>_<j>.sources.parquet`): one row per feature of the tile, in file
  order (layers by code, then by index): `layer` (uint8, the layer code), `index` (uint32,
  the feature's index in its layer), `first_dataset` (string, the dataset of its first
  source; for a polygon merged in the tile, that of its input of smallest Overture id) and
  `datasets` (list of strings, every dataset its credited rows name, sorted). The datasets
  it names are exactly those the tile's credit line names; credits and the notice's counts
  can be recomputed from the side files alone. The side file exists because a city file
  holds neither ids nor sources, and a join from the tiles alone
  ([join.md](join.md)) must recompute the credits and their counts. Written by pyarrow
  with zstd; a few
  kilobytes per tile (an estimate).

- Baked files: `data/baked/` (ignored by git).
