# The bake: layers

One module per layer under `citybake.layers` ([bake.md](bake.md) has the registry). Each takes
the raw rows a chunk read and gives whole features in the steps of [geometry.md](geometry.md);
the tiles cut, clip and place them ([tiles.md](tiles.md)).

## Buildings

- **Buildings** (`citybake.layers.buildings`): dropped when underground or when the
  projected footprint, measured whole, is below `buildings.min_area_m2` (10 m²); holes below
  `min_hole_area_m2` (20 m²) closed. Height: `height` where above 0, else floors (above 0) ×
  `floor_height_m` (3 m), else the class default of `[buildings.class_height_m]`, else
  `fallback_height_m` (6 m), with the source stored (1 measured, 2 floors, 3 class default,
  4 fallback). Lower height when above zero, the parts flag, and the group code as the
  layer's `kind`: from the subtype first, then the class, by the tables `GROUP_BY_SUBTYPE`
  and `GROUP_BY_CLASS` of the module (1 residential, 2 commercial, 3 industrial, 4 civic,
  5 religious, 6 transport, 7 agricultural, 8 outbuilding, 9 other, 0 unknown). Columns:
  `height_dm`, `min_height_dm` (decimetres, halves away from zero, at most 65 535),
  `height_source`, `has_parts`. A building is finished whole (simplified, rounded, cleaned,
  validated with the unsimplified fallback, wound) and goes to the tile owning the centre of
  its box (half the sum of its extremes in units, rounded down); it may reach past that
  tile, and each tile records the largest such overhang.

## Segments

`citybake.layers.segments`, reading the raw `segment` type.

- **Classes and kinds**: roads and rail of the classes listed in `[segments]` of `bake.toml`
  (all by default) are kept, ferry routes (subtype water) dropped. Each segment stays one
  whole feature; the tiles cut it at their borders into pieces with a key, the distance of
  their first vertex and their cut codes (`tile-grid`, [tiles.md](tiles.md)). Its kind (1
  road, 2 rail) is the layer's `kind`; `class` and `subclass` hold the codes of the format's
  tables (a subclass missing but `is_link` in the road flags gives the link subclass). A road
  is one-way when an access restriction denies travel heading backward with no condition of
  mode, vehicle, time, use, recognition or range (`oneway`,
  `citybake.heights.is_one_way`).
- **Spans** (`citybake.spans`): what changes along a segment becomes spans, four integers
  each: kind (1 bridge, 2 tunnel, 3 order with the level as value, 4 width in decimetres, 5
  indoor, 6 covered), value, first and last vertex. Segments stay whole and carry spans
  between protected vertices, because cutting at every boundary would multiply features and
  break the drawn ribbons, and vertex indices keep their meaning through simplification and
  cutting where fractions of the length would not. Bridge, tunnel, indoor and covered come
  from `road_flags` for roads and from `rail_flags` for rail (`rules_of`); a rule without a
  range covers the whole segment; rules overlap freely; a missing level adds nothing. A rule
  whose JSON is not a list of objects, whose range is not 0 ≤ start ≤ end ≤ 1, or whose level
  is not a whole number is counted as malformed; a range of no length is counted apart. Spans
  are kept whole with the segment; the cut trims them to each piece. Most segments have no
  rules; they pass as whole arrays, the rest one by one.
- **Span placement** (`place_boundaries`): a range boundary is placed at its fraction of the
  segment's length on the WGS84 ellipsoid (`cumulative_geodesic`: each edge measured with the
  ellipsoid's meridian and prime-vertical radii of curvature at its middle latitude,
  `edge_lengths`, which equals the geodesic length to within 1e-7 of its length on these edges and
  runs on whole arrays; one `geographiclib` inverse problem per edge took 11 s of Tokyo's
  bake on this machine), on the projected line: it takes an existing vertex within one
  coordinate unit, otherwise a vertex is inserted, and a boundary within one unit of the one
  inserted just before it on the same edge takes that vertex. Fractions 0 and 1 are the
  line's ends and never placed. A rule whose two boundaries fall on one vertex is dropped
  as of no length (`spans_of`). One segment in five of those with placed boundaries
  (`CHECK_EVERY`) has every boundary checked against its exact geodesic position from
  `geographiclib` (`exact_position`); the report gives their distances from it
  (`placement_error_m`: count, largest, 99th percentile) against the bound of one unit plus
  0.1 m (`placement_bound`).
- **Finishing** (`_finish`): every span end is protected, and so are the part ends, the
  checked boundaries, every vertex where the grade changes by more than 1e-4
  (`_slope_changes`, so that heights stay linear between kept vertices), both vertices of
  every edge that crosses a line of the lattice of `[heights] reach_m` (1 400 m) in the
  system's metres (`_lattice_crossings`) and, with the road graph, every node vertex. The
  lattice keeps each stretch the simplifier works on within one cell: grade changes depend
  on heights, which a chunk gets right only within `margin_m − reach_m` (at least
  `reach_m`) of its tiles, and a stretch reaching farther would be simplified after heights
  that differ from chunk to chunk, so that two chunks beside a border would leave the line
  at different points. The lattice does not depend on the tile edge, so the
  joined lines stay the same at every tile edge. Simplification works on the stretches between protected vertices
  (`_simplify_keep`: Douglas–Peucker on all stretches at once, each vertex carrying its
  index through GEOS as Z), then rounding and cleaning, which keeps protected vertices. A
  segment takes its unsimplified form when that keeps more of its parts; one with no part
  left is dropped as "no length after rounding". Heights are stored per vertex in
  decimetres, halves away from zero, in the `zs` list column, empty when every height of the
  segment rounds to 0 (`_heights_column`), so that a game uses the same heights as the
  viewer: on an emulation, +51 KB for Tokyo, against +62 KB for a height on every vertex
  (estimate). The report lists every stretch outside tunnels steeper than its class allows
  by more than 2 % (room for the rounding of coordinates), with its Overture id and grade.

## Road graph

- **Road graph** (`citybake.graph`, with `[segments] graph = true`; off by default, and then
  nothing below happens and the files keep their bytes): every connector a kept segment names
  is a node, on the vertex the height rules joined it to; connectors one line holds on one
  vertex are one node, through any number of lines, keyed by the smallest of their 64-bit keys
  (`line_key` of the connector id; two ids with one key stop the bake; `node_keys`). Those
  vertices are protected through simplification like span ends; where two nodes end on one
  kept vertex of a row, the smaller key holds it. The layer gives each segment its node
  vertices and keys; the tiles cut and number them. Before the cut, every node of the chunk's
  network on a tile grid line (x or y a whole multiple of the tile edge) is checked
  (`check_nodes`): two nodes at one x and y there stop the bake, naming both connectors, so
  that across tiles such a node is known by its x and y. A node's height is that of each
  row's vertex and may differ between the rows meeting there (the height rules put a footway
  on the ground beside a ramp), and a connector the data puts on slightly different points of
  two segments is one node at two points (three such nodes in the five test areas and Kobe,
  0.1 to 2.0 m apart, none on a grid line). Edges are not stored: an edge is the stretch of a
  row's part between two consecutive nodes, its length that of the stored vertices, its
  direction from `oneway`. The report gives per set, from the whole segments, the node
  references, the vertices kept for nodes (kept vertices with the nodes protected less those
  without), references lost with a part or dropped on a vertex another node holds, and the
  connectors farther than one unit along the line from their vertex with the largest
  distance; and from the tiles the nodes (a node two tiles hold once), the references, the
  edges (consecutive nodes of a part, and a row's last node before a cut, where the edge
  leaves the tile) and the nodes on grid lines, each point once.

## Heights

`citybake.heights.set_heights`, values in `[heights]` of `bake.toml`. Overture has no elevation
of decks or tunnels, so every vertex of a segment gets a height derived by rules, on the whole
network a chunk read (its tiles widened by the margin), before any cut, in metres from the
anchor. The bake computes them and stores them per vertex rather than leaving them to each
reader, so that every reader draws the same decks, ramps and tunnels.

- **Targets** per edge (`_states`): a bridge or a level above 0 at `height_per_level_m`
  (6.5 m) per level (a bridge without a level at `low_bridge_m`, 3.0 m); a tunnel, indoor or
  covered edge below level 0, `tunnel_depth_per_level_m` (8.0 m) down per level; an open edge
  below level 0 `open_depth_per_level_m` (6.5 m) down per level; else 0. Of overlapping
  levels the one farthest from 0 counts. A tunnel without a level below 0 is a passage at
  grade (through a building or a gate) and takes its level's target: drawn as tunnels,
  entrances and gates got trenches.
- **Nodes** (`_graph`): vertices are joined into nodes through the JSON copy of
  `connectors` (`connectors_of`), not by matching coordinates, which see neither a side road
  joining in the middle of a segment nor ends moved by clipping. Each connector goes to the
  vertex nearest its stated position along the line (its fraction of the line's projected
  length; at 0 or below the first vertex, at 1 or above the last), and the vertices of one
  connector are one node (`_components`, labels spread along the pairs until nothing
  changes). The result hands on, per line, each connector with that vertex in the written
  coordinates (ramp ends inserted) and the distance along the line from its stated position,
  for the road graph.
- **Crossings** (`_crossings`): where two segments cross without a shared connector (found
  with an STR tree over all edges; not where the lower edge is in a tunnel or the two edges
  share a node), the higher-level deck's underside (height minus `deck_thickness_m`, 1.5 m;
  footways, paths, cycleways and steps are thin decks, `light_deck_thickness_m`, 0.6 m,
  since walls to the ground drew saw teeth under stairs) must clear the lower line there by
  `clearance_road_m` 5.0 m (roads), `clearance_rail_m` 6.0 m (rail) or `clearance_light_m`
  2.5 m (footways), lowest level first. Where it does not, the crossing point becomes a
  vertex of the upper line (`_place_humps`, an existing vertex within 5 cm taking it) and
  holds the height the crossing needs, a hump from which the deck comes back to its target
  at its grade along the run of deck edges of one target and level (`_hump_raise`; a footway
  deck takes the hump along its own line), and the lower line's height there counts its own
  humps that reach it. Only the hump is raised: raising the whole deck stretch would let a
  crossing 4 km away move a deck's height at a chunk border (by 0.5 to 2 m on Bangkok's
  100 km set). Crossings of two decks at equal levels are counted, not raised. After the
  heights are set, each crossing is checked again and counted as "clearances short" where it
  misses its clearance by more than 5 cm.
- **Pins** (`_pins`): a deck that runs on through a node keeps its height there (a road or
  rail deck its own, over a footway deck). Portals (a tunnel meeting anything else but a
  footway deck) at −`portal_depth_m` (−6.5 m); junctions of three or more ground edges,
  nodes between open and ground edges, the end of a road or rail deck or of a tunnel where
  two or more roads or railways on the ground meet, and the end of any deck or tunnel inside
  a line on the ground, at 0; footway decks at their height, also where they meet a tunnel
  (their stairs and lifts are not in the data, and ramps inside short footbridges drew them
  as peaks); nodes where only footways, paths, cycleways or steps on the ground meet at
  their target, so footways on the ground do not ramp. Steps never hold a deck height: they
  climb at their grade, as the way down from a deck. These rules took the spikes and dips of
  over 1 m inside decks and footway ramps in Tokyo from 400 to 208.
- **Bounds** (`_bounds`, `_solve`): then two passes, each taking every node's target within
  the largest lower and smallest upper bound over its paths to pins: first the decks, over
  road and rail edges only, a line joining a deck that runs on reaching it along the deck
  only (so that a ramp joining a viaduct cannot pull it down); then everything else with the
  decks pinned. A path allows the sum of grade times length, at most `reach_m` (1 400 m)
  times the lowest grade: 49 m (`HeightSettings.allowance_m`). Two Dijkstra searches over a
  heap give the bounds (`_bound`: a lower bound is a source's height less the path's
  allowance, an upper bound a source's height plus it; paths pass no pin); they visit only
  the nodes a height other than 0 can reach (`_active`: from every node with a target or pin
  other than 0, a budget of its height plus 1 m, at most the allowance, spent along the
  edges; a pin at 0 is reached but not passed), so a height depends only on the network
  within twice the reach. Decks give way to a portal, a higher deck or a junction within
  their grade's reach, and ramps lie on the approaches as far as they reach: with flat decks
  and ramps on the approaches only, 1 410 road ramps in Tokyo were steeper than their grade
  (bridges are mapped with their own descent, street corners lie 10 to 50 m past them); the
  two passes left 384. Where the bounds cross, the height is interpolated between the two
  pins by the allowances of their paths, and the ramp is steeper than allowed (counted as
  "nodes where a ramp did not fit").
- **Grades** (`grade_of`, highest per class): `grade_motorway` 5 %, `grade_motorway_link`
  7 %, `grade_trunk_primary` 6 % (trunk and primary), `grade_road` 8 % (other roads),
  `grade_rail` 3.5 %, `grade_light` 8 % (footways, paths, cycleways), `grade_steps` 50 %.
- **Ramp ends** (`_knees`, `_profile`): where a ramp meets its target inside an edge (not in
  a tunnel), the point becomes a vertex, unless it lies within 5 cm (`KNEE_TOLERANCE_M`) of a
  vertex or the two ramps of the edge meet; the heights along the edge are the ramps from
  its two ends at the grade, meeting the edge's target between them. The cut interpolates
  heights at the points it adds; simplification keeps every vertex where the grade changes,
  so heights stay linear between kept vertices.
- **Footways on the ground** (`_flat_walkways`), last: every vertex of a footway, path or
  cycleway on the ground lies at 0 unless it meets a deck it does not run under: footways
  beside a road ramp stay on the ground, and only a footway's edge at a footbridge's end
  slopes.
- **Lengths and searches**: the running lengths and positions of the rules are computed for
  all lines of a chunk at once (`cumulative_many`, `positions_many`): lines of one vertex
  count are summed as the rows of one table, so that each line's lengths are added in its
  own order and give the same bits and files as one call per line (one running sum over the
  chunk less each line's start would round otherwise). Measured on this machine: the heights
  step 29 % shorter in Tokyo and 34 % in Kobe, the whole bake 10 and 11 %. A vertex the rules
  insert takes the position of the vertex before it plus its distance from it. The two
  searches stay on NumPy arrays, and the JSON copies of a segment are parsed row by row:
  measured without the memory tracer, on lists copied from the arrays the eight searches of
  Tokyo's set took 1.7 to 1.8 s against 1.2 s, as they visit few nodes; one parse per column
  saved at most 0.2 s of Tokyo's 38 s and raised the peak of a segments bake by about 0.07 GB,
  the parsed connectors of a chunk held at once.
- Measured on Tokyo (release `2026-11-18.0`): 302 ramps of roads other than footways and 40
  of rail left steeper than their grade, where a portal or deck lies a few metres from a
  junction; 949 nodes where a ramp did not fit.

## Water, green and trees

- **Water** (`citybake.layers.water`, registered as `water_areas` and `water_lines`, both
  reading the raw `water` type): the registry maps one module to one layer, so the two
  layers are two entries over one module of rules. Features of subtype `physical` (bays,
  seas, shoals, waterfalls: they exist for labels and overlap the real water) and points are
  dropped; each layer counts the other's geometry type as dropped to it, so each adds up on
  its own. Polygons are projected, repaired with `make_valid` when invalid, rounded at full
  detail and given whole, one feature per input. Each tile clips them in integers, merges all
  its pieces by a union on the unit grid, and passes the result through the polygon steps
  with its border kept; holes stay holes. A merged polygon is credited to every input inside
  it (for the side file and the notice) and takes the smallest id of them (for order and the
  id file). A union that would move the border, or a GEOS error, keeps the pieces unmerged in
  that tile and is counted. Water polygons carry no kind. Lines are simplified whole; the
  tiles cut them. A line has a kind from a table in the module (1 river, 2 stream, 3 canal, 4
  drain, 5 ditch; fish pass and tidal channel as 6 other; any other class 0).
- **Green** (`citybake.layers.green_areas`, reading `land_use`, `land` and
  `land_cover`): parks (kind 1) are `land_use` of subtype park; grass (2) is `land_use` of
  class grass and `land` of subtype grass; forest (3) comes from `[green] forest_source`:
  `land_cover` by default (subtype forest, only the level whose `min_zoom` is
  `land_cover_level`, 8 by default, the finer level; the other level is dropped as "coarser
  level"), `land` (subtype forest) or both. The default follows a comparison of the two
  sources on Kamikōchi; both stay settings. Other rows of those types are skipped and not
  counted. Each polygon is repaired and rounded whole with its kind; each tile merges the
  pieces of each kind on their own, never with another kind, so a forest in a park is two
  features. Trees mapped as points are skipped here like any row the layer does not take.
- **Trees** (`citybake.layers.trees`, reading `land`): every point of subtype tree is a
  feature of one vertex, kind 0, written whenever the bake includes the layer; each point
  goes to the tile that owns it. An area whose data has no tree points (Kamikōchi) gets the
  layer with no features. The template trees of forests are the viewer's, placed by its
  rule on its grid (`?treestep=`, 20 m) and never stored: a drawing rule and its parameter
  in the file would bind every reader to one look, and a new density would need a new bake.
  The mapped trees add 95 to 103 KB per city with trees (measured on this machine's bakes
  of the test areas).

## Walls and land use

- **Walls** (`citybake.layers.walls`, layer code 7, reading `infrastructure` and `land`): a
  layer of its own, lines with a height and its source, since no other layer's codes fit;
  measured on this machine's bake: +81 KB for Tokyo (1.6 %) and +84 KB for Osaka, of which
  the layer's row groups store 47 and 49 KB and the footer the rest. It takes barriers of
  class wall, retaining wall and city wall (kinds 1, 2, 3), and `land` of subtype physical
  and class cliff (kind 4 cliff, the line along the top of a rock wall); other rows of both
  types are skipped and not counted, wall points are dropped, cliff points are the terrain
  point layer's and are not counted here. A polygon becomes its rings' outlines, each ring
  one part; lines are simplified whole with `[walls] tolerance_m` (0.5 m); the tiles cut
  them. The height (`height_dm`, with `height_source`) is the data's where it is above 0
  (measured), otherwise the kind's height from `[walls]` (class default: `wall_m` 2.0 m,
  `retaining_wall_m` 1.0 m, `city_wall_m` 6.0 m); where a wall stands never changes it, so
  the palace and castle walls, mapped as retaining walls without a height, are as low as any
  retaining wall. The map's rules hold in any city; a rule for walls along moats or in
  castle grounds would fit only a few places. A cliff has height 0 and source unknown
  whatever its data states: its height is the terrain's.
- **Land use** (`citybake.layers.land_use`, layer code 8, reading `land_use`, `land` and
  `infrastructure`): a layer of its own, apart from the green layer, which keeps its meaning
  for parks, grass and forest; residential, commercial and industrial stay three kinds
  though the viewer draws them alike. Measured on this machine's bake: +289 KB for Tokyo
  (5.6 %), +320 KB for Osaka. It takes every land use feature the green layer does not take
  (it keeps the subtype park and the class grass), by a table of subtype and class:
  residential; developed commercial, retail and institutional as commercial, developed
  industrial and resource extraction as industrial, developed brownfield, construction and
  landfill as construction, any other developed class as other; education, medical,
  religious, cemetery; recreation as sport, its class playground as playground; golf and
  winter sports as sport; pedestrian as plaza; horticulture as garden; transportation as
  transport; military; entertainment and campground as entertainment; agriculture and
  aquaculture as agriculture; any other subtype as kind 0 (other), listed in the report.
  From `land` the subtypes shrub, sand, wetland, rock (scree for the classes scree and
  shingle, rock otherwise) and glacier, ground the map would otherwise leave blank; from
  `infrastructure` the parking polygons (transit, parking), since land use holds no parking
  lots. Other rows are skipped and not counted; points and lines of a kept kind are
  dropped, except the points and lines of `land` subtypes physical and rock, which belong to
  the terrain point and wall layers and are neither taken nor counted here. Each polygon is
  repaired and rounded whole with its kind; each tile merges each kind on its own and
  simplifies it with `[tolerance_m] land_use` (2.0 m when left out); a pitch inside a school
  is two features.

## Points

- **Road points** (`citybake.layers.road_points`, layer code 9, reading `infrastructure`):
  points of subtype transportation and class crossing, stop or give_way (kinds 1, 2, 3), one
  vertex each; other rows are skipped and not counted, other geometries dropped as "not a
  point"; each point goes to the tile that owns it. They are a layer of their own because
  Overture's crosswalk segments carry no tags; the points keep `source_tags`, and a game can
  use the positions without the viewer's rules. A crossing's marking (`marking`,
  `marking_of`) comes from OpenStreetMap's tags in `source_tags`, the first present of
  `crossing:markings` (yes marked, no none, zebra, ladder, lines and their `:` variants,
  dashes, dots, surface, any other value "other"), `crossing` (unmarked and no none, zebra,
  marked, uncontrolled and traffic_signals marked, others unknown) and `crossing_ref` (zebra,
  others unknown), using the first part of a value with `;`; stops and give-ways have
  marking 0. In the fetched data `crossing:markings` is on 6 176 of Tokyo's 16 022 crossings
  and 14 799 of Boston's 17 427. The report gives rows read by class, points written by
  kind, crossings by marking and the `crossing:markings` values counted as other.
- **Terrain points** (`citybake.layers.terrain_points`, reading `land`): the points of
  subtype physical by class (peak, saddle, volcano, hill, cliff, cave entrance: kinds 1
  to 6; any other class kind 0, counted by class) and every point of subtype rock (kind
  7), one vertex each; lines and polygons of these subtypes are the wall and land use
  layers' and other rows of `land` are skipped, neither counted. The stated `elevation`
  (whole metres above sea level in the data) becomes the one value of `zs` in decimetres,
  halves away from zero; a point without one has an empty `zs`. Nothing is read from the
  terrain file. Each point goes to the tile that owns it. The report gives rows read by
  subtype and class, points written by kind, those with an elevation by kind and in all,
  and the classes of kind 0.

## Infrastructure

- **Infrastructure** (`citybake.layers.infrastructure`, reading `infrastructure`): the
  features whose subtype is one of the types of `[infrastructure] types` (none by default: the
  layer is then not baked, is not in the default layers, and the files, headers and reports hold
  no trace of it), points, lines and areas together, each kept with its geometry (a point one
  part of one vertex of role point, a line parts of role line, an area rings of role outer and
  hole; a multi-geometry is one feature with several parts; a MultiPoint is dropped and
  counted). What other layers take stays theirs and is counted as left to them, per rule, not
  as a drop (`left_to`): barriers of class wall, retaining wall and city wall (walls),
  transportation features of class crossing, stop and give way (road points), transit areas of
  class parking (land use) and bridge features given as lines other than class bridge support
  (the segment layer's decks: they are copies of the roads and rail on the decks, so the type
  `bridge` adds the outlines and supports). Lines and areas are simplified with
  `[infrastructure] tolerance_m` (0.5 m), rounded, cleaned and validated like other lines and
  polygons, areas repaired with `make_valid` first. The kind is the class code of the format's
  table, the type's "other" code for a class the table lacks (counted by type and class in the
  figures); `height_dm` is the data's height in decimetres, 0 when it states none. Each feature
  goes whole to the tile owning the centre of its box and is joined as buildings are. The
  report gives rows read by type and geometry, rows left to other layers, features written by
  type and geometry, with a height, with several parts, and the classes that took an "other"
  code.
