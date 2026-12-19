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

Each stretch between span boundaries SHALL get a target height: a bridge or a stretch with
a level above 0 at 6.5 m per level; a bridge without a level at 3.0 m; a tunnel, indoor or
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
ground, where it lies at 0; it SHALL hold its height where it meets a tunnel. Steps SHALL
NOT hold a deck height: they are the way between the deck and the ground and climb at their
grade.

#### Scenario: Footbridge with stairs

- **WHEN** a level-1 footbridge ends at a flight of steps, also mapped as a level-1 bridge,
  whose lower end meets a sidewalk on the ground
- **THEN** the footbridge stays at 6.5 m to its end, the steps go down from 6.5 m at their
  grade, and the sidewalk stays at 0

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
library, and written into the file's header with the other settings.

#### Scenario: Height per level changed

- **WHEN** `bake.toml` sets the height per level to 7.0 m
- **THEN** a level-1 deck that crosses nothing has height 70, and the header records 7.0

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

Every bound the height rules give a node SHALL come from a path along the network whose
allowance, its grade times its length summed edge by edge, is at most `[heights] reach_m`
(1 400 m) times the lowest grade of `[heights]`, and the search SHALL pass only nodes that
a height other than 0 reaches within that allowance; so a vertex's height depends only on
the network within twice `reach_m` of it. The bake SHALL refuse a `[tiles] margin_m` below
twice `reach_m`, naming both values.

#### Scenario: Network beyond the reach

- **WHEN** segments are added to a network, every vertex of them farther than twice
  `reach_m` from every vertex of a given segment
- **THEN** that segment's heights do not change

#### Scenario: Margin below twice the reach

- **WHEN** `bake.toml` sets `reach_m` to 1 600 m and `margin_m` to 3 000 m
- **THEN** the bake stops before reading, naming both values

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
pair of edges shares, and "Clearance where lines cross" SHALL hold there. The native bake
SHALL take the same point as the reference.

#### Scenario: Road drawn on a railway

- **WHEN** a level-1 road is drawn on the coordinates of a level-0 railway over one edge
  200 m long, with nodes of its own
- **THEN** its deck is 7.5 m high at an end of that stretch (6.0 m clearance plus 1.5 m
  thickness) in both bakers, and the native tile has the bytes of the reference's

#### Scenario: Parallel lines apart

- **WHEN** a level-1 road runs parallel to a level-0 railway 5 m to its side
- **THEN** the two do not cross and no hump is added
