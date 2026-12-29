# Joined files and the join

- Joined files (`openspec/specs/city-file-format/spec.md`): a city file joined from the
  tiles of one set has no `tile` object and holds `tile_grid` in its header: `mode`
  (`point` or `grid`), `strip` (grid mode only) and `size_m` (the tile edge in metres, a
  whole number of units). Its `extent_m` is the smallest rectangle of whole tiles holding
  the set, every value a whole multiple of the edge (a 1 000 m set of a 10 × 10 km area
  around its anchor: [−5000, −5000, 5000, 5000]); its `block_m` is a whole number of tile
  edges, and its blocks are counted from the system's origin as in every city file, so
  they line up with the tiles (with blocks of 2 000 m: `block_min` [−3, −3], `blocks_x`
  6), with a whole-map block for features larger than a block. Both readers and the writer
  refuse a header with both `tile` and `tile_grid`, a mode other than `point` and `grid`, a
  grid one without an integer strip, an edge that is not a whole number of units, an
  `extent_m` off the tile borders and a `block_m` that is not a whole number of tile edges
  (a value v lies on a border, or a block edge is whole, when k · n equals it for k the
  nearest whole number to v / n, the product computed as the bake computes it). A joined
  file holds the four line piece columns in every line layer it has: a line joined at
  every cut, or never cut, has a null key and distance and both cut codes 0; a line still
  cut at the set's border keeps its key, the distance of its first vertex and its cut
  codes, so a river that leaves the set and comes back is two rows of one key. An edge of
  a water, green or land use polygon whose two ends lie on the same tile grid line (x or y
  a whole multiple of the edge in units) is the set's border, not a shore or an outline;
  no column marks it. The join merges the inner border edges away, so such an edge is the
  set's border or a real edge lying exactly on a grid line, which is accepted as for
  tiles. The canonical dump prints `tile_grid` like every other header field.

  A joined file is written by the join (`terrabake join`, or the bake with `[output] join`)
  as `data/baked/<area>.city.parquet`, beside `<area>.NOTICE.txt`, `<area>.report.json`
  and, with `--ids`, `<area>.ids.tsv`, each through a temporary file and a rename. Its
  header holds, besides `tile_grid`: `area` (key and name, as the viewer's named views find
  them), `box` (the smallest box in degrees holding the extent's four corners, from the
  inverse of the system), `block_m` and the other settings of the tiles' headers, the
  release and licence of the tiles, the tool that joined them, and an attribution line
  built from the joined features. What the join does per layer:

  - buildings, trees, road points, terrain points and infrastructure are copied from their
    tiles, since each lies whole in one tile; an infrastructure feature wider than a block
    goes into the whole-map block as a building does;
  - lines: a row without a key is copied; the pieces of one key are taken in order of
    distance; a piece ending on a cut and the next starting with the same code at the same
    point and height are joined (a point added by the cut, code 1, dropped; a vertex on the
    border, code 2, kept once); a piece ending at its part's own end and the next starting
    at its own start, one part on (its distance at least that of the piece before plus its
    drawn length, less 1 dm, since a distance is the position along the line before
    simplification, which the drawn line exceeds by no more than its rounding), go into one
    row as separate parts, so a part lying wholly outside the set between two parts inside
    it is not seen; of pieces of equal distance, the one that goes on from the row comes
    first; anything else begins a new row. The spans of a row are merged again (one kind
    and value, overlapping or meeting), which takes in the spans of one vertex at its
    joints; one at an end of the row stays. A key that gives one row from the line's start
    (distance 0, code 0) to an own end (code 0) is the line joined at every cut: null key
    and distance, both codes 0; any other row keeps its key, the distance of its first piece
    and the codes at its ends: a part of the line lying wholly outside the set cannot be
    seen in the tiles, so only a single row from distance 0 to an own end is known to be the
    whole line. Heights follow the vertices, and a row whose heights are all 0 stores none
    (`weld` of `native/join.rs`);
  - the road graph, when the segments carry it: as each tile is read, its node numbers
    become ids of the set (a node on a tile grid line by its x and y, any other by its tile
    and number there); a joined row carries the nodes of its pieces at the vertices
    holding them, a node at a joint once (a point a cut added never holds one); the joined
    file numbers its nodes anew as it writes the blocks in order, from 0 by first appearance;
  - polygons: pieces of one layer and kind in two tiles that share a stretch of positive
    length of the border between them are grouped, through any number of tiles, and each
    group merged by one union on the unit grid; the merged polygons are cleaned with every
    vertex on a tile grid line protected, validated and wound, not simplified again; a
    group whose union gives an invalid ring or nothing is kept as its pieces and counted; a
    piece with no shared stretch is copied. The groups are found from the edges lying on a
    border line of their own tile (`polygons` of `native/join.rs`: per edge its layer, kind,
    axis, line, the stretch along the line and the side its tile lies on): per border line and kind, the edges are
    swept in order along the line, and two pieces on opposite sides whose stretches overlap
    by more than a point join one group (a union-find, the smallest row its root). Each
    group is merged by an integer union on the unit grid (the pieces' rings, outer rings
    counter-clockwise and holes clockwise, filled under the non-zero rule), split into single
    polygons (those of zero area dropped), each of the kind of the group's first piece; a
    merged polygon holds the pieces whose point on surface lies in it (the nearest piece if
    none does), which its credit and id come from. Every vertex is a whole unit and the
    pieces only touch along borders, so the union adds and moves no vertex, and leaves out
    those where pieces met on a straight edge; simplifying the
    merged polygon again could move it up to twice the tolerance from the unsimplified one
    and make it depend on the tile size beyond that bound.

  Then every layer's features go into blocks of `block_m` counted from the origin, by the
  centre of their bounding box (a feature wider or taller than a block, and every terrain
  point, into the whole-map block; `native/join.rs`) and into the format's order;
  ties of the Morton order, which the format breaks by Overture id, are broken by the first
  piece of each feature in the order of the tiles (by j, then i) and of the rows in a tile,
  so that the joined file does not depend on whether the set was baked with `--ids`. For
  buildings, infrastructure and points the two orders are the same: such a feature lies in
  the tile of its box centre or vertex, so features of equal centres come from one tile,
  whose order breaks ties by Overture id.

  With `[data_enhancement] enabled` the rows are then corrected, once over the whole map (`rows` of `native/enhance.rs`, `correct` of `glb/src/corrections.rs`,
  [bake-layers.md](bake-layers.md#corrections-of-the-whole-map)). Lines and buildings keep their order and blocks, a moved
  tree gets the block and the order of its new place, and one without room is left out of the file, its id file and its credits. The report
  counts under `data_enhancement` the lines with other widths and other places, the houses, stations, mouths and
  trees. `terrabake enhance` does the same with a joined file that was written without it, and with the tiles of a set ([packages.md](packages.md)); such
  tiles are not joined, for a join corrects the data as they stand.

  Credits come from the tiles' side files of sources: a joined feature credits every
  dataset its pieces credit and is counted under the first source of its piece of smallest
  Overture id. The side files hold no ids, so that piece is known only from the tiles' id
  files, which are written only on request (a set baked with `--ids`); without them the
  first piece in the order of the tiles and of the rows stands for it. The report's `first_source_rule` and the notice say which
  rule was used. Only the notice's counts can differ between the two rules: the attribution
  line names every dataset of every piece either way, and nothing else in the city file
  depends on the id files. The joined id file lists per layer, in file order, a joined
  line's id and a merged polygon's smallest id; `--ids` needs the id file of every tile.

  Which tiles are joined: no file lists them. A point join takes every city tile of the
  set's folder (`data/baked/<area>/tiles/`); a grid join takes the tiles of the area's
  outline, from its area file in `--areas-dir` (else the outline its latest fetch recorded),
  with the tile edge and unit of the grid's `set.json`, in the one strip they lie in, and
  stops, naming the tile, when one of them is missing. A point set whose `set.json` has no
  city part (a bake stopped while its files moved) is refused, saying to bake the area
  again. A grid area's terrain is joined only when the strip holds a terrain tile for
  every tile of its outline; an area without them (its terrain not baked, though the grid's
  `set.json` has a terrain part from other areas) has its city joined alone. With
  `[output] join`, a `format.block_m` that is not a whole number of tile edges stops the
  settings when they are read, before any data is read. What the tiles were baked with comes from the point set's `set.json`, for a grid
  area from the header of its first tile. No SHA-256 of a tile is stored or compared: a
  damaged tile is caught by the reader's CRC-32 of every row group, and what the join checks
  is that every city file and side file is there, and that each tile's header names its own
  tile, the system, the release, the tile header settings and this tool's version, which a
  point set's `set.json` names too. The joined file's area name and fetched box come from the bake's report beside the set
  (`report.json`, or `data/baked/grid/<area>.report.json`). With `[output] join` and without
  `keep_tiles` the bake then removes a point set's city files and the city part of its
  `set.json`; the grid's tiles are shared by every area, so in grid mode they stay.

  The city join (`city` of `native/join.rs`) reads the tiles one after another, by row (j)
  and then column (i), checks each against the set (`validate_tile`; the refusals of
  `terrabake join` in [packages.md](packages.md)) and holds every decoded row in memory: the
  pieces of a line by layer and key, the rows of the water area, green area and land use
  layers apart,
  every other row as it is. Then the pieces of each key are joined (`weld`), the polygons
  merged (`polygons`), every row given its block, and the rows sorted by layer, the
  whole-map block after the others, the Morton code of the block, the Morton code of the
  row's position inside its block and the row's place in the tiles read; the road graph's
  nodes are numbered anew (`number_nodes` of `native/model.rs`), and the file is encoded in
  memory and written, with its id file. Held at once: every row of the set and the encoded
  file. The terrain join goes a row of blocks at a time ([terrain.md](terrain.md)).

  The join also keeps, from every tile's `cut_anchors`, the three integers of each cut end
  off the ground, which a joined row keeps at its ends. The joined file gets `cut_anchors`
  for the cut ends left at the set's border, in the file's order, each with the integers of
  the tile piece whose cut end it is; a cut the join closes has none, and a set whose tiles
  hold no `cut_anchors` gets no field (a tile without the field reads as having no anchor
  beyond its cut ends). Its `cut_anchors` and `anchorless_rows` are those the seams step of
  the bake gives the joined rows as one tile (`seams` of `native/lines.rs`), each cut end
  taking its tile's anchor where the tile holds one.

  The notice (`<area>.NOTICE.txt`): the ODbL notice with its link, the credit line, each
  source with its licence, its counts as first source and as named source per layer (the
  first-source counts add up to the features per layer) and the rule above, the release,
  the area and the fetched box, the tiles it was joined from (count, edge, system, the
  folder they lie in, the extent), the tool with where its source is, the settings
  with `[tiles]`, and where the credits' wording comes from.

  The report (`<area>.report.json`): area, release, tool, settings, `joined_from` (mode,
  strip, the folder, tiles, edge, unit, margin, chunk, fetched box), the
  extent and block grid, `first_source_rule`, per layer the features in the tiles and
  written, for line layers the cut pieces in the tiles, the joints at cuts and of parts,
  the pieces joined away (the features in the tiles minus these equal the rows written),
  the lines joined at every cut and those cut at the set's border, for polygon layers the
  pieces on shared borders, the groups merged, the polygons they gave, the groups kept
  unmerged and the pieces copied; `sizes` as `terrabake stats` prints them for the joined
  file; `sources`; the total time (`total_seconds`) and under `memory` the process's memory
  at the end of the join as the operating system counts it, with the four fields of a
  bake's ([reports.md](reports.md): `process_resident`, `process_peak_resident`,
  `process_peak_private`, `arrow_pool_peak` always null; a join inside a bake counts the
  bake). With `--trace-memory` the join prints the process's peak working set
  (`process_peak_working_set_bytes`) in its output, beside the area and its tile count; the
  report does not hold it.
