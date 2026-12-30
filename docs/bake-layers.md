# The bake: layers

The rules of each layer are in `native/raw.rs` and `native/geometry.rs` ([bake.md](bake.md) has the registry). Each takes
the raw rows a chunk read and gives whole features in the steps of [geometry.md](geometry.md);
the tiles cut, clip and place them ([tiles.md](tiles.md)).

## Buildings

- **Buildings**: dropped when underground or when the
  projected footprint, measured whole, is below `buildings.min_area_m2` (10 m²); holes below
  `min_hole_area_m2` (20 m²) closed. Height: `height` where above 0, else floors (above 0) ×
  `floor_height_m` (3 m), else the class default of `[buildings.class_height_m]`, else
  `fallback_height_m` (6 m), with the source stored (1 measured, 2 floors, 3 class default,
  4 fallback). Lower height when above zero, the parts flag, and the group code as the
  layer's `kind`: from the subtype first, then the class, by the `subtype` and `building`
  tables of `native/classes.json` (`classify` of `native/raw.rs`; 1 residential, 2 commercial, 3 industrial, 4 civic,
  5 religious, 6 transport, 7 agricultural, 8 outbuilding, 9 other, 0 unknown). Columns:
  `height_dm`, `min_height_dm` (decimetres, halves away from zero, at most 65 535),
  `height_source`, `has_parts`. A building is finished whole (simplified, rounded, cleaned,
  validated with the unsimplified fallback, wound) and goes to the tile owning the centre of
  its box (half the sum of its extremes in units, rounded down); it may reach past that
  tile, and each tile records the largest such overhang.

## Segments

Reading the raw `segment` type.

- **Classes and kinds**: roads and rail of the classes listed in `[segments]` of `bake.toml`
  (all by default) are kept, ferry routes (subtype water) dropped. Each segment stays one
  whole feature; the tiles cut it at their borders into pieces with a key, the distance of
  their first vertex and their cut codes (`tile-grid`, [tiles.md](tiles.md)). Its kind (1
  road, 2 rail) is the layer's `kind`; `class` and `subclass` hold the codes of the format's
  tables (a subclass missing but `is_link` in the road flags gives the link subclass). A road
  is one-way when an access restriction denies travel heading backward with no condition of
  mode, vehicle, time, use, recognition or range (`oneway`).
- **Spans** (`native/network.rs`): what changes along a segment becomes spans, four integers
  each: kind (1 bridge, 2 tunnel, 3 order with the level as value, 4 width in decimetres, 5
  indoor, 6 covered), value, first and last vertex. Segments stay whole and carry spans
  between protected vertices, because cutting at every boundary would multiply features and
  break the drawn ribbons, and vertex indices keep their meaning through simplification and
  cutting where fractions of the length would not. Bridge, tunnel, indoor and covered come
  from `road_flags` for roads and from `rail_flags` for rail (`span_rules`); a rule without a
  range covers the whole segment; rules overlap freely; a missing level adds nothing. A rule
  whose JSON is not a list of objects, whose range is not 0 ≤ start ≤ end ≤ 1, or whose level
  is not a whole number is counted as malformed; a range of no length is counted apart. Spans
  are kept whole with the segment; the cut trims them to each piece.
- **Span placement** (`place_spans`): a range boundary is placed at its fraction of the
  segment's length on the WGS84 ellipsoid (`cumulative`, with each edge measured by
  `distance` of `native/geometry.rs` with the ellipsoid's meridian and prime-vertical radii
  of curvature at its middle latitude, which equals the geodesic length to within 1e-7 of
  its length on these edges), on the projected line: it takes an existing vertex within one
  coordinate unit, otherwise a vertex is inserted, and a boundary within one unit of the one
  inserted just before it on the same edge takes that vertex. Fractions 0 and 1 are the
  line's ends and never placed. A rule whose two boundaries fall on one vertex is dropped
  as of no length. The report counts the boundaries placed on a vertex and those inserted.
- **Finishing** (`finish` of `native/lines.rs`, its protected vertices from `marks`): every
  span end is protected, and so are the part ends, every vertex where the grade changes by
  more than 1e-4 (so that heights stay linear between kept vertices), both vertices of
  every edge that crosses a line of the lattice of `[heights] reach_m` (1 400 m) in the
  system's metres and, with the road graph, every node vertex. The
  lattice keeps each stretch the simplifier works on within one cell: grade changes depend
  on heights, which a chunk gets right only within `margin_m − reach_m` (at least
  `reach_m`) of its tiles, and a stretch reaching farther would be simplified after heights
  that differ from chunk to chunk, so that two chunks beside a border would leave the line
  at different points. The lattice does not depend on the tile edge, so the
  joined lines stay the same at every tile edge. Simplification works on the stretches between protected vertices
  (`simplify` of `native/geometry.rs`: Douglas–Peucker between the protected vertices, each
  vertex keeping its index), then rounding and cleaning, which keeps protected vertices. A
  segment takes its unsimplified form when that keeps more of its parts; one with no part
  left is dropped as "no length after rounding". Heights are stored per vertex in
  decimetres, halves away from zero, in the `zs` list column, empty when every height of the
  segment rounds to 0, so that a game uses the same heights as the
  viewer: on an emulation, +51 KB for Tokyo, against +62 KB for a height on every vertex
  (estimate). The report lists every stretch outside tunnels steeper than its class allows
  by more than 2 % (room for the rounding of coordinates), with its Overture id and grade.

## Road graph

- **Road graph** (`native/network.rs`, with `[segments] graph = true`; off by default, and then
  nothing below happens and the files keep their bytes): every connector a kept segment names
  is a node, on the vertex the height rules joined it to; connectors one line holds on one
  vertex are one node, through any number of lines, keyed by the smallest of their 64-bit keys
  (`key` of `native/model.rs`, of the connector id). Those
  vertices are protected through simplification like span ends; where two nodes end on one
  kept vertex of a row, the smaller key holds it. The layer gives each segment its node
  vertices and keys; the tiles cut and number them. Before the cut, every node of the chunk's
  network on a tile grid line (x or y a whole multiple of the tile edge) is checked: two
  nodes at one x and y there stop the bake, so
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

`native/network.rs`, values in `[heights]` of `bake.toml`. Overture has no elevation
of decks or tunnels, so every vertex of a segment gets a height derived by rules, on the whole
network a chunk read (its tiles widened by the margin), before any cut, in metres from the
anchor. The bake computes them and stores them per vertex rather than leaving them to each
reader, so that every reader draws the same decks, ramps and tunnels.

- **Targets** per edge (`road_edges`): a bridge at `height_per_level_m` (6.5 m) per level (one
  without a level at `low_bridge_m`, 3.0 m; the rules of the order below may change both), and so a tunnel, indoor or covered edge
  above level 0; a level above 0 without any of these flags, 0 or the same 6.5 m per level (the
  next point); a tunnel, indoor or covered edge below level 0, `tunnel_depth_per_level_m`
  (8.0 m) down per level; an open edge below level 0 `open_depth_per_level_m` (6.5 m) down per
  level; else 0. Of overlapping levels the one farthest from 0 counts. A tunnel without a level
  below 0 is a passage at grade (through a building or a gate) and takes its level's target:
  drawn as tunnels, entrances and gates got trenches.
- **A level without a bridge flag** (`settle` of `native/network/levels.rs`): the data's level
  says what is drawn over what, it is no height. Such a stretch lies on the ground (height 0),
  as a tram in a street, unless it is held up, 6.5 m per level.
  - Between two places: each a crossing over a lower line outside tunnels without a shared
    connector, or a joint with a bridge. They hold it up at most `held_m` (200 m) apart along the
    line, through connectors from segment to segment, roads, rail and walks each for themselves,
    with no street on the ground between: a viaduct whose flag is missing. At most three times `held_m` apart they do so as
    well where nothing on the ground meets the stretch, so that it has none to come down to: the
    lower ring of a car park. There an end that nothing meets counts as one of the two places: a
    pier, a walk over a lake.
  - A crossing that stands alone raises the line to what it needs there, and the line comes down
    on both sides at its grade over the segments it goes on to.
  - A railway stands at its level, whatever crosses under it, on a bank as well
    (`native/network/levels/railway.rs`). Where a road on the ground meets it, it comes down, over
    the way a track takes for that (187 m for 6.5 m, `held_m` at the most). The railway is judged,
    not each track: tracks of one level within 10 m of one another at an angle of at most 15
    degrees are one railway, from track to track, five times at the most (50 m across), and all of
    them come down to a road that meets one of them, but not beside a track with a bridge flag.
    94 % of the raised track of Tokyo and Osaka has its neighbour within 10 m. A tram runs in
    streets: its tracks are judged so only where they lie side by side, a single one is a line
    like a road.
  - A street on the ground is a road or railway of level 0 at a connector through which the
    stretch goes on. Walks do not count: they climb to platforms by stairs the data does not
    hold. The height there is 0, and a crossing between two of them, both within `held_m` of it
    and one closer than the line needs to climb, is a level crossing whose connector is missing:
    0 as well.
  - A bridge keeps its height where such a stretch goes on from its end, unless two streets on
    the ground meet there. Walks of level 0 slope only on their edge next to a raised stretch,
    and stairs from below do not draw a walk down into the ground.
  - From here on a stretch on the ground is ground for every rule below; a deck of the same level
    that crosses it clears it.
  - A target depends on the network within 850 m of it (`look`): 600 m along the line to the place
    that holds it up, and for that place 200 m along the tracks and 50 m across them. The bounds of
    the decks (below) that start at or pass such a stretch travel 650 m less for it, so that every
    height still depends on the network within twice the reach and `held_m` only; the bounds of all
    other lines travel as far as before.
  - The report gives the metres in the area's tiles for roads, rail and walks, on the ground and
    held up, the ramps among the latter (`level_without_bridge_m` of the segments' heights), and
    per chunk the crossings on the ground between two streets and those a lone stretch rises
    over; none of them where the area holds no such stretch.
- **What lies over what** (`native/network/order.rs`, `unsaid` of `levels.rs`): a level is an order and not a height, and
  where it says none, the bridges themselves do.
  - *A bridge that crosses nothing* (`short_bridges`): decks that hang together through connectors, at most 60 m across, and
    cross no line lie as low as their road, over a brook or a ditch: 0.1 m, so that such a bridge is a deck from bank to
    bank and does not follow the ground down. A line of its own level, or one without a level, counts as
    crossed. A bridge with no way on the ground at its ends stays up; one to which only stairs lead lies as high as these climb. Between two
    stretches held up, as on the bank of a railway, it lies at the lower of the two (`between_banks`). The report counts them
    ("bridges as low as their road").
  - *Two bridges of one level* that cross without a shared connector (`above`): the one whose bridge ends within 15 m of the
    crossing belongs to something beside it and lies beneath. Else the longer one goes over, by half as long again; of two
    alike a walk goes over a road, and a road over a railway. Two railways, whose tracks cross at one height, two walks, and
    two lines that share a connector within 50 m of the crossing are not parted. ("decks of one level parted")
  - *A bridge over a line of its own level that is no bridge* crosses over it. Where that line has only a level,
    it lies on the ground beneath the bridge.
  - *A bridge without a level* is held one level up between two places at most three times `held_m` apart along it, at each of
    which it crosses a road or a railway or joins a higher deck: a viaduct whose level is missing. Elsewhere it keeps
    `low_bridge_m`, and beneath a deck that has a level it stays low. Its long edges are divided into pieces of at most 25 m for that (`divide`), and vertices at
    which no height changes go again. ("bridges without a level over roads")
- **Nodes** (`connect`): vertices are joined into nodes through the JSON copy of
  `connectors` (`connectors`), not by matching coordinates, which see neither a side road
  joining in the middle of a segment nor ends moved by clipping. Each connector goes to the
  vertex nearest its stated position along the line (its fraction of the line's projected
  length; at 0 or below the first vertex, at 1 or above the last), and the vertices of one
  connector are one node (a union-find over the vertices, `root`). The result hands on, per line, each connector with that vertex in the written
  coordinates (ramp ends inserted) and the distance along the line from its stated position,
  for the road graph.
- **Crossings** (`crossings`): where two segments cross without a shared connector (found
  through an index of the deck edges by cells of 50 m; not where the lower edge is in a tunnel or the two edges
  share a node), the higher-level deck's underside (height minus `deck_thickness_m`, 1.5 m;
  footways, paths, cycleways and steps are thin decks, `light_deck_thickness_m`, 0.6 m,
  since walls to the ground drew saw teeth under stairs) must clear the lower line there by
  `clearance_road_m` 5.0 m (roads), `clearance_rail_m` 6.0 m (rail) or `clearance_light_m`
  2.5 m (footways), lowest level first. Where it does not, the crossing point becomes a
  vertex of the upper line (an existing vertex within 5 cm taking it) and
  holds the height the crossing needs, a hump from which the deck comes back to its target
  at its grade along the run of deck edges of one target and level (a footway
  deck takes the hump along its own line; a stretch with only a level that lies on the ground
  comes down from it as from the end of a deck, over other lines as well), and the lower
  line's height there counts its own humps that reach it. Only the hump is raised: raising the whole deck stretch would let a
  crossing 4 km away move a deck's height at a chunk border (by 0.5 to 2 m on Bangkok's
  100 km set). Crossings of two decks at equal levels whose order the rules above do not tell are counted, not raised. After the
  heights are set, each crossing is checked again and counted as "clearances short" where it
  misses its clearance by more than 5 cm.
- **Pins** (`pins`): a deck that runs on through a node keeps its height there (a road or
  rail deck its own, over a footway deck). Portals (a tunnel meeting anything else but a
  footway deck) at −`portal_depth_m` (−6.5 m); junctions of three or more ground edges (a road
  or railway of level 0 among them, where stretches with only a level meet), nodes between
  open and ground edges, the end of a road or rail deck or of a tunnel where
  two or more roads or railways on the ground meet, and the end of any deck or tunnel inside
  a line on the ground, at 0; footway decks at their height, also where they meet a tunnel
  (their stairs and lifts are not in the data, and ramps inside short footbridges drew them
  as peaks); nodes where only footways, paths, cycleways or steps on the ground meet at
  their target, so footways on the ground do not ramp. Steps never hold a deck height: they
  climb at their grade, as the way down from a deck. These rules took the spikes and dips of
  over 1 m inside decks and footway ramps in Tokyo from 400 to 208.
- **Beneath a deck a line stays down** (`beneath_decks`): where one runs along the ground beneath a bridge, no ramp begins. The
  way up to the next bridge starts behind the one it passes beneath, and the end of that next bridge gives way, as far as
  its own crossing allows: the height that needs, less the way from there at the line's grade, is the most the line may have
  beneath the first bridge. It is no pin at 0: a line that goes down into a tunnel there is not held up. A deck that runs on does not give way to a ramp that leaves it.
- **Before a tunnel a deck keeps its room** (`held_over`): a deck of a road or a railway that goes into a tunnel is as high as
  its last crossing asks up to there, and falls from there on as steeply as it must, 35 % at the most: a way down
  to the portal at its own grade would cut through what it crosses. A junction on the ground holds it down as ever.
- **Bounds** (in `bake` of `native/network.rs`): then two passes, each taking every node's target within
  the largest lower and smallest upper bound over its paths to pins: first the decks, over
  road and rail edges only, a line joining a deck that runs on reaching it along the deck
  only (so that a ramp joining a viaduct cannot pull it down); then everything else with the
  decks pinned. A path allows the sum of grade times length, at most `reach_m` (1 400 m)
  times the lowest grade: 49 m. Two Dijkstra searches over a heap give the bounds (`bound`:
  a lower bound is a source's height less the path's allowance, an upper bound a source's
  height plus it; paths pass no pin, and a path ends where its allowance would pass the
  limit), so a height depends only on the network within twice the reach and `held_m`. The nodes where a
  ramp did not fit (below) are counted (`clashes`) over the nodes a height other than 0
  reaches: from every node with a target or pin other than 0, a budget of its height plus
  1 m, at most the allowance, spent along the edges; a pin at 0 is reached but not passed. Decks give way to a portal, a higher deck or a junction within
  their grade's reach, and ramps lie on the approaches as far as they reach: with flat decks
  and ramps on the approaches only, 1 410 road ramps in Tokyo were steeper than their grade
  (bridges are mapped with their own descent, street corners lie 10 to 50 m past them); the
  two passes left 384. Where the bounds cross, the height is interpolated between the two
  pins by the allowances of their paths, and the ramp is steeper than allowed (counted as
  "nodes where a ramp did not fit").
- **Grades** (highest per class): `grade_motorway` 5 %, `grade_motorway_link`
  7 %, `grade_trunk_primary` 6 % (trunk and primary), `grade_road` 8 % (other roads),
  `grade_rail` 3.5 %, `grade_light` 8 % (footways, paths, cycleways), `grade_steps` 50 %.
- **Ramp ends** (in `bake` of `native/network.rs`): where a ramp meets its target inside an
  edge (not in a tunnel), the point becomes a vertex, unless it lies within 5 cm of a
  vertex or the two ramps of the edge meet. A bridge between two places on the ground that is too short to climb to its
  height goes from bank to bank, 0.1 m high; the heights along the edge are the ramps from
  its two ends at the grade, meeting the edge's target between them. The cut interpolates
  heights at the points it adds; simplification keeps every vertex where the grade changes,
  so heights stay linear between kept vertices.
- **Footways on the ground**, last: every vertex of a footway, path or
  cycleway on the ground lies at 0 unless it meets a deck it does not run under: footways
  beside a road ramp stay on the ground, and only a footway's edge at a footbridge's end
  slopes.
- **Lengths and searches**: each line's running lengths and positions of the rules are
  added in its own order, so that they give the same bits and files however the chunk's
  lines are grouped (one running sum over the chunk less each line's start would round
  otherwise). A vertex the rules insert takes the position of the vertex before it plus its
  distance from it. The JSON copies of a segment are parsed row by row, each text once
  (`Rules` of `native/network.rs`), for all rules that read it.
- Measured on Tokyo (release `2026-11-18.0`): 83 stretches of roads and rails, 3.3 km together, are
  steeper than their grade by more than the rounding of the heights, where a portal or deck lies a few metres from a
  junction or what a deck crosses needs more room than the way to it gives. Of the
  stretches with only a level 4.5 km of rail, 2.6 km of roads and 2.9 km of walks lie on the
  ground, 59.9, 3.0 and 12.5 km are held up.

## Bridges

`native/raw/bridges.rs`, `native/network/bridges.rs`, values in `[bridges]` of `bake.toml`. The data has a line for
the road, for each sidewalk and for each track of a bridge; the bake gives a road the width it has there and all lines of
one bridge one height, so that a reader can draw one deck. What is told apart, and why, is in
[road-construction-rules.md](road-construction-rules.md).

- **What is read.** The rows of the infrastructure subtype `bridge` of the chunk's tiles and margin: of a line its
  `lanes` tag and the source record, of a polygon the outline. They are read whether infrastructure is baked or not, and
  write nothing into the file but through widths and heights.
- **Width** (`widen`): on the stretch of a segment that has a source record (`sources[].between`) with a number of
  lanes, `lane_m` (3.25 m) a lane and `shoulder_m` (0.5 m) on either side. A width the segment states stays when it gives at
  most `widest_lane_m` (5.5 m) a lane, and where the lanes are not known. On a bridge the width goes on for 30 m beyond
  it. A `lanes` tag that is no whole number above 0 counts as unknown and is counted.
- **Carriageways of one deck** (`one_deck`): two roads on a bridge that run side by side in one outline, at most
  10 m apart and one level from one another, are widened over the strip between them, half each.
- **One height** (`share`), between the pass of the decks and that of everything else: the roads of one deck first, then the walks
  beside them, each by the height of the road at the nearest place. A walk and a road are of one bridge when they run within
  `turn_deg` (10 degrees) of one another with at most `gap_m` (6 m) between their edges along `beside` (70 %) of the
  walk's way within 50 m of a place. What goes on from there comes to that height at its grade.
- **What a bridge is built as** (a span of kind 7): the `bridge:structure` tag of the bridge's own row, by its source record as
  the lanes, else of the outline around the middle of an edge (`built_as`). An arch is one of stone or of steel by what
  `material` or `bridge:material` say (concrete counts as steel), else by its `start_date`: stone before 1860, steel from 1920
  on (`arch`). Between the two, and where nothing is said, it is a plain arch.
- **The tracks of a tram** on a deck take the height of the road beside or beneath them, as walks do. So do those of a light
  railway where a road or a walk meets them on the bridge; on a viaduct of its own it goes by no road.
- **A walk between two roads of one bridge** runs evenly from the height of the one to that of the other (`between`), and pieces of
  lines that meet on a bridge meet at one height (`joints`): so a crossing of many short pieces up on a bridge is level.
- **A walk that runs through on a bridge and a street that runs through on the ground are not joined**, whatever connector the data have
  there (`mistaken` of `native/network.rs`): else the street would climb to the bridge. Nor is a railway on a bridge with streets
  that all lie on the ground there, whether they run through or end; trams and light railways, which run in streets, are.
- **A level that only orders the drawing** (`lower_what_only_joins`): a stretch on a bridge shorter than 30 m whose
  neighbours all lie lower, a deck among them, takes their level, unless it crosses another line.
- **Same bytes for every cut.** All of it looks no farther than 690 m (`LOOK_M`), which is taken off the way a bound of
  the later pass may go, so that a height still depends only on the network within the margin.
- **In the report**: `bridge_road_width_m`, metres of bridge road with the width from its lanes, stated and kept, stated
  and replaced, and with unknown lanes; `bridge_rows_without_a_number_of_lanes`; and of the heights the "stretches whose level only
  orders the drawing".
- On the five test areas the widths and heights make the joined city files up to 0.20 % larger, the tile sets up to 0.13 %.

## Water, green and trees

- **Water** (registered as `water_areas` and `water_lines`, both
  reading the raw `water` type): the registry maps one module to one layer, so the two
  layers are two entries over one module of rules. Features of subtype `physical` (bays,
  seas, shoals, waterfalls: they exist for labels and overlap the real water) and points are
  dropped; each layer counts the other's geometry type as dropped to it, so each adds up on
  its own. Polygons are projected, repaired when invalid (each shell filled under the
  non-zero rule less its holes, [geometry.md](geometry.md)), rounded at full
  detail and given whole, one feature per input. Each tile clips them in integers, merges all
  its pieces by a union on the unit grid, and passes the result through the polygon steps
  with its border kept; holes stay holes. A merged polygon is credited to every input inside
  it (for the side file and the notice) and takes the smallest id of them (for order and the
  id file). A union that would move the border keeps the pieces unmerged in
  that tile and is counted. Water polygons carry no kind. Lines are simplified whole; the
  tiles cut them. A line has a kind from a table in the module (1 river, 2 stream, 3 canal, 4
  drain, 5 ditch; fish pass and tidal channel as 6 other; any other class 0).
- **Green** (reading `land_use`, `land` and
  `land_cover`): parks (kind 1) are `land_use` of subtype park; grass (2) is `land_use` of
  class grass and `land` of subtype grass; forest (3) comes from `[green] forest_source`:
  `land_cover` by default (subtype forest, only the level whose `min_zoom` is
  `land_cover_level`, 8 by default, the finer level; the other level is dropped as "coarser
  level"), `land` (subtype forest) or both. The default follows a comparison of the two
  sources on Kamikōchi; both stay settings. Other rows of those types are skipped and not
  counted. Each polygon is repaired and rounded whole with its kind; each tile merges the
  pieces of each kind on their own, never with another kind, so a forest in a park is two
  features. Trees mapped as points are skipped here like any row the layer does not take.
- **Trees** (reading `land`): every point of subtype tree is a
  feature of one vertex, kind 0, written whenever the bake includes the layer; each point
  goes to the tile that owns it. An area whose data has no tree points (Kamikōchi) gets the
  layer with no features. The template trees of forests are the viewer's, placed by its
  rule on its grid (`?treestep=`, 20 m) and never stored: a drawing rule and its parameter
  in the file would bind every reader to one look, and a new density would need a new bake.
  The mapped trees add 95 to 103 KB per city with trees (measured on this machine's bakes
  of the test areas).

## Walls and land use

- **Walls** (layer code 7, reading `infrastructure` and `land`): a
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
- **Land use** (layer code 8, reading `land_use`, `land` and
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
  is two features. A car park with a `level` below 0 lies under the ground: it keeps only what lies beside the parks,
  the grass and the woods of the tile (`Areas::sink`), or Hibiya park in Tokyo with its ponds and paths would lie under
  asphalt; one that lies under them whole is dropped as "underground". It needs the green layer in the same
  bake. Of other areas the level says nothing: it is an order of drawing, and squares, gardens and parks that lie on the ground
  stand below 0 too.

## Points

- **Supports of bridges** (kinds 4 and 5 of the road points): rows of class `bridge_support`, whatever their geometry, as the middle of
  their box; `bridge:support` = `pylon` is kind 5, an `abutment` is left out. With the infrastructure type `bridge` baked they stay in that layer.
- **Road points** (layer code 9, reading `infrastructure`):
  points of subtype transportation and class crossing, stop or give_way (kinds 1, 2, 3), one
  vertex each; other rows are skipped and not counted, other geometries dropped as "not a
  point"; each point goes to the tile that owns it. They are a layer of their own because
  Overture's crosswalk segments carry no tags; the points keep `source_tags`, and a game can
  use the positions without the viewer's rules. A crossing's marking (the column `marking`,
  `marking` of `native/raw.rs`) comes from OpenStreetMap's tags in `source_tags`, the first present of
  `crossing:markings` (yes marked, no none, zebra, ladder, lines and their `:` variants,
  dashes, dots, surface, any other value "other"), `crossing` (unmarked and no none, zebra,
  marked, uncontrolled and traffic_signals marked, others unknown) and `crossing_ref` (zebra,
  others unknown), using the first part of a value with `;`; stops and give-ways have
  marking 0. In the fetched data `crossing:markings` is on 6 176 of Tokyo's 16 022 crossings
  and 14 799 of Boston's 17 427. The report gives rows read by class, points written by
  kind, crossings by marking and the `crossing:markings` values counted as other.
- **Terrain points** (reading `land`): the points of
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

- **Infrastructure** (reading `infrastructure`): the
  features whose subtype is one of the types of `[infrastructure] types` (none by default: the
  layer is then not baked, is not in the default layers, and the files, headers and reports hold
  no trace of it), points, lines and areas together, each kept with its geometry (a point one
  part of one vertex of role point, a line parts of role line, an area rings of role outer and
  hole; a multi-geometry is one feature with several parts; a MultiPoint is dropped and
  counted). What other layers take stays theirs and is counted as left to them, per rule, not
  as a drop (the choice in `classify` of `native/raw.rs`): barriers of class wall, retaining wall and city wall (walls),
  transportation features of class crossing, stop and give way (road points), transit areas of
  class parking (land use) and bridge features given as lines other than class bridge support
  (the segment layer's decks: they are copies of the roads and rail on the decks, so the type
  `bridge` adds the outlines and supports). Lines and areas are simplified with
  `[infrastructure] tolerance_m` (0.5 m), rounded, cleaned and validated like other lines and
  polygons, areas repaired first (`repair` of `native/planar.rs`). The kind is the class code of the format's
  table, the type's "other" code for a class the table lacks (counted by type and class in the
  figures); `height_dm` is the data's height in decimetres, 0 when it states none. Each feature
  goes whole to the tile owning the centre of its box and is joined as buildings are. The
  report gives rows read by type and geometry, rows left to other layers, features written by
  type and geometry, with a height, with several parts, and the classes that took an "other"
  code.

## Corrections of the whole map

What the data give of a street, a deck, a house or a tree is often wrong beside what else they give of the same place. The
joined file of an area holds it corrected, which the settings and the header call the data enhancement (`[data_enhancement] enabled`; `correct` of `glb/src/corrections.rs`, called by the join and by `terrabake enhance`): every
rule needs the map with its neighbours, so a bake leaves the data of a tile and of a grid strip as they stand, and `terrabake enhance` takes a set of them as a whole. The code is in the crate
of the GLB export, whose net of lines (`net.rs`) and joints it works on; the viewer and the export correct nothing. How it is stored is
in [city-file.md](city-file.md). The work is shared by the threads of the bake and gives the same bytes for any number of them; angles come from
`native/math.rs`.

- **Input.** The rows of the joined file as they would be written, cut at the edge of the box, with the stated widths and the places of the
  data. Openings, widths and rows of trees are each found from these, none from what another correction made.
- **Streets on the ground** (`street_widths.rs`): how far each reaches to its left and to its right, by the walks, roads, rails, viaducts,
  stairs and houses beside it, one width from junction to junction; the line goes over to the middle. The rules and what they
  were measured with: [road-construction-rules.md](road-construction-rules.md#on-the-ground-in-the-joined-file).
- **Streets that go on in one another** (`shifts.rs`). Each street has the room it finds from one junction to the next. Where two or more go on in one
  another, turning by less than 30 degrees, their ends share one shift, so that the roadway has no step there: a wide and a long one has more say, one between houses twenty times
  as much, and a deck keeps its place. From there each comes to its own shift within 30 m, or by its next vertex; a piece shorter than 60 m goes the more by its
  neighbours the shorter it is. Where a road of both directions parts into its two carriageways, each begins in the middle of its half.
- **Roundabouts** (`rings.rs`): a ring of up to 32 one-way pieces, 700 m around at most, that turns one way all along and is nearly a circle. All of it reaches as far inwards, by the
  mean of its pieces, and outwards at least as far; where two roads have come together it keeps the room it has there.
- **Decks** (`road_room.rs`). A long edge of a deck is divided into parts of some 30 m (`with_points`), so that it can follow what comes and goes beside it; the file does not
  hold these points, for whoever reads it divides the edges alike.
  A deck is as wide on its way as the road on it stays the same (`deck_widths.rs`): the width it has by the outline of its bridge, or one the data state, goes on
  from a stretch of at least 60 m up to the next junction, over one as wide as its lanes that is at most twice as long as the wide one and 600 m, where it makes that no more
  than 1.75 times as wide, and over the 30 m of ground beyond the bridge. The width of a class, a guess, goes over nothing that is known; and a stretch under 30 m between two others, under 12 m at a junction, is as wide as the one nearer to its own width.
  A stated width that runs over what lies beside it is another's too. A carriageway reaches over the gap to its neighbour,
  up to 0.3 m to another carriageway, 6 m to a walk and 3.5 m to rails, and the edge they share is marked (span `beside`).
  A one-way line of an expressway whose lanes are known on its bridges alone keeps that width down to the junction where its class is wider (`ramps`).
  A road that turns back beside itself is as narrow as its turns leave it room. The first 12 m of a carriageway where a bridge parts have the room
  of the stretch behind them, for what lies beside them there lies beside the other carriageway.
- **Rows of trees.** A road wider than its class, and a walk, end where a row of mapped trees stands within them: three trees and more, each for
  12 m to either side of it, along half of the stretch; the road ends 0.6 m before the middle of the trunks of all but a quarter of
  them, and is never narrower than 0.8 of its class.
- **Carriageways that part on a deck** (`part_at_forks`). The data have them all begin at the middle of the deck of both directions. Where they part by
  less than 30 degrees and are together about as wide as it, each begins at its own half and comes back to its line within 60 m.
- **Houses over a street** (`openings.rs`). An outbuilding (a roof, a shelter, a garage) of whose outline streets and walks on the ground cover a tenth stands
  above them: 5 m are open over a street, 2.5 m over a walk, and an assumed height counts from there; one of a known height keeps its top and
  is at most 3 m thick. A building of assumed height through which a railway runs 10 m and more high up, and of which streets
  on the ground cover 0.3 and more, is a station: it stands 5 m above the street and reaches up to its tracks. A height the data know stays.
- **Houses under a deck.** A building of assumed height of which decks cover 0.4 and more ends 0.2 m below nearly all of them. One in
  which two railways end is the hall of a terminus and stays.
- **Mouths of passages.** Where a way with a tunnel or a covered span goes through the wall of a building at its own height, a mouth lies before the
  wall, as wide as the way, 4.5 m high for a street, 3 m for a walk and 5.5 m for rails, at least 0.5 m below the roof. It follows slight bends of the
  wall and ends at its corners. A mark may begin up to 6 m inside. There is none in a wall between two buildings, nor where a tunnel
  goes on beyond the wall, and a way through a building without a mark gets none.
- **Mapped trees** (`standing` of `trees.rs`). Ways are drawn as wide as their class, so one trunk in six would stand in a roadway, on a walk or on rails. A tree
  that does, or stands on the surface of a junction, in a house, in water or on a water line, goes to the nearest free place, 6 m away at most: out over either edge of the ways near by, or on circles
  0.5 m apart. Of two places as near the one farther west, then south, is taken. The ways count as wide as the widest look draws them,
  with 0.4 m for the trunk; decks 8 m up and higher do not count. Where a kerb and a walk leave less room than a trunk needs it stands at the very
  edge of the walk. A tree without any such place is left out. The model look draws trails wider on a mountain, land over
  400 m: the bake has no terrain, so the highest elevation the terrain points name decides that.
