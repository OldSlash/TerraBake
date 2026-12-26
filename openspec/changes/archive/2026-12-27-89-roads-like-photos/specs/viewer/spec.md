# Spec Delta

## MODIFIED Requirements

### Requirement: Roads and rail as ribbons

The viewer SHALL draw each segment as a ribbon along its line, as wide as its width span
where it has one and as its class's width in the viewer's table elsewhere, half that width
where the segment is one-way, with joins at vertices and no gap where a span starts or
ends. On the ground a road SHALL be no wider than the room it has beside the lines that run along it, in every look, since a stated
width is often that of the whole street.

#### Scenario: Width changes along a road

- **WHEN** a road has a width span over part of its length
- **THEN** the ribbon changes width at the span's vertices without a gap

#### Scenario: Two carriageways

- **WHEN** a motorway is mapped as two one-way segments 12 m apart
- **THEN** each ribbon is half the motorway width, and the two do not overlap

#### Scenario: Width of the whole street on both carriageways

- **WHEN** two one-way carriageways 14 m apart both state a width of 30.5 m
- **THEN** neither covers the other in any look

### Requirement: Walls drawn

The viewer SHALL draw each wall as a thin body standing on the ground along its line, as
tall as its height, as wide as its kind's width in the viewer's table (wall 0.4 m,
retaining wall 0.8 m, city wall 2.5 m), in a stone colour for city walls and a concrete
colour otherwise, shaded like the buildings, using the depth buffer, in one draw call. A wall that runs along the edge of a
bridge deck over most of its length and over water is the parapet of that bridge and SHALL NOT be drawn.

#### Scenario: City wall

- **WHEN** a city wall of height 6.0 m runs along a line
- **THEN** a stone wall 6 m tall and 2.5 m wide stands along it

#### Scenario: Walls switched off

- **WHEN** `?layers=` does not name `walls`
- **THEN** no wall is drawn

#### Scenario: Parapet mapped as a wall

- **WHEN** a wall is mapped along each edge of Boston University Bridge
- **THEN** no wall stands in the river beside the bridge

### Requirement: Parapets

A bridge stretch of a road, footway, path, cycleway or steps SHALL have a low parapet along each edge that is an outer edge of its
deck. Between two lines of one deck there SHALL be a kerb at the most, and none SHALL stand across a way that joins the deck. A
rail deck SHALL have none: the tracks of a viaduct are separate lines side by side.

#### Scenario: Tracks side by side

- **WHEN** two tracks of a viaduct run side by side or cross at a switch
- **THEN** no parapet stands between or across them

#### Scenario: Roadway and sidewalk

- **WHEN** a roadway and the sidewalk beside it are one deck
- **THEN** a parapet stands at the outer edge of the sidewalk and none between the two

### Requirement: Piers under decks

Under each deck whose underside lies more than 3 m above the ground, the viewer SHALL place one row of piers for all lines of the deck: on
land every 30 m for roads, 12 m for rail and 15 m for light ways. None SHALL stand on a drawn road, walk or railway beneath, on the
ground or on a lower deck: a pier SHALL stand beside it, be narrower, two columns, or left out. Piers SHALL depend on the file alone.

#### Scenario: Same piers on reload

- **WHEN** the same file is loaded twice
- **THEN** the piers stand at the same positions with the same heights

#### Scenario: No pier on a street

- **WHEN** a pier position falls on a street that runs under the deck
- **THEN** no pier stands on the street

#### Scenario: Pier of a sidewalk

- **WHEN** a sidewalk lies on the deck of a road bridge
- **THEN** it has no piers of its own, and none stands in the roadway

### Requirement: Real gaps stay

The viewer SHALL NOT close what the data leaves apart: ends that share no point of the data, or that
lie at different heights, stay as they are. The strip between a roadway and the walk of the same bridge is no such gap.

#### Scenario: Bridge over a road

- **WHEN** a bridge crosses a road without sharing a point with it
- **THEN** the two are drawn apart as before

#### Scenario: Walk that ends

- **WHEN** a raised walk ends and nothing begins at its last point
- **THEN** it ends there, closed by an end face

#### Scenario: Two carriageways

- **WHEN** two carriageways run on bridges side by side with a gap of several metres between them
- **THEN** the gap stays open

## ADDED Requirements

### Requirement: Piers over water

Over water the piers of a deck SHALL stand at the banks and on islands. Where the way between two of these is longer than the longest
span of the viewer's table, more SHALL stand between them, at equal parts of the way. The longest span MAY be shorter over water wider than 300 m,
which bridges cross on many piers.

#### Scenario: Narrow river

- **WHEN** a bridge crosses a river narrower than the longest span
- **THEN** piers stand at its banks and none in the water

#### Scenario: Wide river

- **WHEN** a road bridge crosses a river of 200 m
- **THEN** two rows of piers stand in the water, which divide the way into three equal parts

### Requirement: One deck for the lines of a bridge

A roadway and the walks that share its bridge SHALL be drawn as one deck in every look: one top without a gap, one underside and
one pair of outer edges, with the walks lying on it beside the roadway, which is as wide as the file has it.

#### Scenario: Bridge with two sidewalks

- **WHEN** Tenjinbashi in Osaka is seen from above and from the side
- **THEN** no water shows between the roadway and its sidewalks, and the bridge has one body

### Requirement: Junction on the ground as one surface

Where three or more arms of streets meet on the ground, the place SHALL be drawn as one paved surface over the ends of the roads, with rounded
corners at the kerbs and without a road's edge, kerb or lane line across it. Drives, tracks and walks count as no arm. Junctions so close that the
road between them has no length of its own SHALL be one surface. Mapped green, buildings and water between the roads SHALL stay.

#### Scenario: Side street into a main road

- **WHEN** a side street meets a main road
- **THEN** its mouth is open, both corners are rounded, and no line of either road runs across the other

#### Scenario: Divided roads that cross

- **WHEN** two divided roads cross at four points a few metres apart
- **THEN** the middle is one surface, without lines or kerbs between the four points

#### Scenario: Island kept

- **WHEN** a strip of green or a building lies inside a cluster of junctions
- **THEN** it is still there

### Requirement: Junctions that keep their lines

Off the ground, in tunnels, at trenches and where no sound surface can be made, a junction SHALL be drawn by its lines, whole. A ramp MAY begin at a
junction on the ground, whose surface climbs with it. At a fork of less than 30 degrees the lane lines go on.

#### Scenario: Fork on a viaduct

- **WHEN** a ramp leaves an expressway on a viaduct
- **THEN** no surface lies there, and the two decks are cut into one another

#### Scenario: Bridge that begins at a crossing

- **WHEN** a bridge begins to climb at a crossing of streets
- **THEN** the crossing is one surface, and no lane line of the bridge runs through it

### Requirement: Roundabouts and wide streets

A ring that roads join from outside SHALL be drawn as the road it is mapped as, with its junctions as other junctions, and its island SHALL stay
as mapped. Carriageways of one street that run side by side SHALL share the room between them, and none SHALL be drawn over another.

#### Scenario: Ring mapped twice

- **WHEN** Democracy Monument in Bangkok, mapped as two rings, one inside the other, is seen from above
- **THEN** it is one paved ring around the island, open into every road that joins it

#### Scenario: Mapped median

- **WHEN** a strip of green is mapped between two carriageways
- **THEN** the strip stays

### Requirement: Same picture from tiles and in every look

Decks and junctions SHALL be the same in a joined file and in its tile set, with terrain and without, and the same places SHALL be
joined in every look.

#### Scenario: Junction on a tile border

- **WHEN** a junction lies on the border of two loaded tiles
- **THEN** it is drawn as in the joined file
