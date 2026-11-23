## MODIFIED Requirements

### Requirement: Drawing order of flat layers

Flat layers SHALL be drawn in a fixed order with polygon offset: ground first, writing
depth so that nothing below the ground shows through it except where a trench opens it
(the openings are marked before the ground without drawing colour); the other flat layers
after it without writing depth. Buildings and raised and sunken
features SHALL use the depth buffer. Near and far planes SHALL follow the camera's distance
to the ground.

#### Scenario: Ground does not flicker

- **WHEN** the camera looks at the ground from 10 km and from 100 m
- **THEN** the ground shows no flicker against any other surface

#### Scenario: Nothing below the ground shows

- **WHEN** the camera looks at a tunnel's route from a low angle with tunnels switched off
- **THEN** no part of the tunnel, and no part of a trench outside its opening, is visible

### Requirement: Roads and rail as ribbons

The viewer SHALL draw each segment as a ribbon along its line, as wide as its width span
where it has one and as its class's width in the viewer's table elsewhere, half that width
where the segment is one-way, with joins at vertices and no gap where a span starts or
ends.

#### Scenario: Width changes along a road

- **WHEN** a road has a width span over part of its length
- **THEN** the ribbon changes width at the span's vertices without a gap

#### Scenario: Two carriageways

- **WHEN** a motorway is mapped as two one-way segments 12 m apart
- **THEN** each ribbon is half the motorway width, and the two do not overlap

### Requirement: Bridges raised, tunnels hidden

The viewer SHALL draw each vertex of a segment at the height the file gives it, tint
bridge stretches, and leave stretches with a tunnel span out unless tunnels are switched
on. A stretch whose heights are all 0 SHALL lie flat on the ground.

#### Scenario: Stacked expressways

- **WHEN** two bridge stretches with orders 1 and 2 cross
- **THEN** the order-2 stretch is drawn above the order-1 stretch, at the heights in the
  file

#### Scenario: Rail tunnel

- **WHEN** a rail segment has a tunnel span
- **THEN** that stretch is not drawn and the rest of the segment is

#### Scenario: Deck meets a tunnel

- **WHEN** a deck runs into a tunnel span within one segment
- **THEN** the deck comes down along its end as its heights say, enters a trench below
  the ground, and the trench ends at a portal where the tunnel span starts

#### Scenario: Ramp as long as the file says

- **WHEN** a road rises onto a deck over three edges
- **THEN** the ribbon rises over the same three edges with the heights of the file, not
  over one edge

### Requirement: Ribbons in the drawing order

Ribbons at ground level SHALL be drawn after ground, green areas and water, without
writing depth, ordered by level and then by class rank; raised and sunken stretches SHALL
use the depth buffer.

#### Scenario: Road over ground

- **WHEN** a road lies on the ground plane
- **THEN** it is drawn over the ground without flicker

#### Scenario: Lower level drawn first

- **WHEN** a level −1 primary road at height 0 and a level 0 residential street overlap
- **THEN** the residential street is drawn over the primary road, although primary ranks
  above residential

## ADDED Requirements

### Requirement: Decks as bodies

A stretch above the ground SHALL be drawn as a body: its top at the file's heights, sides
down by the deck thickness the file's height settings give, and an underside. A raised road
or rail stretch without a bridge span SHALL have its sides reach the ground; a raised
footway, path, cycleway or steps stretch SHALL be a thin deck, with no sides to the ground.
Every face SHALL be shaded by its direction, like the buildings.

#### Scenario: Deck seen from the side

- **WHEN** a deck is seen from a low angle
- **THEN** its side and underside are visible and shaded differently from its top

#### Scenario: Ramp walls

- **WHEN** a road rises onto a deck
- **THEN** the raised part of the road has sides down to the ground and no gap under it

#### Scenario: Stairs of a footbridge

- **WHEN** steps go down from a footbridge to the ground
- **THEN** they are drawn as a sloping thin deck, open below, with no wall under them

### Requirement: Parapets

A bridge stretch of a road, footway, path, cycleway or steps SHALL have a low parapet along
each edge. A rail deck SHALL have none: the tracks of a viaduct are separate lines side by
side.

#### Scenario: Tracks side by side

- **WHEN** two tracks of a viaduct run side by side or cross at a switch
- **THEN** no parapet stands between or across them

### Requirement: Piers under decks

Under each bridge span whose underside lies more than 3 m above the ground, the viewer
SHALL place piers along the span from its first vertex at a fixed spacing: 30 m for roads,
12 m for rail, 15 m for footways, paths, cycleways and steps. A pier that would stand on a
lower drawn ribbon SHALL be left out. Piers SHALL depend on the file alone.

#### Scenario: Same piers on reload

- **WHEN** the same file is loaded twice
- **THEN** the piers stand at the same positions with the same heights

#### Scenario: No pier on a street

- **WHEN** a pier position falls on a street that runs under the deck
- **THEN** no pier is drawn there

### Requirement: Trenches and portals

A stretch below the ground outside a tunnel span SHALL be drawn at its heights between
walls that rise from its edges to the ground, and the ground SHALL be open above it. Where
a tunnel span starts or ends next to such a stretch, a dark portal face SHALL close the
trench from the road up to the ground.

#### Scenario: Approach into a tunnel

- **WHEN** a road descends into a tunnel
- **THEN** it is seen going down between two walls into a dark portal, and the ground
  is closed over the tunnel beyond the portal

### Requirement: Ghost tunnels on request

Tunnel stretches SHALL be hidden by default. A switch and `?tunnels=1` SHALL show them as
translucent ribbons over the flat layers.

#### Scenario: Tunnels switched on

- **WHEN** `?tunnels=1` is given for the Tokyo file
- **THEN** the subway lines under Tokyo Station are drawn as translucent ribbons over the
  map, and the buildings still hide what lies behind them

### Requirement: Indoor and covered stretches hidden

Stretches with an indoor or a covered span SHALL be hidden by default. A switch and
`?indoor=1` SHALL show them.

#### Scenario: Station passages

- **WHEN** the Tokyo `tokyo-station` view is shown without `?indoor=1`
- **THEN** no footway with an indoor span is drawn

### Requirement: Ribbons in a fixed number of draws

All ground ribbons SHALL be drawn in one draw call and all raised and sunken stretches
with their portals in one more, piers in one, the trench openings in one, and ghost
tunnels in one when shown, whatever the number of classes. The class switches SHALL keep
working.

#### Scenario: Draw calls of roads and rail

- **WHEN** the Tokyo overview is shot with `?layers=segments` and tunnels switched off
- **THEN** the counters show at most five draw calls: the ground and four for roads and
  rail

#### Scenario: Class switched off

- **WHEN** the footway switch is turned off
- **THEN** no footway is drawn and the number of draw calls does not grow
