# segment-heights Specification

## Purpose

Gives every vertex of a road or rail segment a height above or below the ground, derived
from the data's levels and flags by fixed rules, so that every reader of a city file draws
and uses the same decks, ramps and tunnels.

## Requirements

### Requirement: A height for every vertex

The bake SHALL give every vertex of every kept segment a height in decimetres relative to
the ground plane, positive above it and negative below it, rounded half away from zero.
Heights are derived by the rules of this capability, not measured, and the file SHALL say
so through the settings it records.

#### Scenario: Road on the ground

- **WHEN** a segment has no bridge, tunnel or order span and meets no raised line
- **THEN** every vertex has height 0

### Requirement: Target heights from level and flags

Each stretch between span boundaries SHALL get a target height: a bridge at 6.5 m per level above 0; a bridge without a level
at 3.0 m; a stretch with a level above 0 and no bridge flag 0 or, where it is held up, 6.5 m per level; a tunnel, indoor or
covered stretch below level 0 8.0 m below the ground per level below 0; another stretch
with a level below 0 6.5 m below the ground per level; any other stretch at 0.

#### Scenario: Level 2 deck

- **WHEN** a bridge span has order 2 and crosses nothing that needs more clearance
- **THEN** its vertices have height 130 (13.0 m)

#### Scenario: Bridge without a level

- **WHEN** a footbridge has a bridge span and no order span
- **THEN** its deck vertices have height 30

#### Scenario: Passage under a station

- **WHEN** a footway has an indoor span and level −1 over its whole length
- **THEN** it is treated as a tunnel 8.0 m below the ground

### Requirement: Passages at grade

A tunnel stretch without a level below 0 SHALL be a passage at grade (through a building or
a gate) and get the target of its level like any other stretch: the data marks underground
tunnels with a level below 0, and a level is a drawing order, not a depth.

#### Scenario: Passage through a gate

- **WHEN** a footway has a tunnel span and no order span, and meets footways on the
  ground at both ends
- **THEN** every vertex has height 0 and no portal is placed

### Requirement: Clearance where lines cross

Where two kept segments cross without sharing a connector and their stretches have
different levels, the underside of the higher one (its height minus its deck thickness,
1.5 m or 0.6 m for footways, paths, cycleways and steps) SHALL lie at the crossing point
at least the lower one's clearance above it: 5.0 m over roads, 6.0 m over rail, 2.5 m over
footways, paths, cycleways and steps; a deck that does not clear is raised by "Humps at
crossings".

#### Scenario: Road over rail

- **WHEN** a level-1 road bridge crosses a level-0 railway
- **THEN** its deck is at least 7.5 m high at the crossing point (6.0 m clearance plus 1.5 m
  thickness)

#### Scenario: Long viaduct over one railway

- **WHEN** a level-1 motorway viaduct 5 km long crosses one level-0 railway in its middle
- **THEN** it is 7.5 m high at the crossing, comes down at 5 % to 6.5 m within 20 m on
  each side, and holds 6.5 m elsewhere

#### Scenario: Three levels stacked

- **WHEN** decks of levels 1, 2 and 3 cross above the same road
- **THEN** each deck's underside clears the deck below it by the clearance of that deck's
  class, and the report counts the decks raised

### Requirement: Decks and their approaches

A bridge or elevated stretch SHALL hold its target height, except within its grade's reach
of a portal, of a higher deck it meets, or of a junction its approach reaches first: there
it comes down or rises at its grade. The change of height to the ground SHALL lie on the
stretches leading onto it as far as they reach before a junction.

#### Scenario: Ramp on the approach

- **WHEN** a ground-level road with no junction for 200 m leads onto a level-1 bridge
- **THEN** the bridge span is flat at its height and the road rises to it before the
  bridge's first vertex

#### Scenario: Junction near the deck

- **WHEN** a side road meets a motorway 40 m before a deck 6.5 m high
- **THEN** the motorway has height 0 at the junction, the deck comes down within its end to
  2.0 m where it starts, and no edge is steeper than 5 %

### Requirement: Portals at the tunnel start

The first and last vertex of a tunnel span that meets a stretch outside a tunnel SHALL lie
at the portal depth (−6.5 m). The descent to the portal SHALL lie on the stretch leading
in; where a deck meets the tunnel directly, the deck SHALL come down within its own end.
Inside a tunnel the height SHALL reach the tunnel's depth at the grade.

#### Scenario: Deck into a tunnel

- **WHEN** a segment has a level-1 bridge span followed directly by a tunnel span
- **THEN** the deck descends within its end, the vertex where the tunnel starts has height
  −65, and every edge of that descent is within its class's grade or the ramp is counted
  as made steeper

### Requirement: Open approaches

A stretch with a level below 0 and no tunnel flag SHALL reach its target depth where its
grade allows and SHALL meet a neighbouring ground-level stretch at height 0.

#### Scenario: Underpass

- **WHEN** a road dips under a railway as a level −1 stretch between two ground-level
  stretches
- **THEN** it starts and ends at height 0 and lies at −6.5 m in between where its length
  allows

### Requirement: Highest grade by class

The change of height along an edge SHALL be no steeper than the highest grade of the
segment's class: motorway 5 %, motorway link 7 %, trunk and primary 6 %, other roads 8 %,
rail 3.5 %, footway, path and cycleway 8 %, steps 50 %. The grade is the change of height
over the edge's length on the local plane, before heights are rounded to decimetres.

#### Scenario: Long ramp

- **WHEN** a motorway leads onto a deck 6.5 m high
- **THEN** its ramp is at least 130 m long and no edge of it is steeper than 5 %

### Requirement: Ramps follow connectors

A ramp SHALL continue from one segment into the next through a connector that joins
exactly two segment ends and no other segment. At a connector shared by three or more
segments, or lying inside another segment, the height SHALL be that of the ground-level
line there; a ramp that does not fit before it SHALL be made steeper and counted.

#### Scenario: Ramp over two segments

- **WHEN** a deck 6.5 m high is reached by a motorway made of a 60 m and a 200 m segment
  joined end to end
- **THEN** the ramp starts on the 200 m segment and runs through the connector without a
  break in grade

#### Scenario: Junction stops a ramp

- **WHEN** a side road meets a road 20 m before it enters a tunnel
- **THEN** the road has height 0 at the junction, its descent to the portal is steeper than
  its grade, and the report lists it with its grade

### Requirement: Where lines meet the ground

The end of a road or rail deck, or of a tunnel, where two or more roads or railways on the
ground meet SHALL lie at height 0, and so SHALL the end of any deck or tunnel at a vertex
inside a line that runs on along the ground. A deck that runs on through a vertex SHALL
keep its height there, whatever else meets it: no ground or portal height inside a deck.

#### Scenario: Bridge ending at a street corner

- **WHEN** a bridge without a level ends where two streets meet
- **THEN** its end has height 0 and the bridge comes down to it within its own length

#### Scenario: Footbridge ending inside a sidewalk

- **WHEN** a level-1 footbridge ends at a vertex inside a sidewalk on the ground
- **THEN** that vertex has height 0 and the footbridge comes down within its last edge

#### Scenario: Footbridge over a shared vertex

- **WHEN** a level-1 footbridge runs on through a vertex it shares with a road on the
  ground, or with the end of a tunnel
- **THEN** the vertex keeps the footbridge's height of 6.5 m

### Requirement: Footbridges and their stairs

A footway, path or cycleway deck SHALL hold its height (its stairs and lifts are not in the
data), except where it ends at a road or railway on the ground or inside a line on the
ground, where it lies at 0, and except on a bridge it shares with a road, where "One height
across a bridge" gives it; it SHALL hold its height where it meets a tunnel. Steps SHALL
NOT hold a deck height: they are the way between the deck and the ground and climb at their
grade.

#### Scenario: Footbridge with stairs

- **WHEN** a level-1 footbridge ends at a flight of steps, also mapped as a level-1 bridge,
  whose lower end meets a sidewalk on the ground
- **THEN** the footbridge stays at 6.5 m to its end, the steps go down from 6.5 m at their
  grade, and the sidewalk stays at 0

#### Scenario: Sidewalk of a road bridge

- **WHEN** a sidewalk runs along a road bridge whose deck comes down toward its end
- **THEN** the sidewalk comes down with it

### Requirement: Footways on the ground stay on it

A vertex where only footways, paths, cycleways or steps meet, none of them a deck or a
tunnel, SHALL lie at its stretches' target (0 on the ground): footways on the ground do not
ramp, and where one meets a footway deck only its edge next to the deck slopes.

#### Scenario: Sidewalks stay on the ground

- **WHEN** a network of sidewalks on the ground meets a footbridge's end
- **THEN** every sidewalk vertex but the one at the footbridge's end has height 0

### Requirement: Footways follow

Footways, paths, cycleways and steps SHALL NOT change the height of a road or rail deck,
and a road joining a deck that runs on SHALL reach it along the deck only, so that it
cannot pull the deck down.

#### Scenario: Ramp joining a viaduct

- **WHEN** an on-ramp on the ground joins a level-1 viaduct 30 m from a junction
- **THEN** the viaduct stays at 6.5 m where the ramp joins it

### Requirement: Heights survive clipping and simplification

Ramp ends SHALL be vertices: an existing one within one coordinate unit, otherwise an
inserted one, protected like span boundaries. A vertex inserted by clipping SHALL take the
height interpolated along its edge; simplification SHALL NOT remove a protected vertex.

#### Scenario: Ramp end kept

- **WHEN** a ramp ends in the middle of a long straight edge
- **THEN** a vertex is inserted there and still exists in the written file

### Requirement: Height settings

The values of these rules SHALL be read from `[heights]` in `bake.toml`, checked by the
library, and written into the file's header with the other settings; `held_m` SHALL be written only when it is not the
shipped 200 m, so that a file without a stretch it speaks of keeps its bytes.

#### Scenario: Height per level changed

- **WHEN** `bake.toml` sets the height per level to 7.0 m
- **THEN** a level-1 deck that crosses nothing has height 70, and the header records 7.0

#### Scenario: Held at another length

- **WHEN** `bake.toml` sets `held_m` to 150 m
- **THEN** the header records 150, and with 200 m it names no `held_m`

### Requirement: Heights on the network around a chunk

Before any line is cut, the heights of the segments a chunk writes SHALL be set by the
rules of this capability on the network of every fetched segment whose bounding box
overlaps the chunk's tiles widened on every side by `[tiles] margin_m`, at the area's
edges as anywhere else, so that a segment gets the same heights in every chunk that holds
a piece of it.

#### Scenario: Ramp from outside the area

- **WHEN** a ramp in an area's edge tile rises toward a portal that lies 1 km outside the
  area
- **THEN** the ramp's pieces in the edge tile take the heights the portal pins, as they
  would deep inside a larger area

#### Scenario: Segment in two chunks

- **WHEN** a viaduct crosses the border between two chunks
- **THEN** its pieces on both sides of that border have the same height at the cut point

### Requirement: Reach of the height rules

A bound of a node's height SHALL come from a path whose allowance, grade times length summed edge by edge, is at most
`[heights] reach_m` (1 400 m) times the lowest grade, over nodes that a height other than 0 reaches within it. A vertex's
height SHALL depend only on the network within twice `reach_m` and `held_m`. The bake SHALL refuse a `[tiles] margin_m` below
that, naming the values.

#### Scenario: Network beyond the reach

- **WHEN** segments are added to a network, every vertex of them farther than twice
  `reach_m` and `held_m` from every vertex of a given segment
- **THEN** that segment's heights do not change

#### Scenario: Margin below twice the reach

- **WHEN** `bake.toml` sets `reach_m` to 1 600 m and `margin_m` to 3 000 m
- **THEN** the bake stops before reading, naming the three values

#### Scenario: Held longer than the margin leaves

- **WHEN** `bake.toml` sets `held_m` to 201 m with `reach_m` 1 400 m and `margin_m` 3 000 m
- **THEN** the bake stops before reading, naming the three values

### Requirement: Humps at crossings

The crossing point of a deck that must be raised SHALL be a vertex of the deck's line, and
the deck SHALL be raised there to the height the crossing needs and SHALL come back to its
target on both sides at its grade. The lower line's height at the point SHALL include the
humps of its own crossings that reach it, levels settled from the lowest up.

#### Scenario: Hump on a footbridge

- **WHEN** a level-1 footbridge, 6.5 m high, crosses a level-0 railway
- **THEN** it is 6.6 m high at the crossing (6.0 m clearance over rail plus 0.6 m
  thickness) and comes back to 6.5 m at 8 % within 1.25 m on each side

### Requirement: Edges along the same line cross

Two kept segments of different levels that share no connector and have edges lying along
the same line over a stretch SHALL be taken to cross at an end of the stretch each such
pair of edges shares, the same end on every bake, and "Clearance where lines cross" SHALL
hold there.

#### Scenario: Road drawn on a railway

- **WHEN** a level-1 road is drawn on the coordinates of a level-0 railway over one edge
  200 m long, with nodes of its own
- **THEN** its deck is 7.5 m high at an end of that stretch (6.0 m clearance plus 1.5 m
  thickness)

#### Scenario: Parallel lines apart

- **WHEN** a level-1 road runs parallel to a level-0 railway 5 m to its side
- **THEN** the two do not cross and no hump is added

### Requirement: A level alone is no height

A stretch with a level above 0 that has neither a bridge nor a tunnel, indoor or covered flag SHALL have the target height 0,
except where it is held up and on a railway.

#### Scenario: Tram in a street

- **WHEN** a tram with level 1 and no bridge flag meets streets on the ground at connectors every 100 m
- **THEN** every vertex of the tram and of the streets has height 0

#### Scenario: Tram that nothing meets

- **WHEN** a tram of one track has level 1 over 800 m, no bridge flag, and nothing crosses it
- **THEN** every vertex has height 0

### Requirement: Stretches that are held up

Such a stretch is held up where a kept line of a lower level outside a tunnel crosses it without a shared connector, and
where it joins a bridge above the ground. Between two such places at most 200 m apart along the line (the setting `held_m`),
with none on the ground between them, it SHALL have 6.5 m per level. At a place that stands alone it SHALL clear the lower
line as a deck does and come down on both sides at its class's grade.

#### Scenario: Viaduct without a bridge flag

- **WHEN** a tram of one track with level 1 and no bridge flag crosses over five streets 90 m apart without shared connectors
- **THEN** it has 6.5 m from the first street to the last

#### Scenario: One street under it

- **WHEN** a tram of one track with level 1 and no bridge flag runs 2 km and crosses one street without a shared connector
- **THEN** it clears that street and comes down to 0 on both sides at 3.5 % or less

### Requirement: No ground to come down to

Such a stretch SHALL also have 6.5 m per level between two places that hold it up, or between one of them and an end that
nothing meets, at most three times `held_m` apart along the line, where no line on the ground or below it meets it there.

#### Scenario: Nothing meets it between two bridges

- **WHEN** a tram of one track with level 1 and no bridge flag goes on for 560 m between two bridges of level 1, and nothing
  meets it
- **THEN** it has 6.5 m all the way; over 620 m, or where a path on the ground meets it, it touches the ground in the middle

#### Scenario: A walk that ends over a lake

- **WHEN** a footway with level 1 and no bridge flag goes on for 120 m from a bridge of level 1 to an end that nothing meets
- **THEN** it has 6.5 m all the way; where a path on the ground meets that end, the end has height 0

### Requirement: A railway stands at its level

A railway with a level above 0 and no bridge flag SHALL have 6.5 m per level, whatever crosses under it, except where a road on
the ground meets it. The tracks of a tram SHALL do so only where they lie side by side.

#### Scenario: Railway on a bank

- **WHEN** a railway of one track has level 1 over 800 m, no bridge flag, and nothing meets it
- **THEN** every vertex has 6.5 m

### Requirement: The tracks of one railway stand together

Tracks of one level above 0 within 10 m of one another and at most 15 degrees apart in direction are one railway, from track to
track at most five times. Where a road on the ground meets one of them, all SHALL come down to it, each over the way it needs at
its grade, at most `held_m`; beside a track with a bridge flag they SHALL stay up.

#### Scenario: Streets under a railway of four tracks

- **WHEN** four tracks of level 1 lie 4 m apart over 2.5 km, one of them is a bridge over 500 m, and streets cross under them at
  two places 500 m apart
- **THEN** every vertex of the four has 6.5 m

#### Scenario: A road on the ground meets one track

- **WHEN** a road on the ground meets one of these tracks at a connector 1 000 m from the bridge
- **THEN** all four have height 0 there and 6.5 m again 250 m farther on

#### Scenario: Tracks far apart

- **WHEN** the tracks lie 12 m apart and a road on the ground meets one of them
- **THEN** that one has height 0 there and the others 6.5 m all along

### Requirement: Streets that meet a level on the ground

A connector at which a stretch with a level above 0 and no bridge flag goes through, and at which a road or railway on
the ground meets it, SHALL lie at height 0, beside a bridge of the same railway excepted. Where a crossing lies between two
such connectors, both within `held_m` of it, and one of them is too close for the stretch to rise to it at its class's grade, the
stretch SHALL stay at height 0 there. Footways, paths, cycleways and steps SHALL NOT count as such a road.

#### Scenario: Crossing without a connector between two level crossings

- **WHEN** a tram with level 1 meets streets on the ground 60 m before and 60 m behind a street it crosses without a connector
- **THEN** the tram has height 0 at all three

#### Scenario: Streets too far apart to count

- **WHEN** a tram with level 1 meets streets on the ground 60 m before and 205 m behind a street it crosses without a connector
- **THEN** it is 6.5 m high at that crossing and has height 0 at the other two

### Requirement: Walks stay out of the ground

Where a footway, path, cycleway or steps with a level above 0 and no bridge flag join a tunnel or an open cut, at most
their edge next to it SHALL go below the ground, as of a footway of level 0.

#### Scenario: Stairs from below

- **WHEN** a footway with level 1 and no bridge flag meets steps of level −1
- **THEN** no vertex of the footway lies below 0

### Requirement: How far a level alone looks

What a level above 0 without a bridge flag comes to SHALL depend only on the network within four times `held_m` and 50 m of the
stretch, and SHALL be the same in every chunk and at every tile edge. A deck's bound that starts at or passes such a stretch
SHALL travel that much less, `held_m` excepted, than `reach_m`.

#### Scenario: Other tiles and chunks

- **WHEN** an area is baked with tiles of 1 000 m, with tiles of 500 m and in chunks of 3 tiles
- **THEN** its merged lines are the same in all three

### Requirement: The report says what a level did

The report of an area with such stretches SHALL give for roads, rail and walks the length of the stretches with a level above
0 and no bridge flag that lie on the ground, and the length of those that are held up, their ramps included, in metres on the
local plane and within the area's tiles.

#### Scenario: Area with such stretches

- **WHEN** Tokyo is baked
- **THEN** its report holds both lengths for each of the three

### Requirement: One height across a bridge

The walks that share a bridge with a road SHALL have, at every place along it, the height of the road beside them. The heights SHALL
come out the same in every chunk and at every tile edge.

#### Scenario: Walks beside a roadway

- **WHEN** a road bridge of level 3 comes down from 14.6 m to the ground and two walks of level 3 run along its edges
- **THEN** at every cross-section the walks have the height of the road, within a decimetre

### Requirement: What shares a bridge

A walk SHALL share the bridge of a road where both are on bridges of one level and the walk runs beside the road, nearly parallel, with
no more than the gap of the settings between their edges, over most of the way around the place. Two carriageways SHALL share a bridge only by an
outline that holds both, and not where one lies over the other. A railway shares none.

#### Scenario: Two bridges side by side

- **WHEN** two carriageways run side by side on bridges of one level and no outline holds both
- **THEN** each keeps the height it has by itself

#### Scenario: Decks above one another

- **WHEN** a road of level 2 runs along above a road of level 1
- **THEN** they are two decks, and the upper one clears the lower

### Requirement: Outline of a bridge

Where one outline of a bridge in the data holds a road and a walk, the gap between them MAY be wider, and the walk's level one higher or lower than
the road's if the outline holds no road of the walk's own level. A walk SHALL NOT take its height from an expressway without such an outline.

#### Scenario: Sidewalk drawn beneath its road

- **WHEN** an outline holds a road of level 2 and beside it a walk of level 1, and no road of level 1
- **THEN** the walk has the height of the road

### Requirement: One height for the carriageways of a bridge

The carriageways that share a bridge SHALL have one height at every place along it: of those of one level that of the widest, and between two
levels the higher one. None SHALL jump in height along its way, and none SHALL be led below the height it has by itself by one of another level.

#### Scenario: Carriageways of two levels

- **WHEN** an outline holds a carriageway of level 3 that comes down toward its end and beside it one of level 2 that stays up
- **THEN** both have the height of the upper one there, and neither goes down into the ground

### Requirement: A level that only orders the drawing

A stretch on a bridge shorter than 30 m that nothing crosses beneath, and that joins at both ends stretches of a lower level of which one is a
deck, SHALL take the height of what it joins and not a height of its own level.

#### Scenario: Stairs up to a sidewalk

- **WHEN** a flight of steps of level 2, a few metres long, joins the sidewalk of a bridge of level 1 at 6.5 m
- **THEN** its upper end lies at 6.5 m and no vertex of it lies higher

#### Scenario: Short bridge over another

- **WHEN** a stretch of level 2 as short as that crosses a road of level 1 without sharing a connector
- **THEN** it clears the road as before

### Requirement: Decks of one level kept apart

Two lines that cross without a shared connector SHALL be kept apart by the clearance of the lower one, also where both are bridges of one level, as far as the ways on both sides give room for the climb. The bake SHALL decide which is above from the levels, from which of the two is a bridge at the crossing and from where their spans end; two railways and two walks of one level SHALL stay as they are. The report SHALL count the decks of one level it parted and the crossings that miss their clearance.

#### Scenario: Overpass beside a stream

- **WHEN** a motorway with a short bridge over a stream passes beneath an overpass of the same level near by
- **THEN** the overpass stands above the motorway with full clearance and the motorway runs on beneath it

#### Scenario: Ramp beneath a bridge

- **WHEN** a line passes beneath one bridge on its way up to another
- **THEN** its ramp begins behind the first and does not climb into its deck

### Requirement: Short bridges over water lie low

A bridge of at most 60 m that crosses no road, railway or walk SHALL lie about as high as its road on either side, as a deck from bank to bank. So SHALL one between two junctions that is too short to climb to its height.

#### Scenario: Road over a brook

- **WHEN** a level road has a bridge of 20 m over a brook
- **THEN** the road stays level and has no hump at the bridge

#### Scenario: Railway on a bank

- **WHEN** the railway on either side of such a bridge is held up by its level
- **THEN** the bridge stands as high as the bank

### Requirement: A junction on a deck is one platform

Bridge pieces of one level that meet through connectors SHALL share one even surface. A walk, cycleway or track of that level that crosses them SHALL lie in it. No road or railway SHALL rise faster than its grade allows where its line gives room for the climb.

#### Scenario: Crossing above a motorway

- **WHEN** two avenues cross on a deck that is mapped as many short bridge pieces with walks around it
- **THEN** all of them lie on one surface and no walk rises above the road it crosses

### Requirement: Bridges without a level

A bridge whose level the data do not state SHALL stand one level up between two places near one another at which it crosses a road or a railway or joins a higher deck, and SHALL keep the height of a low bridge elsewhere and beneath a deck that has a level.

#### Scenario: Viaduct over a row of streets

- **WHEN** a railway bridge without a level crosses several streets
- **THEN** it stays at one height from the first to the last of them

### Requirement: Railways on a bridge do not lift the streets beneath

Where a connector joins a railway that runs through on a bridge with streets that all lie on the ground there, the bake SHALL leave the streets on the ground. Trams and light railways, which run in streets, SHALL stay joined with them.

#### Scenario: Junction beneath a railway viaduct

- **WHEN** four streets meet on the ground and share a connector with a railway on its viaduct above them
- **THEN** the junction lies on the ground and the railway keeps its height
