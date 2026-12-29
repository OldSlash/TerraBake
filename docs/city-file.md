# The city file

- City file: a Parquet file with our schema, one per tile and one per joined area, that
  holds the features of every layer as rows in integer coordinates ready to draw, and in
  its own metadata the header that places them, credits their sources and gives the
  checksum of every row group. Any Parquet reader opens it; the readers of this project
  also check it against the format. Why it is Parquet and not a container of our own is
  measured in [the format report](reports/M1-format.md).
- The city file format (`openspec/specs/city-file-format/spec.md`): one Parquet file
  `<area>.city.parquet`, one row per feature of every layer, one row group per layer and
  block. Common columns `layer`, `block` (-1 for the whole-map block), `kind`, `x0`,
  `y0`, `part_sizes`, `part_roles`, `xs`, `ys` (lists relative to the first vertex);
  each layer may add its own columns, null in other layers' rows. Coordinates are
  integers in units counted from the origin of the file's coordinate system, the area's
  anchor, negative west and south of it; a reader takes them as they are and converts no
  vertex to another system. The header is one JSON object under the key `citymap` in the
  file's key-value metadata: place and units (`unit_m`, `block_m`; `system`, the
  coordinate system: `projection` `transverse-mercator` (EPSG method 9807), `ellipsoid`
  `WGS84`, `longitude_of_origin` and `latitude_of_origin` (the anchor), `scale_factor` 1,
  no false easting or northing; `extent_m`, the area in metres from the origin; `box`,
  the box the data was fetched for, in degrees; `block_min` and `blocks_x`, the block
  grid counted from the origin), provenance
  (`release`, `license`, `attribution`, `tool`, `settings`) and contents (`layers`,
  `row_groups` with each group's byte range and CRC-32). The format carries its own CRC-32
  per row group; the writer writes no Parquet page checksums. Written with zstd at level 19,
  PLAIN encoding, no dictionary, statistics per column chunk and no page index;
  defaults unit 0.1 m and block edge 2 km. Blocks are counted from the origin, not from the
  extent's corner, so that the blocks of an area's file and of its tiles line up; the block
  edge is a setting (`[format] block_m`), and what a 2 km block costs against larger ones is
  measured in [bake.md](bake.md).
- Writing (`native/codec.rs`): the file's columns are the nine common ones, then every
  column of its layers sorted by name, null in the rows of a layer without it (common types:
  `layer` int8, `block` int32, `kind` int16, `x0` and `y0` int32, `part_sizes`, `xs` and
  `ys` lists of int32, `part_roles` a list of int8). `city` takes every row of the file in
  file order (layers in code order, blocks in the file's order); each run of one layer and
  block becomes one row group, a block coming once per layer. The file is written into
  memory by the `parquet` crate's writer (`Writer` of `native/arrow_writer.rs`), and as each
  row group is flushed `Encoder::push` takes the CRC-32 of the bytes it added, from its
  first column chunk over the total stored size of its chunks. `city` adds `layers` and
  `settings.zstd_level` to the header, `Encoder::finish` adds `row_groups`, `format`,
  `format_version` and, where it is missing, `data_enhancement` false, and stores the header as JSON with sorted keys (`header` of
  `native/canonical.rs`). `verify_file` of `reader/src/select.rs` checks every stored
  group's range and CRC-32 against a file on disk. `rewrite_header` sets header fields of a
  written file and writes only the key-value pairs of its footer and the footer's length
  again (the pairs found in the footer without decoding the rest of it, every other byte
  kept), which gives the bytes of the file written whole with that header (the bake adds
  `cut_anchors` and `anchorless_rows` this way once its seams are complete, through
  `set_seams`).
- Reading (`reader/src/select.rs`): the magic bytes and footer length; the footer
  checked and rebuilt (`reader/src/codec.rs`, see
  [reports.md](reports.md#errors-and-reports)); the physical type of every known column; the header against the
  [limits of the format](../openspec/specs/city-file-format/spec.md) (header size, row
  groups, rows and list values per group, uncompressed size); every row group's range and
  CRC-32 against the header before it is decoded; then each row group decoded and checked
  (types, list consistency, piece columns, roles, the road graph's numbering, at most one
  elevation per terrain point), and `cut_anchors` and `anchorless_rows` against the segment
  layer when that layer is read whole. Any exception inside the read leaves it as
  `CityFileError`.
- Layers and their codes: 1 `buildings`, 2 `segments` (roads and rail), 3 `water_areas`,
  4 `water_lines`, 5 `green_areas` (kind 1 park, 2 grass, 3 forest), 6 `trees` (the trees
  the data maps one by one, one vertex each, kind 0), 7 `walls`
  (kind 1 wall, 2 retaining wall, 3 city wall, 4 cliff; lines, a wall mapped as an area as
  its rings' outlines; `height_dm` and `height_source` with the building layer's types; a
  cliff has height 0 and source 0, its height being the terrain's),
  8 `land_use` (polygons with holes, no column of its own; kinds 0 other, 1 residential,
  2 commercial, 3 industrial, 4 education, 5 medical, 6 religious, 7 cemetery, 8 sport,
  9 playground, 10 plaza, 11 parking, 12 construction, 13 garden, 14 transport,
  15 military, 16 entertainment, 17 agriculture, 18 shrub, 19 sand, 20 wetland, 21 rock,
  22 scree, 23 glacier),
  9 `road_points` (one vertex each; kinds 1 crossing, 2 stop, 3 give way, 4 what a bridge stands on, 5 a pylon of a bridge; column
  `marking`: 0 unknown, 1 none, 2 marked without a stated kind, 3 zebra, 4 ladder,
  5 lines, 6 dashes, 7 dots, 8 surface, 9 other), 10 `terrain_points` (one vertex each;
  kinds 0 other, 1 peak, 2 saddle, 3 volcano, 4 hill, 5 cliff, 6 cave entrance, 7 rock;
  column `zs`, a list of integers holding the elevation the data states in decimetres
  above sea level, or empty when it states none; both readers refuse a terrain point whose
  `zs` holds more than one value, naming the row group). In a file with a whole-map block
  every terrain point lies in it, whatever block holds its vertex, so that a reader finds
  all of them in one row group; a tile file holds them in its one block.
  11 `infrastructure` (points, lines and areas of Overture's infrastructure that no other
  layer takes, chosen per bake by type; the part roles say the geometry: 0 outer and 1 hole
  as in every layer, and in this layer only 2 line and 3 point; a row is one point (one part
  of one vertex), or lines (every part with two or more vertices), or rings; both readers
  refuse a row that mixes them, and a role 2 or 3 in any other layer, naming the row group;
  `height_dm`, the building layer's column, holds the height the data states, 0 when it
  states none; the dump writes `part line <n>` and `part point <n>`). Its `kind` is a class
  code from one table of 145 codes in which each code belongs to one type, a type's first
  code being its "other" (`native/classes.json`: 1 to 6 aerialway, 7 to 18
  airport, 19 to 44 barrier, 45 to 54 bridge, 55 to 58 communication, 59 and 60 emergency,
  61 to 64 manhole, 65 to 74 pedestrian, 75 and 76 pier, 77 to 92 power, 93 and 94 quay,
  95 to 97 recreation, 98 to 105 tower, 106 to 120 transit, 121 to 127 transportation,
  128 to 135 utility, 136 to 139 waste management, 140 to 145 water; for instance 3 cable car,
  48 bridge, 49 bridge support, 86 power line, 88 power tower, 116 platform); a reader
  returns a code the table does not hold as it is. Present only in a file baked with
  `[infrastructure] types` chosen. The
  header holds no grid of template trees; that grid is the viewer's. Height source
  codes, for buildings and walls: 0 unknown, 1 measured, 2 floors, 3 class default,
  4 fallback. A layer column is an
  integer, a boolean, or a list of integers (the segments' `spans` and `zs`, the terrain
  points' `zs`); the dump prints a list as its values in order, an empty one as the
  column's name alone. `zs` means a height above the ground per vertex in the segment
  layer and an elevation above sea level, one value or none, in the terrain point layer. Segments carry, besides class, subclass and
  spans (kinds 1 bridge, 2 tunnel, 3 order, 4 width, 5 indoor, 6 covered, 7 what a bridge
  is built as: 1 arch, 2 humpback, 3 beam, 4 truss, 5 suspension, 6 cable-stayed, 7 an arch of stone or from before 1860, 8 an arch of
  steel or concrete or from after 1920; a file
  without it says nothing of its bridges; 8 to 12 in a file with enhanced data, below), the height of
  every vertex in decimetres (`zs`, empty when every height is 0) and a one-way flag
  (`oneway`). With the road graph they also carry `node_vertex` and `node` (lists of
  integers, both or neither): the vertex of each node of the row, counted over its vertices
  as spans are and strictly increasing, and the node's number in the file, from 0 in the
  order the nodes first appear (rows in file order, nodes in stored order), so that one
  graph gives one set of numbers. Both readers refuse one column without the other, two lists
  of different lengths in a row, a node vertex outside the row or out of order, a negative
  number, and numbers that do not first appear as 0, 1, 2 and so on. The dump prints them as
  any list column. An edge is the stretch of a part between two consecutive nodes; a stretch
  from a node to a cut end goes on in the piece of the same key in the neighbouring tile.
  Across tiles, a node on a tile grid line is known by its x and y, which the bake keeps
  unique; not by its height, since the rows meeting at a node may hold it at different
  heights (a footway on the ground beside a deck's ramp, a portal). The viewer reads the
  columns, draws nothing from them and leaves them out when it merges tiles.
- Versions. The bake writes city files of version 1 (`CITY_VERSION` of `reader/src/lib.rs`), and both readers read version 0 too (`OLDEST_CITY_VERSION`,
  `OLDEST_VERSION` of `viewer/reader.js`). From 1 on the header says in `data_enhancement` whether the data are enhanced; those of a file of version 0
  never are. Rows and columns are else the same. Terrain files have version 0.
- Corrected data. A joined file whose data are enhanced ([bake-layers.md](bake-layers.md#corrections-of-the-whole-map)), and a tile of a set that
  `terrabake enhance` wrote, holds `data_enhancement: true` in its header, and what was corrected in lists of the column `spans`; a tile as it is baked and a
  file joined without the enhancement say false and hold none. No column is added, for each costs a city some 20 KB in the footer, which names it in
  every row group.
  - **Segments.** Everything else of a row stays as the data have it: the places, by which lines meet, the heights, and the spans of
    kinds 1 to 7, among them the width the data state (4). By these goes what must not change with a house or a tree beside the
    street: who goes on where lines meet, on whose deck a walk lies, how wide the ground is made level. Behind them stand spans of the
    corrections:

    | Kind | Value | Holds for |
    |---|---|---|
    | 8 beside | on which sides the deck goes on: 1 left, 2 right, and 4 or 8 more where a walk or rails lie there, a step above the carriageway | edges |
    | 9 width | the corrected width in decimetres, where it is not the one the data state | edges |
    | 10 shift | how far the stretch lies to the left of its place in the data, in centimetres, below 0 to the right | the vertices from first to last |
    | 11 east, 12 north | how far one vertex then lies east or north of there, in the same | the vertex first = last |

    Their first and last vertex count the vertices the line has once the long edges of its decks are divided: an edge with a bridge
    span, without a tunnel span, whose heights are not both 0, into round(length / 30 m) equal parts. The points between them are
    not in the file; a reader makes them, and so has their places and heights exactly. For kinds 8 and 9 a range from 0 to 0 is the whole
    line, and for kind 10 where the line has no other such span. Between two spans of kind 10 the shift goes over from the one to the other, evenly by
    the length of the way: so a road that lies 2 m aside at a junction and not at all 30 m on needs two spans. Before the first and behind the
    last there is none. A vertex goes square to the way from the vertex before it to the one behind it in its part, all in their places of the data; of a
    vertex in two stretches the later span counts, and kinds 11 and 12 are added after it. `road_room::corrected` of `glb/` and `drawnRoads` of
    `viewer/road-room.js` read them so. The bake reckons with whole centimetres, so nothing is lost in the file.
    A piece of a line in a tile counts its own vertices, with the points of its own divided edges. A reader that joins the pieces lays the spans of each along
    the way and reads them off again at the vertices of the whole line (`drawnOfPieces` of `viewer/road-room.js`).
  - **Buildings.** `height_dm` and `min_height_dm` hold the corrected top and foot. `spans` holds nothing for a building of which there is nothing to
    say, else a number, 1 for one that stands over a street or ends under a deck (foot 0) by a correction, 2 for a station over a
    street, 0 for any other, and then the mouths of passages in its walls, one after the other: the number of points n, the height of the foot over the
    ground and that of the mouth in decimetres, the class of the way (that of a railway plus 100, for the two tables have the same numbers), the way in
    as two integers in thousandths, then n times x and y in millimetres from the building's first vertex. The places lie 0.1 m
    before the wall.
  - **Trees.** A tree lies at its corrected place. `spans` holds nothing for one that was not moved, else two integers: how far east and north from there, in units, the
    place lies it is mapped at, from which its shape comes.

  Measured on this machine, against the same files without the enhancement: Bangkok +196 KB (4.2 %), Tokyo +241 (4.0), Osaka +253 (3.9), Kamikōchi
  +0.1 (0.0), Boston +138 (3.8), the five together 21.14 to 21.97 MB (3.9 %). The corrected widths take 1.06 of these, houses and mouths 0.36, trees 0.16,
  kind 8 0.06 and the shifts the rest; two numbers a vertex in place of a shift a stretch would have cost
  some 5 % more, and the points of divided edges 0.4.

  Both readers refuse a mouth that is not whole, a tree with another count than two numbers, and a span that ends before it begins; whether a
  span of kinds 8 to 12 ends inside its line is not checked. The dump prints `spans` of buildings and trees in such a file alone. The C interface of the
  reader gives the spans of the segments, the corrected heights and the places of trees, and not the lists of buildings and trees.
- Tile files (`openspec/specs/city-file-format/spec.md`): a city file holding one tile of
  the grid, with a `tile` object in its header: `mode` (`point`, the tiles of an area's
  anchor system, or `grid`, the tiles of a 1° longitude strip), `strip` (grid mode only:
  strip k, whose system has its origin at longitude k + 0.5° on the equator), `size_m`
  (the tile edge in metres, a whole number of units), `i`, `j` and `corner` (the tile's
  south-west corner in units, i and j times the edge, so that a reader places a tile
  without arithmetic). Coordinates are counted from the system's origin as in every city
  file: the south-west corner of tile (−2, 3) of 1 000 m is stored as (−20 000, 30 000) at
  0.1 m. A tile file holds one block, index 0, that is the tile (`block_m` the edge,
  `block_min` [i, j], `blocks_x` 1, `extent_m` the tile's square in metres) and no
  whole-map block; a building reaching past the tile is in block 0. The header holds
  nothing that depends on the area the tile was baked for: no `area`, and as `box` the box
  of the tile's four corners in degrees. Both readers refuse a mode other than `point` and `grid`, a grid tile without an integer
  strip, an edge that is not a whole number of units (`size_m` × (1 / `unit_m`), as the
  bake scales metres), a corner that is not i and j times the edge, and an `extent_m` other
  than the tile's square [i · n, j · n, (i + 1) · n, (j + 1) · n] for the edge n in metres,
  whatever features reach past it; the writer refuses the same headers. An edge of a water, green or land use polygon whose two ends lie on the
  same border line of its tile is the tile's border, not a shore or an outline; no column
  marks it.
- Ground anchors and `cut_anchors` (`openspec/specs/city-file-format/spec.md`): the ground
  anchors of a part of a road or rail line are its vertices at height 0, its tunnel mouths
  (a vertex between an edge in a tunnel span and one outside it), and its first and last
  vertex where the edge at it lies outside a tunnel span; a part with none of these has its
  first and last vertex as anchors. The anchors of a cut line are those of the line the
  tiles of the output folder hold: its pieces of one key joined at their cut points, a
  point the cut added between two pieces not a vertex of it, and a cut end off the ground at
  the edge of those tiles no end anchor. A file whose segment layer holds a cut end (code 1
  or 2) at a vertex whose height is not 0 holds the header field `cut_anchors`, a list of
  integers, three per such cut end, in the file order of the rows and within a row the start
  before the end: the distance in centimetres (halves away from zero) from the cut point to
  the nearest ground anchor of that line at or beyond the cut, along its stored vertices, and
  that anchor's x and y less the cut point's in units; −1, 0, 0 where the line holds no
  anchor at or beyond it (it leaves the baked tiles off the ground, or runs into a tunnel to
  its own end). A file holding rows of a line with no ground anchor but its first and last
  vertex (a line in a tunnel all the way), rows with a cut end and an end of their own,
  lists them in `anchorless_rows`, their numbers in ascending order; a reader takes the own
  ends of a listed row as anchors, and the cut ends of such a line hold its ends in their
  directions. A reader finds the cut end each triple belongs to from the cut codes and the
  heights alone. A file without such a cut end or row holds neither field and keeps its
  bytes, since a header field that is absent costs nothing. The rule belongs to the format
  because a game reading the files must take the same anchors as the viewer: without them a
  tile read alone, and the edge of the loaded tiles, drew decks dipping to the ground at the
  cut. The distance is in centimetres because decimetres left Kobe's steep decks 1.65 cm off
  the joined set. `anchorless_rows` is needed because a piece cannot tell alone whether the
  rest of its line touches the ground: without the list Boston's set kept 298 vertices up to
  8.4 m off the ground. Both readers and the writer refuse a `cut_anchors` that is not a list of integers,
  does not hold three integers per cut end, holds a distance below −1 or −1 with a point
  other than 0, 0, holds a different number of cut ends than the segment layer has off the
  ground, or is given in a file without one, and an `anchorless_rows` that is not a list of
  integers in ascending order without repeats or names a row the segment layer does not
  hold, one without a cut end or one cut at both ends. A file whose segment layer has cut
  ends off the ground and that holds neither field is accepted and read with those cut ends
  without an anchor beyond, so that files written without the fields stay readable; only a
  file holding a field is checked against its cut ends and rows. A read of other layers
  checks the fields' shape only. The dump prints them as any header list (`header
  cut_anchors.0 41997`, `header anchorless_rows.0 4`). A joined file holds both for the cut
  ends left at the set's border, each with the integers of the tile piece whose cut end it
  is, and the rows built from listed pieces that keep a cut end and an end of their own.

- Line pieces: the segment, water line and wall layers may add four columns, all four or
  none: `line_key` (unsigned 64-bit), `piece_start_dm` (unsigned 32-bit), `cut_start` and
  `cut_end` (unsigned 8-bit). A tile file and a joined file hold them in every line layer
  they have; a line layer without them holds lines that were not cut, so a file without
  them is valid and the golden area files keep their bytes.
  A cut line is one row per piece, one part each, with its key, the distance of the
  piece's first vertex from the line's start in decimetres, and per end a code: 0 the
  line's own end, 1 a cut at an added point, 2 a cut at a vertex of the line. A line that
  was not cut has a null key and distance and both codes 0. A span of one vertex lies at a
  cut end of code 2 and says that a span of its kind and value begins or ends exactly
  there: inside the piece when the piece also holds a longer such span reaching that
  vertex, otherwise in the neighbouring tile. Readers refuse a row where exactly one of
  key and distance is null, naming the row group, and a layer with only some of the four
  columns, and read the key without floating point: the native reader gives it as a `u64`,
  a null as `None`, the writer takes them the same way, and `viewer/reader.js` gives the key as a BigInt and a null as `null`. The dump prints
  the four as `attr` lines like any layer column, a null as `null`, and the key in decimal
  at any size, where the `f64:` notation would not be exact.
