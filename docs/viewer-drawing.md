# The viewer: what is drawn

Meshes and layers of the viewer, the terrain draping, road markings and the drawing
order. The page, the reader and the address parameters are in [viewer.md](viewer.md).
Every module named here is pure functions tested under Node, except `main.js`, which
builds the three.js meshes from their buffers. Widths, heights and colours in the viewer's
tables are starting values, judged from pictures.

## Roads and rail

`segments.js` (`segmentGeometry`) builds the road and rail geometry.

- Width: each segment is a strip along its line, as wide as its width span or its class's width in a table of the viewer
  (`segmentStyle`: motorway 20 m down to path 1.5 m, rail 3 to 4 m), half that width where the segment is one-way
  (`halfWidth`), because two carriageways are two one-way segments, which overlapped at full width (336 of Tokyo's 339
  motorway segments are one-way).
- What the bake has corrected (the header's `data_enhancement`) the viewer draws and works nothing out of its own: how wide a road is, where
  its line runs, which edges of a deck another goes on beside, where a mapped tree stands, on which level a house. A file without it is drawn as its data
  stand. Of a line that enhanced tiles have in pieces the corrections are put together as its pieces are (`drawnOfPieces`). The rules are in [road-construction-rules.md](road-construction-rules.md#on-the-ground-in-the-drawing).
- The lines of the data and those that are drawn (`road-room.js`). The spans of the corrections (`CORRECTED` of `reader.js`) are taken off the layer
  (`asMapped`): where lines meet, which go on into one another, how wide the ground is made level beneath a street and on what ground a deck stands
  is asked of the lines as the data have them, the layer `layer:segments`, so that none of it changes with a house or a tree beside a road. From both comes the layer `fitted`
  (`drawnRoads`): the long edges of decks get a point about every 30 m (`withPoints`), for what comes and goes beside a deck changes there; a line or a stretch of it is moved to its left
  by what `shift` says; the corrected widths take the place of the others; and `joined` are the edges beside which a deck goes on. The points a line has in the data
  are found again in it by `added` (`withAdded` of `meets.js`).
- How exact. A shift is told in centimetres, and between two of them it goes over evenly along the line. How many lanes a road has, where a pier finds room and whether a
  slit on a deck is closed are decided at a limit on which widths of whole decimetres often stand exactly, so that a hundredth of a millimetre more or less can give another picture:
  the viewer and the export work it out in the same order.
- Joins are mitred (`miters`, the mitre limited to 2.5 half widths). Where the outer corner of a turn on the ground would so
  stand out by more than 0.5 m (`ROUND_M`), the strip goes round it in a circle: the line has its point there three
  times (`withRounds`), and the inner corner stays (`roundEnd` of `roads.js`). How lines are cut where they meet is
  below, under [Where lines meet](#where-lines-meet).
- Stretches: the edges of a part are grouped into stretches of the same state (tunnel,
  bridge, indoor or covered, width span, and place); every vertex stands at the height the
  file gives it (`zs`), and each stretch is drawn one of three ways by its heights:
  - On the ground (both ends at 0): a flat strip. All of them go into one buffer whose
    triangles are sorted by level (the `order` span) and then class rank, so that one draw
    keeps the order separate meshes had: the fragments of one draw are written in
    primitive order. On the test areas' views, one mesh per class took 12 to 76 draw calls
    per view and one buffer per kind of draw 9 to 44 (measured on this machine; the count
    grows with the layers drawn).
  - Above the ground: a body with its top at the file's heights and sides. A bridge
    span's top is tinted a quarter toward brown (`bridgeTint`) and has an underside the
    deck thickness of the file's height settings below the top (`deck_thickness_m` 1.5 m,
    `light_deck_thickness_m` 0.6 m for footways, paths, cycleways and steps; the viewer's
    own values when the header holds none) and, on roads and footways, a parapet of 1 m on
    each edge (rail decks have none: the tracks of a viaduct are separate lines side by
    side). The lines of one bridge are one deck (`joined` of `road-room.js`): where the file says that a walk, rails or another carriageway go on
    beside an edge, a kerb or nothing stands between them, the carriageway lies 0.12 m
    lower, and the walk stands on the ground under its road (`carriedBases` of `drape.js`), not on that under its own
    ends. A raised road or rail stretch without a bridge span (a ramp) has sides down to
    the ground, while a raised footway, path, cycleway or steps stretch is always a thin
    deck, open below.
  - Below the ground outside a tunnel span: a trench, its floor at the file's heights
    between two walls up to the ground, closed by a dark portal face where it meets a
    tunnel span or ends more than 5 cm below the ground without another trench going on, with a
    strip at height 0 over it that opens the ground (see the drawing order).
  Bodies, trenches and portals share one buffer, drawn flat-shaded like the buildings.
- Piers (`placeAll` of `piers.js`): one row for all lines of a deck, in the middle of the whole, where its underside is
  more than 3 m up. The decks that touch at one height are one; the widest of its lines places them, of two alike always
  the same. Over water they stand at the banks and on islands, and a longer way is divided into equal spans of at most
  90 m (roads), 60 m (rail) or 45 m (walks), over water wider than 300 m of 45 m (`PIER_SPAN_M`); on land every 30, 12
  or 15 m along the line, counted on where its width changes, rails above a street every 30 m too (below). None stands
  on a road, walk or rail beneath, on the ground (`ribbonsAt`), on a lower deck, on a ramp or in a trench, over the full
  width of each and 0.8 m beyond it (0.2 m beside a raised walk): the free places across the deck are looked for, and
  the pier stands beside what is there, is narrower or becomes two columns. Where two carriageways of 6 m or more run
  along beneath and their drawn edges leave no strip or overlap by up to 1.5 m, it stands on the line between them, 1.5
  m wide (`SEAM`). Ramps and trenches come with the decks (`spacing` 0: no piers of their own), so that their heights
  count: one that lies over the deck takes nothing away. So do the outlines of the surfaces of crossings on decks (no
  `lanes`), for these fill corners and slits between the lines: columns keep off them, and heads end at lanes alone.
  Above a ramp or a trench a pier without room is looked for up to 8 m farther along too (4 m where the step is shorter).
  - **Rails above a street** (`railStep`): where a carriageway of 6 m or more that runs along reaches beneath the whole deck at
    most of the five places 30 m apart around one, the piers stand every 30 m, the first of a line 15 m in. Each stands
    where that of a track beside it does, up to 15 m along and 10 m across, a little off the middle of its own deck if
    need be, else at its own place or up to 12 m farther along, and none with roads that cross beneath within 15 m both
    before and behind it. Such rails count as hanging from 50 m on, for one column missing in a row is seen.
  - **Head** (`HEAD`): a pier on land under a road or rails wider than itself ends 1.2 m lower, and a box as long as the
    deck is wide lies on it, its top at the lowest underside of the deck's lines; two columns carry one together. It
    keeps 4.5 m of room above roadways, ramps and lower decks: there it is lower, 0.5 m at least, or ends before them,
    and where neither is possible there is none. Walks, piers in the water and those at mapped supports have none.
  - **Rows of frames** (`ROW`, `frames`), the exception for rails that follow a street whose very middle is a trench
    with lanes: along each trench a metre deep and more the cut across the street is asked every 5 m (`streetAt`). A
    frame may stand where a track runs along above the trench, or tracks on both sides of its middle, a carriageway of 4
    to 16 m lies beside it on both sides, the trench is the middle of the street within an eighth of its width, and a
    column of 2.2 m has room 0.8 m behind either outer kerb: in no house and 2 m off any, in no side street and 3 m off
    its edge, with 4.5 m below the beam for all that crosses. Where that holds for 60 m and more they stand every 30 m,
    and on along the tunnel a trench goes on as (such lines come with a negative `spacing` for this alone). A walk at
    the kerb takes no room away. The beam is an eighth as high as the street is wide, reaches 0.4 m past the columns and
    ends at the underside of the lowest track; tracks up to 6 m higher stand on blocks upon it. Between the frames of a
    row and 30 m around them the rails have no other support.
  - **Hanging decks** (`hold`, along the deck and on where a line goes on): all other piers without room are left out,
    unless a road or rails would hang over 60 m from one support to the next. Then a place up to 12 m farther along is
    taken, one with roads that cross beneath the deck within 15 m both before and behind it (`AMID`) only after all
    others, or a pier off the middle of the deck, 2 m from any house. Above a ramp or a trench the width beneath is held
    in doubt after that, for the file often gives a ramp that of the whole street: a pier stands clear of the lanes of
    its class or up to 0.8 m into their edge, and last where it would if nothing ran beneath, under rails above a street
    only from 90 m on. The place farthest from any support comes first, and no more of them than it takes, 12 m (rails)
    or 15 m from the next at least. Within a house none is looked for.
  - What lies around a place is looked up once for all that is asked across the deck: the ribbons and the decks by
    squares of 40 m, houses and water by `waterTest(...).around`. A gap is measured again only when its turn comes and a
    pier has come near since.

  One instanced box each, 1.5 m along the deck (1.2 m on rail, 2.2 m in a row) and 40 % of the deck wide on land, 70 %
  in water, at least 2 m. The rule uses the file alone, so every load places the same piers; it stays in the viewer and
  is not stored, since a game builds its own structures from the heights and widths. A pier stands in no building either
  and touches the wall of none with a corner (`inHouse`, asked at its middle and at both ends of it along the deck), but
  it does in the street beneath a station that stands above that ([Streets and
  buildings](#streets-and-buildings-in-one-place)).
- Bridges the data say something of (`bridgesOf` of `arches.js`, the span kind `structure` and the road points
  `bridge_support`): the decks that go on from one another are one chain, and what lies beside it at its height is a
  part of it. A bridge of arches gets one body, as wide as its whole deck, in the buffer of the decks: piers at the
  mapped supports, else every 2.5 heights of the deck (old stone 30 m at most), off roads, tracks and houses; between
  them side walls down to a half ellipse, or, where an arch is longer than 60 m, ribs with posts, whose piers stand at
  the banks when one arch reaches over the river. Piers in the water have pointed ends. An upper storey stands on
  columns on the deck beneath. Plain decks have their piers at mapped supports and, between these, no others; under
  cables none stands in the water; those of a tagged beam bridge on land stand 2.75 heights apart. All ways of a bridge
  of a known kind stand on the ground of its longest one (`rides`, by the places of the data). Values: `ARCHES`. Arches of steel are longer and
  always on ribs; a bridge that carries a second storey, or stands high over wide water, is taken for one unless it is
  of stone. The rise of an arch ends above the water at every point of its opening. The walks of a bridge of a known
  kind have the colour of the bridge. The GLB export draws the same (`arches.rs`).
- Junctions on the ground (`junctions.js`): where three or more arms of streets meet, a surface of their own lies over
  the ends of the ribbons: a fan of triangles from the middle through the ends of the arms and the rounded corners
  between them (3 to 7 m), in the colour of the road of the highest class. Every arm begins at its own line, where that is drawn; two that
  go the same way over a metre apart are the carriageways of one street, nearer ones a road mapped twice, where no surface is laid. An
  arm whose next junction leaves less than 3
  m of road between the two is laid out as far as that, so that a cluster is one surface; what lies between its roads
  stays as it is, but for the middle of a crossing of two divided roads (`crossed`): each of its four corners reaches a
  third past the middle (`PAST`), so that they cover it. Where two arms go straight on and their edges lie more than 0.1 m apart, the outline has
  one point more: along the edge farther out up to the junction, and from there over to the other within the length of a taper
  (`stepAt`). Its key in the drawing order is over all roads and under the rails of its level. Its points lie there
  twice and each triangle has one of each pair, by which no shader takes it for a ribbon and draws lines on it. Where a
  ramp begins at the junction the surface climbs with it, and as a ramp is drawn after the ground its start is laid once
  more over it, without lines (`rampStarts`). Where a deck begins within 20 m of the point the surface reaches as far as
  its corners and is as wide as it (`deckOf`). Where two streets part at a narrow angle the needle of ground between
  them is paved from its tip to where it is 1.5 m wide, at most 100 m from the point (`noseOf`); two that run on beside
  one another with less between them keep their strip, and so do two of which one lies over `LEVEL.face` higher.
  Junctions in tunnels and at trenches have none.
- Crossings on decks (`deck-floor.js`, `deck-plate.js`, laid by `layPlates` of `segments.js`) are one surface in place of the pieces of
  their roads. Junctions on decks count where two arms make a corner of 30 to 150 degrees (`deckJunctions`); those within 30 m
  and 2.5 m of height of one another are one cluster. A piece between two of its points belongs to the surface up to 30 m, an arm up to
  where its edges leave those of the others, at most 25 m, and what is left of a line between two of them when shorter than 8 m. The
  outline is where a field on a grid of 0.5 m is 0 that says how far a place lies from the nearest edge, which is exact along straight
  edges (`Plate`): slits narrower than 2.2 m between roads, or within 3 m of one between a road and a walk, are closed, holes up to 10 m²
  filled. Its height is held 0.02 m beneath every arm that leaves it and 0.06 m beneath tracks, and runs evenly between.
  The surface has the colour of its widest road and no lines, an underside and, where nothing goes on 0.6 m beyond
  the outline, a side with a railing (`bare`). The roads are not drawn there (`hidden`) but for a lap of 0.25 m, their railings
  and lines end with them; walks within 2.5 m follow the surface (`drapes`), one that crosses it is left out, and tracks run over it.
  A ramp that leaves at a narrower angle gets no surface: its deck lies over the other's. Points lie in pairs, as the
  shaders of the bodies ask.
- A walk on a deck is left out where both its edges lie in a road or in tracks that meet it, which lie over walks on the ground too
  (`uncovered` of `segments.js`: what is left ends along the edge of the road), and so are its kerbs. Elsewhere it lies 0.03 m
  over other decks. Tracks of trams and light railways lie 0.09 m higher on a deck than their line, over the surface of a crossing they run through. The edge of a deck within another, of a road
  or a railway, has no railing (`within` of `joints.js`), and a railing shorter than 2 m between two gaps is left out.
- The floor of a crossing on a bridge: what its surface, walks and tracks enclose, up to 150 m², and slits farther from the roads are floor
  in the colour of a walk, 0.06 m beneath them and 0.3 m on under them. No railing stands where a deck, the surface or
  this floor lies 0.75 m beyond an edge. Both are worked out once for the whole map, for the widths of the two looks that share their
  bridges and for those of the plain look (`plain/floors` of `prepare.js`), since a part of the map holds only its own lines and those
  they meet (`floorsOf`). In the natural look that is 14 surfaces with 7 240 m² in Boston, 14 with 6 410 m² in Tokyo, 10 with 3 890 m² in Osaka and
  11 with 3 140 m² in Bangkok. Blocks of 2 m that lie within a surface and are even to a centimetre are drawn as one (`even`), which leaves
  35 000 to 76 000 triangles an area, undersides with them; it takes 0.1 to 0.3 s in one thread.
- Lane lines of the natural look (`lanes.js`): its shader paints them on the ribbons, dashes of 5.2 m every 10 m. They
  are counted between two openings, which are the ends of the surfaces of the junctions, so that a dash or a gap lies in
  the middle and no dash is cut at either (`runsOf`); where less than 20 m lie between two there is none, nor on a road
  under 5.5 m wide. A road in one direction, on the ground and on a deck, is a kind of its own (`oneway/…` of `paints.js`), told to the shader by the lowest bit of the
  green of its colour (`oneWay` of `natural.js`): it has dashes between lanes of 3 m, two to six of them; a broad road of both directions has a whole line
  in the middle and dashes for two to four lanes a side. A vertex carries the place in that count in the third byte of its colour (`laneAt`, 63: no line).
  All corners of a triangle must tell one count, since the card takes it from one of them: where it changes, the line
  has its point twice. On decks they are counted along each edge by its place on the map.
- Tunnels, indoor, classes: tunnel stretches are hidden; with `?tunnels=1` or the switch
  they show as translucent ribbons (opacity 0.45) at height 0 that buildings still hide.
  Only the first request for tunnels in a loaded window builds the ribbons, projects
  them onto terrain and creates a mesh. It honours the current class filters. Following
  toggles reuse that mesh until a new window replaces the map.
  Indoor stretches are left out unless `?indoor=1`, which draws them as a
  strip at their height, never below the ground. A covered stretch is drawn as any other: what covers it, a roof, a
  building or another deck, is drawn too or is not mapped, and a shopping street without its street would be a gap in the
  map. It is left out (`enclosed` of `edgeStates`) only where the cover hides it: in the ground, and up in a building,
  where it has no bridge span. Classes (and the groups road and rail)
  can be hidden with `?hide=` or the switches under **Roads** in the bar; a switch
  leaves the triangles of a class out of what is drawn, by a class id per triangle
  (`leaveOut` of `visibility.js`).

### Where lines meet

A line is drawn by itself. Where the data joins it to others and that leaves a fault one sees, its ends are cut so
that it looks joined; everywhere else they stay as they are.

- **Meeting points** (`meetingPoints` of `meets.js`, worked out once for a map after its tiles are merged). The
  file names none, so they are found by place and height. Two lines meet where an end of one lies on a vertex of
  the other or within 1 m of the middle of one of its edges, because the bake simplifies lines to 1 m and drops
  the vertex of a line that goes straight on through a junction; up to that distance 99 % of such ends are
  joined in the data of the five test areas, beyond it hardly any. Two decks that cross in the middle of their
  edges at one height meet there too, if they are also drawn at one height: each stands on a ground of its own.
  Heights may differ by 0.3 m: in the files they are the same to a decimetre or metres apart. An end cut at the
  border of the loaded tiles is none; a vertex that is there twice is one, and a line does not meet itself
  within 10 m along it. What does not meet by these rules stays apart: nothing is made up over a gap.
- **Who goes on** (`Joints` of `joints.js`). Of the ways that leave a point two go on into one another: a line that has
  no end there, or two ends, by the higher class, then by how straight, how equally wide and how wide they are, so that
  the widest is not cut to a point along two narrow ones. A single road that ends among walks is not cut for them, and
  raised stairs begin at the edge of a level walk instead of going on over it into one another. It is chosen once, by
  the places and the widths of the data, for every look and for what lies and what stands (`withChosen`). Two ends that turn by
  more than 45 degrees go on into one another only where all else at the point is of a lower class and everything there
  lies on the ground, as a street goes round a corner at which a lane leaves it. Of choices alike the direction decides,
  not the order of the lines, which a tile set has otherwise than a joined file.
- **Two ends that go on** are cut along the line that halves the angle between them, as inside a line, with the same
  limit; on the ground they go round a sharp turn as a line does, both as wide as the wider one (`goesRound`,
  `rounded`), and so does a stretch whose width changes in one. Ends that lie side by side, less than 35 degrees apart,
  stay square, and so do two that turn so little that no gap over a millimetre opens at their edges. Where the two are
  not equally wide the line they share is slanted against the wider one only as far as the narrower one would else stand
  out beside it, so that the wider one has no corner thrown out and none taken away, and up to a turn of 45 degrees the
  narrower begins as wide as the wider and comes down to its own width by 1 m on either side in 2 m, within 12 m at the
  most, and so does a stretch of a line whose width changes (`inner`), a road by 1 m in 4, within 20 m, a deck by 1 m in 12, within 40 m, and so does a deck that goes on in
  another where nothing else meets them, as far as its first edge goes; before a bridge it comes to
  the width of that, wider or narrower, but not where a walk or rails go on beside the bridge, and the bridge ends square: on the ground its own strip runs on unchanged, on
  which the natural look paints its lines, with a wedge on either side. Such a beginning ends at the next bend of the
  line, or that would be drawn straight, and its first square cross-section stands beyond the seam. There is none where
  a deck begins, whose parapet would stand slanted there. Beside another deck (`joined` of `road-room.js`), where only a
  kerb stands, a line is wider only within 20 m of a joint and on the side where another line leaves it there
  (`beside`): farther out it would run into the open. Where it would come down by more than 9 m on either side the ledge
  stays, on the ground and on decks: such a wedge lies over what stands beside the road. A walk does not widen to a
  road; of decks the wide one is then closed on either side of the narrow one.
- **Every other way** is cut where each of its edges leaves the two that go on. On the ground it reaches half a metre in
  under their edge and takes the height of the ground there from them, each of its corners its own ([Level
  roads](#level-roads)), so that no slit opens on a slope; no way is cut farther than it is covered, at its middle and
  all along the cut, nor past a bend of its own that its straight sides would leave out (`bendIn`); a line that rises
  from the ground counts as covering it only up to there (`sure`); an end that meets a line where that turns sharply and
  changes its width stays square; an edge that would meet the other's only far behind the point ends square there; it is
  slanted by at most 2.5 half widths and else reaches in farther. A deck ends on the edge itself, so that no surface
  lies twice. One that is cut far more slanted follows that edge, its cross-sections square to its way and growing to
  its width, for at most 160 m, and only as far as the edge lies beside its own line, no farther to the side than the
  two are wide; where the other line ends before the edge is left, it has its whole width from there on. Two decks that
  run side by side, of which one climbs more than half a metre away from the other, are two again from there on, each
  with its parapet. No square cross-section stands so close to a bend that it would cross the slanted one there
  (`tooNear`), or the strip would lie over itself. A line counts as covering only as far as no other point can cut it
  (`sure`), so that two that lie on one another are not both taken away; the same deck twice is left whole.
- **What stays as it is** (`withChosen`: `joined`, `square`), decided once from the file and the ground under
  every line by itself, so it is the same in every look. Railways are drawn line by line, whatever they meet. On
  the ground an end stays square that lies closed under what it meets, as most side streets and walks into a
  road do; it is cut where one of its corners would stand out or where it lies slantwise over a road of its own
  class (`gapes`). A point off the ground is joined, with all its lines, only where they have a fault when they
  are drawn by themselves: a notch of over 10 cm at a bend, a step of over 15 cm, a parapet or the dark end of a
  trench across the way, a corner that stands out (`better`). And only if the joint brings none of its own:
  every edge leaves the others or runs along on them, no line climbs more than 4 cm in a metre further to meet
  another, no walk is drawn up into a roadway by more than half a metre, and no deck comes down by more than 9 m
  on either side. Where a point is not joined every end there is square, with its parapets. The looks move and
  widen the lines, so the joined points off the ground are looked at once more as they are drawn
  (`withoutBreaks`, the step `fitted/cuts` of `prepare.js`): one at which an edge has left the others' far behind
  the point is given up in every look, since that edge would stand out beside an outer edge that ran on. So is
  one whose edge comes out just where one piece of the way beside it follows another (`wary`): it turns on a
  hand's breadth, and the outer edge often has a kink then. And where a deck that is held at one end would come
  to lie more than 0.35 m farther from what it meets at its other, that other end stays on its own ground
  (`hangingLines`). A stair that would fall by more than 0.6 m along a slanted end keeps its square one
  (`falls`). Last, every joint off the ground that is left is judged by what is drawn (`verdict`, `judge.js`):
  its lines are laid out on a grid of half a metre, by themselves and joined, and it is given up if it takes
  away more than 0.25 m2 of deck or road that was seen (a hair's breadth along a seam is none, nor the corner of a
  square end that stood out beyond the other way), lays more than 0.5 m2 of a line over itself, adds more than
  0.75 m2 of steps between its lines, or leaves more than 0.75 m of an edge open: without a parapet where none of
  its lines goes on, or with only a kerb, as beside another deck, where it has moved by more than 0.4 m or was
  guarded by a parapet within the deck that is left out now. What lies on the
  ground is always seen, since it is pulled toward the eye, but a raised surface only above the drawn ground
  (`groundAt`): the first metres of a ramp often lie under a bulge of it, and the square ends of the roads on the
  ground reach over them.
- **Around decks.** Parapets, and the walls of trenches, are left out where another way comes in (`mouths`), and a way
  has none along the edge it follows. Where a point is not joined its decks lie over one another, and a parapet of the
  one would stand across the lanes of the other: it is left out as far as it runs within the width of a line that meets
  its own, by more than 0.3 m, no more than half a metre higher or lower, and within 60 m of the point where they meet
  (`within`). Of an end that is cut only what is drawn as wide as its line counts. So the outer edge of the whole keeps
  its parapet, and two spans side by side that do not meet, or meet farther off, keep all of theirs, however little lies
  between them. Kerbs stay. The side of the deck has the colour of its lanes there, for all that shows of it is a step
  of some centimetres, and a line of concrete so thin would blink. The part of a joined end that the next one leaves
  open below has a face, as a ramp under the first metre and a half of a bridge. A pier is left out where the end of its
  deck is cut away.
- **On terrain** the ends at a point have one height, since each stands on the ground there, but a deck that
  goes on over the point has its base from its own ends. What begins on it takes its base there as an anchor
  (`heldOf`, `segmentBases`), unless it is too short to climb there: then both stay as they are, apart. From the
  height of the edge it is cut at a deck comes to its own over ten metres for every metre between them
  (`climb`), or by its next vertex where it is steeper itself. A stair that climbs from the middle of a deck
  begins there. A ramp that leaves a road on the ground begins at the height that road is drawn at, the ground's
  under its middle (`levelAt`), level from edge to edge. The corners of an end stay at the height of the point
  where what they meet falls away steeply.
- **Over the cuts** a junction of streets on the ground has its surface (above). Two ends that go on into one another beneath it are not cut
  nor widened, for its outline leads the one width into the other (`paved` of `joints.js`); without that, widths that differ from stretch to stretch
  add a tenth to the ribbons of Osaka. A side that comes in is cut as elsewhere.
- **The looks.** The cuts are worked out for the widths of every look that shares a geometry, with the same
  cross-sections, and carried by the way a vertex goes to its place in another look; so every look must have the
  same vertices, and openings lie at the same places in all. The lines of bridges and of streets lie beside their places in the data (`road-room.js`); where two ends are joined each comes over to the middle between
  them by a metre in ten, everywhere else they stay where the file has them.
- **The markings** of a road end where its strip is cut and bend with it.
- **By which thread.** Where the lines meet, who goes on and how wide each may be needs no ground and is worked
  out with the layer (the step `layer:segments` of `prepare.js`); what is joined, and each thread's part of the
  roads with the joints of its own lines (`tablesOfParts` of `meets.js`), once the ground is there
  (`fitted/cuts`). The cuts on the ground are most of all and simple, two ways or a side against a level strip,
  so they are worked out in plain numbers (`GroundCuts` of `joints.js`), those off the ground by `Joints`; both
  give the same, which a test holds them to.
- The vertices of a cut strip lie in pairs like all others. A shader takes the way and the width of a ribbon
  from one corner of each triangle, so the last piece before a slanted end is numbered to take it from the
  square cross-section (`piece` of `roads.js`). What fills a wedge or the bend of an edge uses the vertices of
  one side alone, by which the natural look draws no lines on it.

## Water, green and template trees

- `water.js`: water polygons triangulated with their holes (islands stay open), water
  lines as ribbons as wide as their kind (river 12 m, canal 6 m, stream 3 m, drain and
  ditch 1.5 m), one water colour. Polygons of every flat layer (water, green, land use,
  flat structures) and roofs are triangulated by three.js's `ShapeUtils.triangulateShape`
  with each outer ring and the holes that follow it (`polygonsOf` in `mesh.js`).
- `green.js`: park and grass in one colour, forest in a darker one, and the template
  trees. The template trees are the viewer's own rule, not part of the format and never
  stored, so the file stays small:
  - The grid step S comes from `?treestep=` (metres, 20 m by default, a whole number of
    the file's units; `params.js` turns it into units and refuses any other value),
    counted from the file's coordinate origin, so files that share a coordinate system
    share one grid.
  - In 32-bit integers only (`treeCandidate`): for grid cell (i, j), negative ones
    included, h = mix32((i·73856093 mod 2³²) xor (j·19349663 mod 2³²)) (`mix32`, the
    MurmurHash3 finaliser), a candidate at i·S + ⌊(h mod 65536)·S / 65536⌋,
    j·S + ⌊⌊h / 65536⌋·S / 65536⌋, kept when it lies in a forest polygon by the even-odd
    rule over its rings (edges bucketed by grid row, `placeTrees`), with a size of 0.8 +
    0.4·(mix32(h) mod 1024) / 1024.
  - The viewer also leaves out a tree on a drawn road, rail or trail ribbon (its half
    width and 0.4 m for the trunk), on the surface of a junction, on a water line ribbon, on water or in a building
    (grids of edges and polygons: `ribbonClearance`, `inRings`, `polygonClearance`).
  - Trees are one `InstancedMesh` of an indexed cone and trunk, 8 m tall at size 1. The rule has
    no second copy; the viewer's tests pin the candidates of a few cells as fixed numbers.
  The plain look does not draw the mapped trees of the `trees` layer, and no look the points of
  the `terrain_points` layer.
- `trunks.js`: the mapped trees (`standingTrees`, the step `trees` of `prepare.js`, once for all looks) stand where the file has them. The shape and the tone
  of one come from the place it is mapped at, to which the file tells the way back of one the bake has moved, so that it keeps the shape it has there.
  The surfaces of the junctions near forests, with their needles, are rings no template tree stands in (`pavedRings`, the step `trees/rings`).
- The forests of the natural and the model look stand on grids of 4 and 2.5 m (`siteWoods`, `crownPart`). A cell that a paved area
  begins in holds no tree either (`edgeReach`), or trunks would stand some metres inside a pitch or a parking lot.

## Land use, walls and infrastructure

- `landuse.js`: land use as flat surfaces with holes open, one colour per kind
  (residential, commercial and industrial share one; rock grey, scree a lighter grey,
  glacier white), in two meshes: the base kinds under park, grass and forest, the surface
  kinds (sport, playground, plaza, parking) over the forest; within a mesh a higher kind
  code is drawn later. The viewer leaves out a template tree on a surface kind whether
  land use is drawn or not (`surfaceClearance`).
- `walls.js`: walls as thin bodies standing on the ground along their lines (`wallGeometry`): a top at the wall's
  height, two sides to the ground, end faces on an open line, and a miter at every vertex (a closed line joins its last
  edge to its first). A wall without a height above 0 is not drawn, nor one that runs along the edge of a deck over most
  of its length and over water: that is the parapet of the bridge, which the deck has already (`parapetWalls`), up to 8
  m from it where 60 % of the wall lies over water. As wide as the kind's width in a table of the viewer (wall 0.4 m,
  retaining wall 0.8 m, city wall 2.5 m); stone for city walls, concrete otherwise; flat-shaded like the buildings, all
  in one draw. A cliff is no body (`cliffGeometry`): it is a dark rock-coloured band 2 m wide lying on the ground along
  its line, a flat layer cut to the terrain when there is one, in one draw of its own.
- `infrastructure.js`: the large structures of the infrastructure layer and nothing else
  (`infrastructureGeometry`). Areas of the types bridge, pier and quay and of the class
  platform are flat polygons with their holes open, in one colour per type, a flat layer
  cut to the terrain (drawn over water, under the ground ribbons); lines of the types power
  and aerialway are thin ribbons (0.6 and 0.5 m wide) hanging 18 and 10 m above the
  ground; points of the classes power tower and pylon and of the type tower are square
  columns 1.6 m wide, as high as the data states, else 30 m (power tower), 20 m (pylon) or
  25 m (tower); lines and columns are flat-shaded like the buildings and lifted onto the
  terrain. Every other feature (benches, lamps, bollards, hydrants, signs, power poles,
  airport surfaces, ...) is read and counted and draws nothing: the viewer only shows the
  file. The counters are `window.viewerState.infrastructure` (`read`, `areas`, `lines`,
  `towers`, `not_drawn`); `?layers=` names `infrastructure` to draw it.

## Buildings

`mesh.js` (`buildingGeometry`): each building is its outline extruded from its lower height (`min_height_dm`, at most
its height) to its height (`height_dm`, 10 m when the column is missing): two triangles per ring edge for the walls
(holes get inner walls) and a flat roof triangulated with its holes left open. No normals are stored: the material
shades each face flat. In the plain look walls and roofs are of a grey that brightens with height up to 150 m, or with
`?colour=height-source` one colour per height source (roofs lighter), with a legend. On terrain a house reaches from the
lowest ground along its outline to a level roof a storey above the highest ([On a slope](#houses-on-a-slope)). The
buildings are triangulated in groups by the 2 000 m square of the system's origin that holds their box centre
(`featuresBySquare`, see [viewer.md](viewer.md#reader-and-tile-sets)). Roofs of four corners are drawn apart from the
others.

### Streets and buildings in one place

An outline and a street or a deck often share a place in the plan and lie at different levels. The bake has told them apart, and `openings.js` reads it:

- **Over a street** (`withOver`) stand the roofs and stations the file names (the first number of the list a house has in `spans`) and whose foot (`min_height_dm`) is above the ground; 2 is a station on a
  viaduct. One that ends under a deck is a house like any other, of the height in the file.
- **A marked passage** (`mouthsOf`) has a dark face before the wall of its house, where the file has it (the numbers after that), as a line along the wall, its height
  over the ground and how high it is. It has the class of its way, with which it is hidden.

On a slope a roof over a street moves up as a whole, so that 2.5 m stay open at its upper end, and has no wall down to the
ground; a station stays beneath its tracks (`over` of `withOver`, `buildingStands`).

A building has walls and a roof alone, and the model look draws both from outside only. So a face of concrete closes each roof
and station over a street from beneath (`undersidesOf`). It lies among the bodies of the decks, and so do the mouths; in the
export it lies with the buildings.

## Visible geometry

`visibility.js` keeps an ordered source and a reusable output buffer for each
large layer. It tests bounding boxes against the camera after updating its
projection. A box intersecting the frustum keeps its entire range. On shadow
refreshes the light volume also keeps any intersecting casters. The shadow
receiver uses the ground's selected indices. Primitive order within flat
layers is unchanged.

Trees and piers are grouped in 128 m cells by the translation of each
instance. Bounds include the whole transformed template. At least 64
instances or 4,096 triangles trigger range selection. Below 16,384 triangles
the index runs cover 64 triangles for road and rail class meshes and 256
elsewhere.

Larger meshes use 320 m cells. The first vertex assigns a triangle to a cell.
A 40 m allowance beyond each side keeps neighbouring triangles together.
Every vertex contributes to the actual bounds, including long spans outside
the cell. Successive visits to a cell are separate ranges of the original
indices. A visibility bit per range lets the viewer test each cell once and
still copy visible triangles in source order. Cached output offsets let a
change start in the middle of a buffer. Uploads stop at the end of the active
indices or matrices. A shorter draw with an unchanged prefix needs no upload.
These sizes affect rendering only. The class filter counts excluded triangles
before allocating a typed array and keeps the original indices when the
filter excludes nothing. Changes reset pier bounds.

When relief detail is on, the viewer checks the highest vertex of each
styled mesh. Up to 160 m, even the largest colour variation (210.6 m) stays
below the first elevation ramp at 380 m. This shader variant keeps slope,
rock, vegetation, noise and lighting. Other meshes retain the full altitude
calculation. The two variants have separate program cache keys.

### From afar

- `detail.js`: a simpler shape stands in where what it leaves out covers at most a pixel (one
  and a half on a screen with more than one pixel to a unit), by the distance of the camera and
  the height of the picture in pixels.
- On terrain, the ground, the flat layers and the road ribbons have a second level (`~far` in
  `prepare.js`): squares twice as wide and none cut finer, road points within 1 m, no road faces under 2 m. Every
  block of 32 by 32 squares is drawn in one of the two (`Levels`) by its own error, what 99 % of
  its full ground lies within, at least 1 m. Both levels part along the same lines: triangles by
  their middle, road pieces by the middle of their edge. Narrow walls hang from the borders of
  the blocks (`withSkirts`), so that no gap shows between two levels. The second level is made
  after the first picture, and not for a map drawn light, whose memory it is not worth.
- Houses up to 10 m in size are meshes of their own, left out by the same rule; before that, from
  three quarters of the distance on, each shrinks into the ground.
- Walls are selected by the cell and the way they face; those facing away from the camera are
  left out of the picture, those facing away from the sun out of the shadow maps.
- A ground triangle covered by one colour is drawn whole, however the polygon was divided.
- Shadow maps move by whole texels, and from afar cover the whole map and stand still, so that
  shadows do not flicker while the camera moves; the natural look draws one of its two a frame.

### Fog

`fog.js` says how far one sees, in every look and for the shapes of a GLB of a map.

- **Where** (`fogOf`). At the nearest the fog is whole 1.5 km from the camera (`NEAREST_M`), or four times as
  far as the target or five times as far as the camera stands over the ground, whichever is most: so it
  begins well behind what is looked at. The last two count from 375 m to the target or 300 m of height, and
  a map seen from afar is seen whole. Up to half the way (`CLEAR`) it is clear; then the fog closes by a
  `smoothstep`.
- **Less of it.** `?fog=` and the slider take percent: the distance is divided by it, so that 50 is twice as far
  off from any height. It is never nearer than at 100.
- **What is left out.** The camera's far plane lies where the fog is whole (`farPlane`), so the cells
  behind it are not selected. The wider view a selection is kept for (`HeldView`) reaches 1.1 times
  as far, and is given up when the far plane comes nearer by a fifth.
- **Its colour** at the end is that of what lies behind the map, or what is left out would show as an
  edge before the sky: the sky in the natural look and the backdrop in the model look, both by the line of
  sight, in the plain look one colour, or with relief the gradient over the height of the picture
  (`plainFog`, `SKY`). `inFog` puts the text of a look's fog into a material.
- In the natural look the edge of the map lies in haze when seen from low, no nearer than the fog begins.

### A picture that stays steady

Standing still every picture is stable. What would blink while the camera moves is kept from it by
these rules, in every look unless one is named; [testing.md](testing.md#flights) says how flights
are recorded and looked through.

- **Depth.** The near plane goes as far out as the nearest thing drawn allows, up to a sixteenth of the
  distance to the target (`nearPlane` of `skyline.js`), because a depth buffer of 24 bits tells two
  far surfaces apart by it: a near plane of 1 m leaves 6 m at a distance of 10 km, one of 50 m
  leaves 12 cm (computed). A `Skyline` holds how high the ground, the houses, the trees and all else
  that stands reach in squares of 20 m, made while the map is prepared, and gives the distance of the
  eye from the nearest of them in each frame. A road pulled toward the eye is not pulled past it.
- **Two surfaces in one plane.** Every house has a rank that no house it touches has (`ranksOf` of
  `mesh.js`, four bits in the table of the houses), every line of decks one of 32, by its number or,
  where two that are drawn as joined would have the same, another that is free there (`partRanks` of
  `joints.js`). The vertex shader moves
  the one of the higher rank toward the eye by a small part of the distance and some steps of the
  depth buffer (`before` of `thin.js`), so that at every place they share the same one is seen from
  everywhere. The shift is the same sum for every vertex, never held at the near plane: a roof that
  reaches behind the eye would be cut away where it is in sight.
- **Narrower than a pixel** (`thin.js`). Roads, walks, rails, decks, walls and power lines are drawn
  at least a pixel and a half wide and paler by as much; parapets and other upright faces are only
  paler, streams too, which are cut along the ground and keep their width in the third byte of their
  kind. The vertices of a ribbon lie in pairs, and a vertex reads the one beside it from the same
  buffer, a vertex aside. A wall of a house in the natural look of which less than a pixel shows
  takes the colour of its roof. The vertices hand on how wide a ribbon is, and every pixel works out
  how pale it is: a deck that is cut to a wedge fades at its tip alone. None grows farther than a twentieth of its
  distance to either side (`MOST`), or a deck at the height of the eye, seen from its edge, would cover the picture.
- **Houses smaller than a pixel.** From 5 to 16 m a pixel their colours and light draw nearer to the
  mean of the city around them (`calmAt` of `thin.js`), in the natural look the shade between them
  as well. The template trees of the plain look shrink away from 3 to 6 m a pixel.
- **Crowns.** The far trees of the natural look are pictures that face the eye. The middle of each bulges
  toward it, so that two crowns grown into one another keep their sides. Seen from between two of
  the heights a tree has pictures of, one turns into the other.
- **What comes and goes.** A tree of the natural look is a model up to 200 m and a picture beyond, and
  over the 50 m before that both stand there while one fades into the other; the crowns of the model
  look change their shape over 100 m before 440 m, the one that goes shrinking into the one that
  comes. By how much a point is moved off its face before it is looked up in a shadow map
  (`offFaces`) changes with the distance without a step, though the maps have steps: the shadow of
  what is lower than that shows or not, and a step would let those of all low houses come in one
  frame. In mountains the shadows of a forest go before its trees do.
- **Patterns.** What is the same all over a wall, a roof or a ribbon (the type and the hash of a house,
  the way and the width of a road) is taken from one corner of the triangle (`flat`), not worked out
  from neighbouring pixels, where a hair makes a dash or a stripe jump.
- **Holes.** The opening of a trench is as wide as its road, its walls reach up to the line's own base,
  and the ground beside it may lie higher. So the openings are filled, behind their trenches, with
  the tone of a trench wall (`pits` in the drawing order).

### One city, three looks

The city lies on the graphics card once, for all the looks, as long as the map is open (`city/…` of
`viewer/prepare.js`, `at.kept` of `viewer/scene.js`). A look is its shaders, a small table of colours
and what the card draws for it when it is asked for. Of a look that is not shown only its shaders are
held, built by a map of nearly nothing (`rehearse`), and what the threads worked out for it.

- **Colours.** The ground, water, green, land use, walls, roads and bridges carry a kind in place of
  a colour, and the vertex shader takes its colour from the look's table (`viewer/paints.js`). The
  second byte is the shade of the slope, which the plain look alone draws, the third the turn of a
  pattern on land use.
- **Widths.** The looks draw a road by different widths. A vertex stands where the natural look has
  it and carries the way to where the two others have it (`viewer/roads.js`). The natural and the
  model look share their bridges in the same way; those of the plain look are of another shape, without
  the wider beds of the rails, and are built when it is asked for.
- **Houses.** Beside the shapes lies what is known of every house and of every corner
  (`FACTS` and `DETAILS` of `viewer/blocks.js`). When a look is asked for, a shader paints a table
  of the colours of all houses from it (`paintHouses`; `naturalHouses`, `modelHouses`,
  `plainHouses`); windows, bays and the edges of roofs of four corners are worked out in the shaders.
  Other roofs of the model look are cut up by the threads (`viewer/model-buildings.js`).
- **The map from above.** What a look's shaders read of the surroundings of a place (how far a kerb
  or a shore is, how high the houses around are, whose lot it is) the card draws from the outlines
  of the map itself (`viewer/card-pictures.js`). It is let go of with the look, but for the three
  pictures of the natural look, which stay with the map (`ABOVE` of `viewer/scene.js`): to draw
  them takes four times the memory they lie in.
- **Trees.** The threads look for the places of the trees, and only at what lies beside a forest or
  a single tree (`Squares` of `viewer/raster.js`).

What the threads work out for the two other looks (roofs, crowns, places of trees, some 30 MB for a
city) one thread makes after the first picture, and it stays on the page; so a change of the look
needs no thread. No thread waits between two changes. Until the new look is drawn the map before
stays, out of focus, under the name of the look and a line that fills (`lookVeil` of
`viewer/maps.js`).

### Mountains, woods and water of the natural look

The ground's shader (`groundFragment` of `natural-materials.js`) and the trees (`squareTrees` of `natural-trees.js`) go by the height, the slope and the
curvature of the ground, the outlines of the file and noise at the place in the file's coordinates, so a map looks the same on every opening and from its tiles.

- **Rock** shows where the ground is steep: from some 43 degrees on under grass and 50 under a wood, for woods hold on to steeper slopes. It has two patterns
  of blocks, the larger one leaning across the smaller and both bent a little by a wider noise, so that no row of cracks runs over a whole face; from afar a third one,
  1 200 m wide, keeps its buttresses.
- **Loose rock** (`loosePixels` of `natural.js`, a step of its own, one byte a point of the terrain grid) falls from what is steeper than some 45 degrees, goes down by
  the steepest ways, gathers in gullies and comes to rest where the slope is under some 45 and over 20 degrees: so a face has its fans at its foot. Below the tree line most of it is
  overgrown. It is paler than the rock it fell from. High above the trees every slope is stony, and what grows there is thin.
- **Trees.** Stands of one kind, some 90 m wide, with a few of the other in them; in the mountains the share of conifers grows with the height above the sea and the slope. The
  height of the trees changes over 60 m, the rim of a wood is thinner and lower by the same rule everywhere, and no tree stands in loose rock.
- **Clearings** (`gladeAt`) are some 5 % of a wood and some tens of metres wide. The ground's shader works out the same rule from the same whole numbers (`GLADES`), so a clearing is
  there also where the trees are too far away to be drawn.
- **Haze.** In the mountains a fifth of the haze lies before the fog (`uAir`), from a little beyond what the camera looks at, which tells ridges behind one another apart. The fog
  keeps its distances, and with the fog switched off there is none.
- **Water** of a city is dark and hardly green, with a narrow paler margin; along the line of sight at most two thirds of it is sky, for its waves turn some of it to the eye, and of a moat a third, which walls and trees hide from the sky. A bridge
  shades it more than a house shades the ground beside it, and the soft shade at the foot of walls and trees ends at the shore. A mountain river has gravel on both banks as wide as the
  open strip its trees leave.
- **What was tried and dropped:** what stands on the bank mirrored in the water, by eight steps through the picture of how high the city stands: at four waterfronts nobody
  could tell it from the sky's tint, for from above the mirrored ray leaves the city at once. No reflection at all makes the water a dark, flat surface.

### Memory

One opened map keeps the page's process and the browser's graphics process small together
(`viewer/tools/memory.mjs` measures it, [testing.md](testing.md)). What that asks of the code:

- **Nothing large is made at a change of the look**, since what is let go of comes back seconds later.
  What a look needs is sent or drawn once for a map, ahead, while nothing moves (`makeReady` of `main.js`;
  `keepOwn`, `edgesAhead`, `deepAhead` of `scene.js`), and stays: one pair of tables of the houses, one
  picture of the ground and one set of piers for all looks, written over.
- **Threads.** The memory of a thread is what its heap has grown to. So at most four work (`workerCount`
  of `pool.js`), and none keeps rows, pieces or points as objects: a row group is read straight into
  typed arrays (`columns.js`; what it does not know it leaves to `reader.js`), lists are one array with
  the end of each (`lists.js`), and the page alone opens the file's footer (`tableOf`). Steps are given
  out for the next 150 ms, so that no thread waits while the page is busy. The houses stand in the order
  of the parts the long steps are cut into, so on a computer these are always as many.
- **What a thread loads and what the browser makes of it.** The threads do not load three.js, whose text alone takes
  3.6 MB in each: a module that both read takes it from `three-of-page.js`, where it is null in a thread, and
  polygons are divided by `triangles.js`. The code of a step is in small functions, since the browser translates a
  function that is used much as a whole and takes memory by its length, in every thread at the same moment: for
  one that drew every line of a layer it took 21 MB four times.
- **A line of code that writes to arrays of many kinds** is slow for all of them: up to four kinds the browser has fast code,
  from the fifth on the same line takes some twenty times as long in that thread, whoever calls it. So the growing lists
  (`grow.js`) have their code twice, for three and for four kinds, and no other kind may join them.
- **What a step works out on the way** it holds for a few lines, not for the whole layer (`Recent` and `Ends` of
  `grow.js`): what lives past two of the browser's young collections makes the heap of the thread grow a size
  further, and one thread does the roads. A Map whose oldest entry is taken out for every new one does not do:
  what it leaves behind when it is laid out anew keeps the next alive.
- **What a step leaves behind** lies in its thread until the collector comes, which waits for some 64 megabytes in every
  thread. So a step that is through with a large list of its own gives it back at once (`free.js`): the sheets the streets
  and the water are laid in (`settled` of `shape.js`), the grids of the surfaces on decks (`letGo` of `deck-plate.js`), the
  fields of the moving water, the roads put together for one step alone. Nobody may read it after that: an array given back
  is empty and says so to nobody.
- **Small lists.** Two numbers taken out of a list made for them (`const [a, b] = [x, y]`) are a list for the collector each
  time, until the engine has seen the line often enough. In what is asked of every edge of a city they are written one by one, for a heap that has
  grown once stays so.
- **Drawn light two threads at most are at the roads**, also where there are three: what each holds
  meanwhile makes the peak of the opening. A thread that has done a step with much waste gives way to a new one (`last`).
- **What ended threads leave** the browser gives back by itself, some seconds later.
- **What the page and the threads hand one another** drawn light: the results come as copies made in one go
  (`copied` of `prepare.js`), so that neither the page nor the browser holds a large layer besides. The thread that has
  made the layer of the roads ends with it and another takes its place (`last` and `follows` of a step), since its heap
  would go on doubling. After the first picture two threads press the largest layers, which the browser keeps then and
  the page does not (`layAside` of `pool.js`), and the bytes of the files go before the other looks are tried out.
- **The footer of the city file** is read four row groups at a time (`footer.js`); whatever is not in order there goes
  the way of `reader.js`.
- **Work ahead and a look being made.** While a look is being made nothing is made ahead (`choosing` of
  `main.js`), and letting go of results (`release` of `pool.js`) leaves what a step still to run reads or
  somebody waits for: nothing works it out twice.
- **What stays once a look is drawn** (`stays` of `prepare.js`) is all that a step of another look reads, however small: which
  points are junctions of streets, for the template trees of the plain look, worked out again asks for the cuts
  of the roads, so that the whole way from the files to the cuts would be gone once more, in two threads, at every change
  of the look. No step runs twice from the opening through all looks and back; a test of `prepare.test.mjs` goes through them
  and counts, and whoever adds a result that a second look reads adds it there. What only one look is drawn from (`OWN`),
  and the markings, stay as well, and a look is given copies.
- **Steps given ahead.** A worker has steps for a moment ahead, for the page stands still while the driver builds
  shaders and hands out none. None goes ahead to the worker that has in hand the last thing a weightier step
  waits for (`#awaited` of `pool.js`), nor to one that has in hand what a weightier step follows, whose other inputs are being
  made elsewhere: that step, mostly one of the roads, begins as soon as it can.
- **Steps that go on by themselves.** A step that `follows` another (the cuts of the roads after their layer, the
  first part of the houses after theirs, in full the surfaces up on decks after the cuts, drawn light the first part of the roads) is sent to the thread that
  has that one in hand before its results are on the page (`#follow` of `pool.js`): the thread keeps what is read of them
  (`keep`), and begins at once, though the page may stand still by then. What nobody else reads is not kept by the page
  when it comes (`early`). Steps may follow one another in a chain, and each reads what any before it kept (`before` of `Preparation`).
- **What the ground is shaped for** goes to the one step that lays the streets and does not stay on the page: the water, which asks for the bridges
  as low as their road alone, has them by themselves (`streets/lows`).
- **The layers and the ground first.** The page stands still longest for the shaders of the first look, as soon as the
  small pictures and the ground are there. So the layers of the city and all that the cuts of the roads wait for, the
  ground, are made before those pictures (`hasten`), and before it stands still every thread
  is given steps for `STILL_MS` of `main.js`, counted in the costs of the steps, several times their real time.
- **The city goes to the graphics card as it comes** (`keep` of `scene.js`, `offer` of `pool.js`), and
  the page lets go of it. What puts parts together is worked out before anything else (`JOINS`).
- **The longest way to the picture** goes from the ground over the cuts of the roads to the ribbons and the bridges, in
  four parts each. One thread alone joins the bridges and stands them on their piers, which takes nearly as long as a
  part of the ribbons: so the parts of the bridges come before those of the ribbons (`PIERS_COST` of `prepare.js`),
  at which the other threads work meanwhile. The surfaces up on decks (`city/floors`) are read by the bridges alone, so they are
  a step of their own behind the cuts, and the ribbons begin beside it; drawn light they come with the cuts, or one more
  thread would hold all the roads.
- **Worked out once.** In a part the surfaces of the junctions are made before its ribbons, whose lanes and edges ask how
  far they reach (`tell` of `junctions.js`), and are laid where the drawing order says when the parts are joined
  (`joinRibbons`). What is the same in the natural and in the model look is asked for once: where the edges of a deck
  are open (`openOf` of `joints.js`), which ramps begin at a junction, and all that the piers read, which are those
  of the natural look (`piers: false` of `segmentPart`). The buffers of a part are as large from the start as its
  points mostly need, since one that is too small is laid out anew twice as large.
- **Small pictures on the built-in graphics.** Its driver keeps pictures under some 1 MB in blocks that grow by 3, 6
  and 10 MB and then by 128 MB at once, and a picture lies there in tiles 32 rows high. So the tables of the houses are
  as wide as they are high (`blocks.js`), never one row of 4096, which takes 2 MB for 64 KB.
- **Buffers** (`lean.js`). On Windows a browser draws by Direct3D and keeps the copy in ordinary memory
  from which a buffer on the card was made. The card itself writes the first number of every buffer once
  more, so that its own is the newest and the copy is let go of. A program lets go of its shaders once it is linked:
  the browser keeps their text, and what it made of it, for as long as a program has them.
  Colours lie four bytes apart, since three are no format of Direct3D and are kept twice more. Nothing is
  written to a buffer in every frame: a mesh is drawn by ranges out of one still index
  (`visibility.js`), by one call
  (`WEBGL_multi_draw`) where there is one, and the page keeps no copy of an index. An index takes two
  bytes where its points lie close together: it is cut into stretches of at most 65 534 points, and each is a
  draw of its own, which the page's counter of draw calls does not count. So the points of the ground lie in the order
  its index names them (`inUse`), those of the finer squares between the others.
- **Points once.** The pieces a flat layer is cut into along the ground share their corners
  (`weld.js`).
- **Pictures from above** are drawn one after another, and what is worked out in between lies in strips of
  the map (`inStrips` of `card-pictures.js`). None is seen before it is done. The kerbs and the shore of
  the model look, the same everywhere but for some metres beside a line, are kept as tiles
  (`TILES_GLSL`). How high the houses around are is read for every pixel of the model look, from afar each
  time at another place, so it lies in a picture of two bytes a place and in no larger one; what is known of
  the lots lies in the largest picture of the natural look.
- **Pictures with smaller copies** made of numbers bring these copies with them (`levels.js`). One that is drawn
  into and read without them has one level only (`texImage2D` of `lean.js`): asked for without saying so, the
  driver adds the whole chain, half as much again.
- **The two files of the map** leave the page once all looks are worked out, and are read again when the
  terrain is switched (`letGo` of `source.js`, `lacks` of `pool.js`); a map baked anew meanwhile is
  opened anew. So do those of a set of tiles, which a map that moves on keeps with the browser and not in the page
  ([viewer.md](viewer.md)).
- **Moving on over a set of tiles.** While the next map is worked out the one before is drawn and can be moved, so both lie in memory: the peak of a set.
  Drawn light two threads do that and not three, whose heaps are most of it (`limit` of `pool.js`), and the map before leaves the card before the
  next is put together, its last picture standing on the canvas meanwhile (`leave` in `main.js`). The window is 6 km there and not 10
  (`LIGHT_WINDOW_M` of `tiles.js`), a third of the tiles.
- **Shadow maps** are the largest textures. One set serves all looks (`takeMap`, `giveMap` of
  `lighting.js`), without the colours that three.js adds and nobody reads; from afar, where both maps of
  the natural look are the same, there is one.
- **Drawn light** (`&light=1`, a telephone) a map has less of what one hardly sees. The canvas has at most a million
  pixels, and its picture is drawn beside it with two samples a pixel and laid into it (`screen.js`); on Android the
  browser smooths by itself. Shadow maps have depths of two bytes. The kerbs lie in cells of 5 m and not of 2.5, the
  heights of the houses in one picture of 8 m, a mountain's colours in cells of 16 m, the tiled materials and the
  trees' sheet in half their size. A road's vertex takes 16 bytes, its place on a grid of 1.6 cm (`packSpots` of
  `roads.js`; not in a single tile that is put together with others on the page, `packs` of the task), and there are no faces between its edge and the ground where they would be low.
- **One after another.** The canvas is one pixel until the first frame, the look before goes before the
  next is made, and after what is deleted follows a `flush`, without which the driver gives nothing back.

## Terrain

- `terrain.js`: the viewer's reader of terrain files (`readTerrain`), written from the
  terrain format spec, sharing `reader.js`'s footer checks, Parquet and zstd libraries;
  `tools/dump.mjs` prints either kind of file by its header key.
- `drape.js`: the map on the terrain, used only with `?terrain=1` (the terrain file
  beside the city file), `?terrain=<path>` or the **Terrain** switch, which draws the map
  again in place. The terrain file's `system` and `extent_m` must equal the city file's
  (`terrainMismatch`), else the page fails naming the field.

### The ground mesh and the flat layers

- The ground (`Ground`) is a mesh of points every `?terrainstep=` metres (20 by default,
  a whole multiple of the file's spacing; 501 × 501 points for a 10 km box), starting at
  the terrain grid's first point, at the heights of the shaped ground (below), each
  square split along its south-west to north-east diagonal; `heightAt` gives that
  surface's height anywhere, `distanceAlong` how far a line of sight goes until it meets it,
  `surfaceAt` the height of the grid under the streets, the file's with what the streets change of
  it (bilinear, clamped at its edges).
- Some squares hold finer ones of 10 m (`fine` of `Ground`: into how many `parts` each way, by the
  square where its points begin in `h`), split and cut along in the same way. A side of such a square
  is straight where the square beyond holds none and along the borders of the blocks of 32 by 32
  squares, so nothing opens there.
- Flat layers (land use, green, water, cliff bands, flat structures, trench openings,
  ghost tunnels) are cut along the squares and diagonals (`cutToGround`, each triangle
  clipped to every square it meets and then to each half of it) and every vertex takes
  the mesh's height, so they lie on the ground mesh exactly and the drawing order and
  stencil work unchanged; triangles keep their order and class. They are cut rather than
  drawn into a texture on the ground: a 10 km box at 1 m per pixel is 10 000² pixels,
  400 MB as RGBA (computed), and a coarser texture blurs the roads, while cut layers keep
  their colours, order and the stencil openings.
- Shade: being unlit, the ground and flat layers carry the slope's shade in their
  colours: a factor from the slope over one mesh step on each side and the scene's sun
  (`shadeAt`), 1 + 1.2·(facing − facing on level ground), within 0.45 and 1.2, so 1 on
  level ground (flat cities look as without terrain), taken at the mesh's nodes; a flat
  layer's vertex takes the drawn ground's shade at its point (the nodes' shades
  interpolated over the mesh triangle holding it, `meshShadeAt`), which is affine in each
  triangle, so a polygon cut in pieces is shaded as the whole polygon and as the ground
  under it.

### The shaped ground

`shape.js` works one ground out of the heights of the terrain file when a map is opened, on which streets,
houses and water agree; the file stays as it is. The rules, their numbers and the places they were judged
at are in [hill-placement-rules.md](hill-placement-rules.md). Pure functions over arrays, in steps of
`prepare.js`:

- `streets` (`streetsOf`): the ways on the ground that shape it, streets and rails but no stairs, paths or
  trails, as places 10 m apart at most. They are read from the pieces of the file, before the layer of the
  roads is made.
- `ways` (`streetGround`, `layStreets`): the grid with the heights of the streets, evened out along and level across.
  After it `evenHumps` takes out the humps and pits beside and beneath bridges, but for those another way crosses
  evenly, and `holdBrinks` carries the bank of what a deck crosses up to the deck, for streets, rails and walks
  (`walksBefore`), and gives the points of the grid beneath such streets (`held`), which `fitMesh` does not lower beside a
  water, and lets no ground stand over a bridge that lies as low as its road (`lows`); it lays the drawn ground through the feet of
  ramps too (`feet`) and lets it stand no higher beside one than straight on from point to point, or, where a bank falls between
  them, than in the middle of the ramp (`ramps`); `before` keeps what the points it changed were, for the decks that end above them (`anchorAt`). The sums are
  in 64 bits and a height between two units goes up, so that the order of the streets changes nothing: a joined file and
  its tile set give one ground.
- `waters` (`layWater`, `shoresOf`): the level of the water at every point of the grid, and how far the points
  beside it lie from its outline. The bridges that lie as low as their road (`lows` of `streetsOf`) keep it beneath
  them (`underLows`). Only the drawn mesh takes it: roads and the anchors of bridges read the grid of the streets.
- `ground` (`fitMesh`): the mesh laid through the streets, with the finer squares.
- Flat country (`flatGround`) keeps its ground but for the water and such humps. A map drawn light has no finer squares.
- A tile opened alone is shaped by its own streets and water: beside its edge its ground may differ from that of
  the set.
- It takes 0.1 s of one thread's time in Porto, 0.4 s in Kobe and Boston, on the way the first picture waits for
  (measured on this machine).

### Level roads

Road and rail stretches on the ground are not cut: `levelLine` makes each level across at
the height of the shaped grid under its centre line, because on steep ground the
drawn mesh leans more than the road; and a 5 m mesh drew 37.6 million
triangles at 1 frame per second (Kobe, measured on this machine).

- Points: `levelLine` looks at the surface and the mesh every 5 m along an edge
  (`LEVEL.spacing`) and adds as few points as keep both within 0.1 m (`LEVEL.bend`) of the
  straight line between two neighbouring ones (decided per edge, so ribbons and markings
  share the points). Of two places as far off the first is taken, whatever their last bits say.
- Pull: each vertex carries a pull, the most the mesh rises above the road across its
  section (left edge, centre, right edge) and along the way to the neighbouring points,
  plus 0.3 m (`LEVEL.margin`). The vertex shader (`pulledMaterial` in `scene.js`) moves it toward the
  camera along its line of sight by the pull over the sine of that line's angle above the
  horizon (at least 0.25), never more than half its distance from the camera: the pixel
  stays, the depth test against the ground changes, so the slope a road lies on does not
  hide it while hills farther along the line of sight still do; the ribbons write no
  depth, so nothing else is affected. Roads are pulled rather than carved into the ground,
  since carving needs the ground clipped by every road outline, for which the viewer has
  no polygon clipping, while a pull keeps every pixel and changes only the depth test.
- Mouths (`leanTo`): where a street ends at another that climbs, its two corners lie as high as that does there, each by
  itself, if they are 8 cm or more off (`LEVEL.lean`). From there on it goes over to its own height, level across, by 15
  m for every metre (`LEVEL.leanFor`). An end that begins square in the middle of the other has the other's height up to
  where it comes out from under it (`leansOn` of `joints.js`, `hold`), where it gets a cross-section. A street too short
  to do so in 5 m for every metre (`LEVEL.steep`) keeps its height.
- Faces: where a ribbon's edge lies 0.5 m or more above or below the mesh (`LEVEL.face`), an upright face reaches to it,
  in the ground's colour darkened by 0.8 (`LEVEL.faceShade`); in the natural look it is a wall of light grey stone in
  courses. None stands where another street comes in at a junction (`besideOf` of `junctions.js`) or a drive or a walk
  ends at the road (`mouths` of `lanes.js`), on that side alone. Beside paths, stairs and tracks the natural and the
  model look draw one from 3 m on only (`LEVEL.pathFace`); the plain look, which the GLB repeats, has them all.

### Houses on a slope

`houses.js`, for all looks:

- `buildingStands` gives each house its foot, the lowest ground along its outline (looked at every 10 m and at
  every corner), and by how much its roof is lifted: until a storey shows above the highest ground along the outline
  and inside it. An assumed height counts from the middle of the slope.
- What it is lifted by goes with the facts of a house (`FACTS.lift`), and on the graphics card it lies in the place of the
  height its foot has over the ground, which such a house has not (`packStands` of `blocks.js`). From it the shaders of the
  natural and the model look work out the base, the wall without windows under the lowest whole storey.
- `inSteps` cuts a low building on ground that rises by more than 12 m into two to five houses across the slope. They are
  a layer of their own with the looks of the building they are of (`of`, `whole`), drawn behind the others.
- `sectionsOf` makes the cuts. Every ring gets a point where a cut crosses it; sorted along the cut, the points tell in
  pairs where it runs inside the building. The rings are then followed again, and at such a pair back along the cut, which
  gives the pieces with their yards. A thin piece gives up the cut to the neighbour it hangs on most. No cut runs within a
  unit of a corner, for whole units could turn the outline over there. `beside` names for every edge the house behind it,
  and `buildingGeometry` leaves out the wall of the one whose roof is not the higher.
- The shapes, the skyline and the roofs of the model look take the same stands. The kind of a front and of a roof is
  that of the height in the file.

### Standing things and anchors

- A building stands as said above; walls, power lines, towers and trees stand on the ground at each vertex and position
  (`liftToGround`). Piers reach from a deck's underside to the ground mesh under them.
  Ground markings lie on the level roads with their pulls. View targets lie on the
  ground. The terrain's credit is in the terrain file and its notice, not on the page.
- Road and rail bodies are lifted by a base per vertex (`segmentBases`). Anchors lie on
  the ground, by the format's rule (`groundAnchors`, and the bake's in `native/lines.rs`,
  both tested on `testdata/anchors/lines.json`): vertices at
  height 0 in the file, tunnel mouths (where a tunnel edge meets one that is not), and a
  part's first and last vertex unless they lie inside a tunnel, because a line cut at the
  map's box inside a tunnel ends on the hill above it (Kobe's Shinkansen, tunnel to
  viaduct to tunnel, was drawn about 170 m above its station with that end as an anchor);
  a part with no anchor keeps its two ends. An anchor at which nothing of its line lies on the ground takes the terrain
  with the humps the streets beneath do not have (`anchorAt`): the ends of the lines of a bridge often lie in the middle
  of it, above what the elevation model has kept of the bridge itself.
- One ground for a bridge over a cut (`deckGround` of `deck-ground.js`): decks that hang together through their meeting points,
  at most 400 m across, and lie for half their length or more over land at least 2 m lower than the streets they come down to, take
  the place of the rule above. The file says how high a deck lies over level ground, so that what runs beneath has room; where the elevation
  data have the cut in which that runs, the room is there. The ground of such decks is that of their streets where they
  come down to them (the ties), and between these a sheet held there: every point has the mean of its neighbours by how
  near they are (over-relaxation to a millimetre). So the pieces of one crossing lie at one height, whatever is beneath the ends of
  each. Over that ground a deck lies as high as the file says less the mean depth of the cut, but never lower than the sheet, than
  a decimetre over the land, or than what it crosses needs (5 m of room over a road, 6 m over a railway, 2.5 m over a
  walk), from where it comes down at 5 %. A group that runs into a tunnel or a trench, or is cut at the border of the
  map, keeps the bases above. The walks of its roads go with them (`carriedBases`).
- Cut ends: a cut end whose height is not 0 is no anchor: the line goes on beyond it, and
  the anchor the file holds beyond it (`cut_anchors`, handed to each row by `reader.js` as
  `anchorStart` and `anchorEnd`) counts as one at its distance in centimetres beyond the
  cut point, its height taken by the bilinear rule from the four grid points the terrain
  file holds for its cell (`Ground.anchorHeight`; the drawn file's surface where it holds
  none); −1, 0, 0 leaves the part to its own anchors, and so do a file without the field
  and an anchor whose terrain is not baked (its four sources −1: `anchorPoints` gives
  null, its known points first where a cell appears twice); an anchor of source 0 (the
  provider has no data, as over the sea) is at 0 m, as the grid draws it. A row the file
  lists in `anchorless_rows` (`layer.anchorless`: its line holds no ground anchor in the
  baked tiles) and that has no anchor of the rule takes its own ends as anchors, as the
  whole line's first and last vertex are.
- Bases: a run of vertices between two anchors takes their heights, the file's surface
  as for the level roads, interpolated by length, so decks run straight over valleys
  (bases from the ground under each vertex would bend a bridge down into the valley it
  crosses), start where the roads end and trench floors are straight, and a tile opened
  alone gives its decks the bases of the whole line; beyond the outermost anchors the
  base holds that anchor's height.
- Anchor cells: with a terrain file the page compares the cells of the city file's
  anchors (its cut point moved by the anchor's x and y) with the terrain file's
  `anchor_cells` (`terrainAnchorProblem`), and on a different number or cell fails naming
  the file and `terrabake bake-terrain`.

### Terrain of a tile set

- A tile set with `?terrain=1` takes the terrain tile beside each loaded city tile
  (`<i>_<j>.terrain.parquet` in the same folder; a set whose `set.json` has no terrain part
  fails naming `terrabake bake-terrain`, a tile that cannot be fetched fails naming it):
  each checked against its city tile (`system` and the `tile` fields mode, strip, size_m, i
  and j; `terrainTileMismatch`), and every border two loaded tiles share compared, heights
  and source keys (`terrainBorderProblem`), failing on a difference with both tiles named.
- `mergeTerrainTiles` puts them into one grid over the rectangle of the loaded tiles (a
  tile of the rectangle not loaded takes the nearest loaded tile's nearest points, so the
  ground continues its edges); the ground's heights, the file's surface and the shade are
  looked up in it, so nothing near a tile edge depends on the tile it belongs to, and a
  set's ground equals its joined file's. The terrain tiles' anchor points are merged with
  their grids. The ground is drawn as one mesh of the ranges in `Ground.tileRanges`.
  Each loaded tile is triangulated separately, leaving holes for absent tiles.
  Every node is placed from its index in that grid, so two neighbours' border nodes
  are identical. `?terrainstep=` must also divide the tile edge.
- The merge of the city tiles joins the loaded pieces of a cut line into one line (see
  [viewer.md](viewer.md#reader-and-tile-sets)), so bases, anchors and level roads see
  whole lines; it keeps the stored anchor of a cut end it leaves open (on the edge of the
  loaded tiles) and drops it where it joins two pieces, so a deck leaving the loaded tiles
  takes the anchor its tile holds and the base it has with its neighbour loaded, and a cut
  end on the ground keeps the end rule; a merged row is listed, as the join lists it, when
  one of its pieces was and it has a cut end and an end of its own.
- `tools/dump.mjs --merged` prints the anchors kept and the rows listed (`anchorless`),
  and `--bases <set.json>` compares, for every tile of a point set read alone with its
  terrain tile, the base of each road and rail vertex with the base the set's joined city
  and terrain files give it. The page's state names the set's `set.json`, the terrain tiles
  loaded and their source keys, and the terrain credit from the loaded tiles'
  attributions, each once, in the order of the tiles by j, then i (`terrainCredit`). A
  window that moves loads the terrain tiles around the new target too.

## Road markings

`markings.js` (`markingGeometry`): road markings, drawn only with `?markings=1` or the
markings switch, by a rule over the file and not stored: the
lines follow the stored segments and their drawn width, as the piers do, a game draws its
own, and with markings off unless asked every accepted picture stays valid. The values
are in `MARKING_STYLE`.

- Marked stretches (`markedStretches`): roads of the classes motorway, trunk, primary,
  secondary, tertiary, residential and unclassified (links included), outside tunnel,
  indoor stretches and those covered in the ground or in a building, on the ground or on decks and in trenches; a stretch
  holds the edges of one width and one place (on the ground or not).
- Lines along the road (`laneCount`, `lineOffsets`): lanes per direction are the drawn
  half width (the whole width when one-way) over a lane width of 3.25 m, rounded down, at
  least 1, since Overture holds no lane counts (its draft for lanes is on hold); a two-way
  stretch 5.5 m wide or more gets a centre line, solid on trunk, primary and secondary
  roads, dashed on the others; lanes of one direction are separated by dashed lines;
  motorway, trunk and primary roads get solid edge lines 0.25 m inside their edges. Lines
  are 0.15 m wide, dashes 5.2 m with 4.8 m gaps (`LANE_M`), counted along the centre line
  (`lineLengths`).
- Where a junction has a surface of its own (`junctions.js`) the lines of its roads stop at its edge. They have the
  openings and the count of the natural look's own lines (`lanes.js`), so that both lie on one another; crosswalks, stop
  lines and give-ways stay, on the surface or before it.
- At the road points (`stretchFinder`): the nearest marked centre line within its half
  width plus 1 m is the road. Crossings with marking 2 to 8 get a crosswalk across its
  whole drawn width, 4 m along it: stripes 0.45 m wide every 0.9 m for marked, zebra and
  ladder; a bar 0.3 m wide along each side for ladder and lines, dashed (1 m) or dotted
  (0.3 m) bars for dashes and dots; a filled area for surface. Stops get a solid line
  0.45 m wide across the whole street, give-ways a dashed one (0.6 m dashes): the side of
  the approach would need the driving side, which neither the data nor the area files
  hold. A point far from any marked road draws nothing and is counted.
- Drawing: markings are the road's colour darkened to 55 %, since the map draws roads in
  light colours. Ground markings are one mesh after the ground ribbons (on the level
  roads with their pulls when terrain is shown), deck markings one mesh 0.03 m above the
  deck tops, tested against the depth buffer and pulled forward by polygon offset: two
  draws.

## Drawing order

The table is `order.js` (`ORDER`, three.js `renderOrder`).

- First the trench openings, without colour or depth, writing 1 into the stencil buffer
  (the renderer is created with one), then the same openings in the tone of a trench wall, without
  depth, for where the ground beside a trench lies higher than its walls reach.
- Then the ground, with polygon offset, writing depth wherever the stencil is not 1, so
  nothing below the ground shows except in a trench. Only the ground writes depth before
  the trenches, so only it needs the stencil test, and no hole is merged into it or
  triangulated.
- Then the base kinds of land use, park and grass, forest, the surface kinds of land use,
  the cliff bands, water polygons and water lines, the flat structures of the
  infrastructure layer, the ground ribbons and the ground markings, all without writing
  depth; then the tile borders with `?tiles=1`; then the ghost tunnels when shown. A ray
  that meets the ground cannot meet anything behind it, so flat layers need only an order
  among themselves.
- Then buildings, trees, towers and piers with the depth buffer, then decks, ramps, trenches,
  portals, walls and power lines, which are blended where they are narrower than a pixel, and the
  deck markings after them.

Roads and rail take five draws whatever the number of classes (the openings twice, ground ribbons,
bodies, piers), six with the ghost tunnels.
