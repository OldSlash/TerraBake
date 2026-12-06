# The terrain file

- The terrain file (`openspec/specs/terrain-file-format/spec.md`): one Parquet file
  `<area>.terrain.parquet` beside the city file, holding no map features. The header is
  one JSON object under the key `cityterrain` (`format` `cityterrain`, `format_version`
  0) with the city file's `system` and `extent_m`, so a reader matches the two by those
  fields alone, and `box`, the box its tiles were fetched for; `cell_m`, `first_point`,
  `points_x`, `points_y` (point (i, j) at i · `cell_m`, j · `cell_m` from the system's
  origin, from (⌊west / cell⌋, ⌊south / cell⌋) of the extent to the first point on or
  beyond its east and north edges: 2 001 × 2 001 points for a 10 km area at 5 m),
  `height_unit_m`, `block_m` (a whole multiple of `cell_m`), `block_min` and `blocks_x`
  (blocks of points counted from the origin, as the city file's blocks, so a 2 km terrain
  block and a 2 km city block cover the same ground; the outer ones narrower); `sources`
  (key, name,
  producer, kind `bare-earth` or `surface`, resolution, vertical datum, licence, credit,
  point count), `attribution`, `provider`, `tool`, `settings` and `row_groups` (byte
  range and CRC-32 per block). One row and one row group per square block of points, in
  block order: `block`, `heights` (32-bit integers in height units, south row first, west
  to east; the first value absolute, the first of each later row the difference from the
  first of the row before, every other value the difference from its west neighbour) and
  `sources` (8-bit: 0 for a point no source covered, whose height is then 0, else the
  position in `sources` plus one). zstd at level 19, PLAIN encoding, like the city file.
  The terrain file uses the city file's envelope (Parquet, a JSON header in the key-value
  metadata, a CRC-32 per row group) because the footer checks and both readers' Parquet
  and zstd libraries are already there and tested against damage: `citymap.terrain`
  checks and rebuilds the footer with `citymap.footer` as `read_city` does and raises
  `CityFileError` for any damage.
  The canonical dump prints the header as the city file's does and, per block, its
  points across and up, the smallest, largest and summed height, the CRC-32 of its
  decoded heights as little-endian 32-bit integers and its points per source.
- A terrain tile file (`<i>_<j>.terrain.parquet` beside the city tile of the same tile)
  is a terrain file of one tile: its header holds `system` as the set's city tiles hold
  it, a `tile` object (`mode`, `strip` in grid mode only, `size_m`, `i`, `j`; no corner, as
  a terrain file has no coordinate unit) and `extent_m` the tile's square; `cell_m` must
  divide the tile edge n, `first_point` is (i · n / `cell_m`, j · n / `cell_m`) and the grid
  holds n / `cell_m` + 1 points a side, both borders included, so a border's points are held
  by both tiles that share it. It holds one block, number 0, with every point: `block_m` the
  tile edge, `blocks_x` 1, `block_min` the tile's (i, j). Its `box` is the box of the
  tile's four corners and it has no `area`, so a grid tile has the same bytes from any area;
  its `sources` and `attribution` are those of its own points and of its anchor points (a
  source only these use listed with `points` 0). Where its city tile's `cut_anchors` holds
  an anchor (a distance of 0 or more), it holds per such anchor, in that order,
  `anchor_cells` (two integers: the I and J of the grid point (I, J), the anchor's x and y
  in metres over `cell_m` rounded down), `anchor_heights` and `anchor_sources` (four each,
  in height units and as `sources` rows hold them, for the points (I, J), (I + 1, J), (I,
  J + 1) and (I + 1, J + 1)), equal to those grid points of the terrain tile that holds
  them; else none of the three. An anchor where no terrain is baked holds the source −1 and
  the height 0 for its four points (`citymap.terrain.NOT_BAKED`; −1 for some points only is
  refused) and reads as no anchor beyond; source 0 stays a point the provider has no data
  for, at 0 m.
  Four points, not one height, are stored so that a tile read alone takes the same height
  at the anchor as a loaded neighbour's grid gives by the same bilinear rule. The cells let
  a reader of the tile pair tell which anchors the terrain tile answers, and catch a
  terrain tile older than its city tile. Both readers refuse some but not all of
  the three, lists of different lengths or of a length that is not a multiple of four, cells
  not two per anchor, a source above the number of the header's sources and a point of
  source 0 whose height is not 0. A joined terrain file holds them for the anchors of its
  joined city file. Both readers refuse a tile
  whose mode, strip, spacing, first point, points, extent or block fields do not fit its
  tile. A reader matches a terrain tile to a city tile by `system` and the five `tile`
  fields. A joined terrain file is an area's terrain file over the joined city file's
  `extent_m`, with the set's `tile_grid` and no `tile`.
