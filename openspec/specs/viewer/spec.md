# viewer Specification

## Purpose

A minimal browser page that reads a city file by itself and draws it, so that the format
and the bake can be checked by eye and by screenshots. It loads, shows, and lets the user
move around; nothing more.

## Requirements

### Requirement: Separate and without a build step

The viewer SHALL live in `viewer/`, SHALL import nothing from outside `viewer/`, and SHALL
run as static files served by any static web server, with no build step and no package
installation.

#### Scenario: Served by the standard library

- **WHEN** a static file server without `/api/` serves the repository root and
  `/viewer/index.html?file=/data/baked/tokyo.<ext>` is opened
- **THEN** the page loads the file and draws it

### Requirement: Loading a file

The viewer SHALL load a city file named by `?file=`, chosen from the folder list, or
dropped onto the page, read it with the viewer's own reader, and show any read error on
the page as well as in the console.

#### Scenario: Damaged file

- **WHEN** a damaged city file is loaded
- **THEN** the page shows the reader's error message and the block it names, and draws
  nothing from that file

#### Scenario: File dropped onto the list

- **WHEN** a city file is dropped onto the folder list
- **THEN** the list is hidden and the file is drawn

### Requirement: Maps without enhanced data

The viewer SHALL draw a joined map of version 0 or 1, or a set of tiles, whose data are not enhanced as its data stand, and SHALL say once, in the page's language, that
its data are not enhanced and which command does that, with the path of the map or of the set's folder, until the reader closes it. It SHALL say nothing of a map or a set with
enhanced data, of a single tile, or with `still=1`. Of a line that enhanced tiles have in pieces it SHALL draw the corrections of every piece.

#### Scenario: Old map opened

- **WHEN** `?file=/data/baked/boston.city.parquet` names a file of version 0
- **THEN** the map is drawn, and the page shows `terrabake enhance data/baked/boston.city.parquet`

#### Scenario: Set opened

- **WHEN** `?file=/data/baked/boston/set.json` names a set whose data are not enhanced
- **THEN** its tiles are drawn, and the page shows `terrabake enhance data/baked/boston`

### Requirement: Buildings drawn

The viewer SHALL draw each building as its outline extruded from its lower height to its
height, with holes open and every outer ring drawn, on a flat ground plane covering the
area's extent (`extent_m`). A height the file only assumes, and the lower height of a building that has none, SHALL give way to a street
beneath it or a deck above it as the requirements on streets and buildings in one place say.

#### Scenario: Courtyard

- **WHEN** a building with a hole is drawn
- **THEN** the hole is open from above and its inner walls are drawn

#### Scenario: Ground under the whole area

- **WHEN** the Tokyo file is shown without terrain
- **THEN** the ground plane reaches from −5 000 to 5 000 m east and north of the anchor

### Requirement: Moving around

The viewer SHALL let the user pan, zoom and tilt with the mouse, and move forward, back,
sideways, up and down with the keyboard.

#### Scenario: Keyboard flight

- **WHEN** the user holds the forward key
- **THEN** the camera moves forward over the map at a speed that grows with its distance from what it
  looks at

### Requirement: Counters on screen

The viewer SHALL show the frame rate, draw calls, triangles and the bytes of geometry it
uploaded.

#### Scenario: Counters present

- **WHEN** a file is shown
- **THEN** the four counters are visible and update while the camera moves

### Requirement: Addressable state

The viewer SHALL take a named view with `?view=`, an explicit camera with `?cam=`
(target longitude and latitude, distance, heading, tilt), the layers to draw with
`?layers=`, and a colour mode with `?colour=`. `height-source` colours buildings by
height source with a legend.

#### Scenario: Named view

- **WHEN** `?view=palace-moats` is given for the Tokyo file
- **THEN** the camera is placed as `views.json` defines that view

#### Scenario: Unknown view

- **WHEN** `?view=` names a view that the area does not have
- **THEN** the page shows an error naming the view and the views that exist

### Requirement: Ready mark

The viewer SHALL mark itself ready only after the file is read, the meshes are built and
the first frame with them is drawn, and SHALL mark itself failed on any error.

#### Scenario: Waiting for ready

- **WHEN** a program opens the page and waits for the mark
- **THEN** the mark is set to ready only after the first full frame, or to failed with
  the error message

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

### Requirement: Classes can be hidden

The viewer SHALL let the user hide road and rail classes, and SHALL take the hidden
classes from `?hide=` as well.

#### Scenario: Footpaths hidden

- **WHEN** `?hide=footway,path` is given
- **THEN** no footway or path is drawn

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

### Requirement: Water drawn

The viewer SHALL draw water polygons as flat surfaces with their holes open, and water
lines as ribbons with a width per kind from its table, both in one water colour, after
ground and green areas and before roads, without writing depth.

#### Scenario: Island in a moat

- **WHEN** a moat polygon with an island is drawn
- **THEN** the island shows the ground or green beneath, not water

#### Scenario: Bridge over water

- **WHEN** a raised bridge crosses a river polygon
- **THEN** the bridge is drawn above the water and the water below it is visible from
  the side

### Requirement: Green areas drawn

The viewer SHALL draw green areas as flat surfaces with holes open, park and grass in one
colour and forest in a darker one, after the ground and before water, with forest drawn
over park and grass, without writing depth.

#### Scenario: Forest in a park

- **WHEN** a forest lies inside a park
- **THEN** the forest's colour shows over the park's where they overlap

### Requirement: Template trees in forest

The viewer SHALL place template trees by its own placement rule on the grid that
`?treestep=` sets, and draw each as one template (a cone on a short trunk) scaled by its
size factor, as instances of a single mesh, using the depth buffer.

#### Scenario: Same trees on reload

- **WHEN** the same file is loaded twice
- **THEN** the trees stand at the same positions with the same sizes

### Requirement: No trees on roads or trails

The viewer SHALL leave out a template tree whose trunk would stand on the drawn ribbon of a road, rail or trail or on the surface of a
junction.

#### Scenario: Trail through forest

- **WHEN** a trail runs through a forest
- **THEN** no tree stands on the trail's ribbon, and trees stand on both sides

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
land every 30 m for roads, 12 m for rail on its own ground and 15 m for light ways. None SHALL stand on a drawn road, walk or railway
beneath, on the ground or on a lower deck, nor in the surface of a crossing on one: a pier SHALL stand beside it, be narrower, two columns, or left out. Piers SHALL depend on the file alone.

#### Scenario: Same piers on reload

- **WHEN** the same file is loaded twice
- **THEN** the piers stand at the same positions with the same heights

#### Scenario: No pier on a street

- **WHEN** a pier position falls on a street that runs under the deck
- **THEN** no pier stands on the street

#### Scenario: Corner of a crossing on a lower deck

- **WHEN** a pier position falls into the round corner of a crossing whose roads lie on a deck beneath
- **THEN** the pier stands clear of the corner and its railing

#### Scenario: Pier of a sidewalk

- **WHEN** a sidewalk lies on the deck of a road bridge
- **THEN** it has no piers of its own, and none stands in the roadway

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

### Requirement: Indoor stretches hidden, covered ones drawn

Stretches with an indoor span SHALL be hidden by default. A covered stretch SHALL be drawn like any other on the ground and
on a bridge, and hidden only where what covers it hides it: below the ground, and raised without a bridge span inside a building.
A switch and `?indoor=1` SHALL show the hidden ones.

#### Scenario: Station passages

- **WHEN** the Tokyo `tokyo-station` view is shown without `?indoor=1`
- **THEN** no footway with an indoor span is drawn

#### Scenario: Shopping street under a roof

- **WHEN** a pedestrian street on the ground has a covered span
- **THEN** the street is drawn between the shops

#### Scenario: Covered footbridge

- **WHEN** a footbridge over an avenue has a covered span
- **THEN** its deck is drawn at its height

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

### Requirement: Land use drawn

The viewer SHALL draw land use as flat surfaces with holes open, one colour per kind from
its table, with residential, commercial and industrial in one shared colour, rock grey,
scree a lighter grey and glacier white. Base kinds (all but sport, playground, plaza and
parking) SHALL be drawn after the ground and before the green layer; the surface kinds after
the forest and before water; all without writing depth, in two draw calls.

#### Scenario: Pitch in a park

- **WHEN** a sports pitch lies inside a park with forest over it
- **THEN** the pitch's colour shows over the park's and the forest's

#### Scenario: School under a park

- **WHEN** a park lies inside school grounds
- **THEN** the park's colour shows over the school's

#### Scenario: Scree above the forest

- **WHEN** a scree polygon lies above the tree line
- **THEN** it shows in its light grey, not in the ground colour or the sand colour

### Requirement: No trees on open surfaces

The viewer SHALL leave out a template tree whose position lies inside a land use feature
of kind sport, playground, plaza or parking.

#### Scenario: Playground in forest

- **WHEN** a playground lies inside a forest polygon
- **THEN** no tree stands on the playground, and trees stand in the forest around it

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, `?terrain=<path>` (a single file) or
the terrain switch, and without them SHALL draw exactly as before. `?terrain=1` SHALL load
the terrain file beside the city file or, for a tile set, the terrain tile beside each
loaded city tile (`<i>_<j>.terrain.parquet`) from the same folder.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

#### Scenario: Terrain asked for on a tile set

- **WHEN** `?file=../data/baked/tokyo/set.json&terrain=1` is opened with Tokyo's terrain
  tiles baked beside its city tiles
- **THEN** the terrain tile of every loaded city tile is loaded, the map is drawn on its
  ground, and the page is marked ready

#### Scenario: Set without terrain

- **WHEN** a tile set whose `set.json` has no terrain part is opened with `?terrain=1`
- **THEN** the page shows an error saying that the set has no terrain tiles and naming
  `terrabake bake-terrain`, and marks itself failed

#### Scenario: Terrain tile missing

- **WHEN** a tile set is opened with `?terrain=1` and the terrain tile of one loaded city
  tile cannot be loaded
- **THEN** the page shows an error naming that terrain tile and marks itself failed

### Requirement: Terrain file must belong to the city file

The viewer SHALL compare the terrain file's `system` and `extent_m` with the city file's
and, when either differs, show an error naming the field and mark itself failed without
draping.

#### Scenario: Terrain of another area

- **WHEN** Tokyo's city file is loaded with Osaka's terrain file
- **THEN** the page shows an error naming `system` and marks itself failed

### Requirement: Ground from the terrain grid

With terrain, the ground SHALL be a mesh of points every `?terrainstep=` metres (20 m by
default, a whole multiple of the file's spacing), at the heights of the shaped ground, in place of the
flat ground plane, keeping the ground's role in the drawing order and the stencil. Squares in which it would leave a street
by more than 0.3 m, and those along a bank higher than 1 m, SHALL be cut finer, but not on a map drawn light.

#### Scenario: Mountain drawn

- **WHEN** the Kamikōchi overview is shown with terrain
- **THEN** the valley and the mountains around it are drawn as one ground surface

#### Scenario: Finer beside coarser

- **WHEN** a part of the ground drawn finer lies beside one drawn with the usual step
- **THEN** no gap and no step shows between them

### Requirement: Flat layers lie on the ground

With terrain, the triangles of every flat layer (land use, green, water, ground ribbons,
trench openings, ghost tunnels) SHALL be cut along the ground mesh's edges and each of
their vertices SHALL take the ground mesh's height at it, so that no flat layer passes
below or above the ground surface. Their drawing order SHALL not change.

#### Scenario: River on a slope

- **WHEN** a water line crosses a slope of the Kamikōchi valley
- **THEN** it is drawn on the slope over its whole length, without parts hidden under the
  ground

### Requirement: Ground shaded by its slope

With terrain, the ground and the flat layers SHALL be drawn with the shade of the slope
under them, lit from the scene's sun, so that relief reads in a picture; level ground
SHALL keep the colour it has without terrain.

#### Scenario: Slope facing away from the sun

- **WHEN** a slope of Kamikōchi faces away from the sun
- **THEN** the ground and the forest on it are drawn darker than on level ground, and
  level ground in Tokyo is drawn in its colour without terrain

### Requirement: Standing features on the ground

With terrain, each building SHALL stand at the lowest height of the shaped ground along
its outline; walls and template trees SHALL stand on the ground at each vertex and
position; piers SHALL reach from a deck's underside down to the ground below them.

#### Scenario: Building on a slope

- **WHEN** a building stands on ground that rises across its outline
- **THEN** its base is at the lowest of those heights and no part of its base floats

#### Scenario: Dip between two corners

- **WHEN** the ground dips between two corners of a long wall
- **THEN** the wall reaches down into the dip

### Requirement: Decks and trenches straight between their anchors

With terrain, a run of road or rail vertices between two anchors SHALL take as its base
the ground heights at the two anchors, interpolated by length along the line, plus its
file heights; vertices before a part's first anchor or after its last SHALL take that
anchor's ground height.

#### Scenario: Bridge over a valley

- **WHEN** a bridge crosses a valley whose floor lies 20 m below both ends
- **THEN** its deck runs straight from end to end at its file heights above that line,
  not down into the valley

### Requirement: Anchors of a line on the ground

With terrain, a road or rail line SHALL be anchored to the ground at every vertex whose
file height is 0 and at every tunnel mouth, a vertex where a tunnel stretch meets a
stretch that is not a tunnel. A part's first and last vertex SHALL be anchors only when
they do not lie inside a tunnel, and a part without any anchor SHALL be anchored at both.
A cut end that needs an anchor SHALL NOT be an anchor.

#### Scenario: Line cut at the map's edge inside a tunnel

- **WHEN** a rail line enters the map in a tunnel under a hill 160 m high, comes out onto a
  viaduct over a valley whose floor is at 40 m, and leaves the map in another tunnel under
  a hill 290 m high
- **THEN** the viaduct stands on a base between the ground heights at the two tunnel
  mouths, not on the line between the hills at the map's edges

#### Scenario: Cut end on a deck

- **WHEN** a piece of a deck at height 65 ends at a cut of code 1
- **THEN** its last vertex is not an anchor

### Requirement: Camera on the ground

With terrain, the target of a named view and of `?cam=` SHALL lie at the ground height
under it.

#### Scenario: View in the mountains

- **WHEN** a named view of Kamikōchi is opened with terrain
- **THEN** the camera looks at the ground at its target, not at height 0 below it

### Requirement: Markings only on request

The viewer SHALL draw road markings only with `?markings=1` or after the markings switch
is turned on. Without either it SHALL draw exactly as before.

#### Scenario: No markings asked for

- **WHEN** a view of Tokyo is shot without `?markings`
- **THEN** its image equals the accepted image of the same view pixel for pixel over the
  whole picture

### Requirement: Which stretches carry markings

Markings SHALL be drawn on road stretches of the classes motorway, trunk, primary,
secondary, tertiary, residential and unclassified (links included), on the ground and on
decks, and SHALL NOT be drawn on tunnel, indoor or covered stretches, on other classes,
or on rail.

#### Scenario: Footway without lines

- **WHEN** a footway and a tertiary road are drawn with markings on
- **THEN** the tertiary road carries a centre line and the footway carries none

### Requirement: Lanes from the drawn width

The number of lanes per direction SHALL be the drawn half width divided by the lane width
(3.25 m to start with) rounded down, at least 1; on a one-way stretch, the drawn width
divided by the lane width, rounded down, at least 1.

#### Scenario: Lanes of a primary road

- **WHEN** a two-way primary road is drawn 14 m wide
- **THEN** it has 2 lanes in each direction, measured as the number of lane lines plus one
  on each side of the centre line

### Requirement: Lines along the road

A two-way stretch at least 5.5 m wide SHALL carry a centre line, solid on trunk, primary
and secondary roads and dashed on the others; lanes of one direction SHALL be separated
by dashed lines; motorway, trunk and primary stretches SHALL carry a solid line along both
edges. Lines SHALL be 0.15 m wide and dashes 5 m long with 5 m gaps (starting values),
measured on the local plane.

#### Scenario: Narrow street

- **WHEN** a two-way residential street is drawn 5 m wide
- **THEN** it carries no centre line

#### Scenario: Motorway carriageway

- **WHEN** a one-way motorway stretch is drawn 10 m wide
- **THEN** it carries solid lines along both edges and two dashed lines between its three
  lanes

### Requirement: Crosswalks at crossing points

At each crossing point with marking 2 to 8 that lies within half its width plus 1 m of a
marked stretch's line, the viewer SHALL draw a crosswalk across the stretch's full drawn
width, 4 m along the road, patterned by the marking: stripes along the road for 2
(marked), 3 (zebra) and 4 (ladder, with a bar along each side), two bars for 5 (lines),
dashed bars for 6 and 7, and a filled area for 8. Markings 0, 1 and 9 SHALL draw nothing.

#### Scenario: Zebra on a tertiary road

- **WHEN** a crossing point with marking 3 lies on the line of a tertiary road drawn 10 m
  wide
- **THEN** stripes 4 m long, parallel to the road and centred on the point, repeat across
  its whole 10 m width

#### Scenario: Unmarked crossing

- **WHEN** a crossing point has marking 1
- **THEN** nothing is drawn at it

### Requirement: Stop and give-way lines

At each stop point on a marked stretch the viewer SHALL draw a solid line 0.45 m wide
across the full drawn width, perpendicular to the road at the point; at each give-way
point a dashed line of the same width.

#### Scenario: Stop line across a street

- **WHEN** a stop point lies on a residential street drawn 7 m wide
- **THEN** a solid line 7 m long and 0.45 m wide crosses the street at the point

### Requirement: Markings in two draws

Markings on the ground SHALL be one mesh drawn after the ground ribbons without writing
depth; markings on decks SHALL be one mesh on the deck tops, drawn with the depth buffer
and pushed toward the camera by polygon offset.

#### Scenario: Draw calls

- **WHEN** the Tokyo overview is shown with markings
- **THEN** the counters show two draw calls more than without them

### Requirement: Markings on terrain

When terrain is shown, ground markings SHALL be cut and placed on the ground like the
other flat layers, and deck markings SHALL follow their deck.

#### Scenario: Street on a slope

- **WHEN** a marked street climbs a slope with terrain shown
- **THEN** its lines lie on the street over their whole length, without parts hidden under
  the ground

### Requirement: Roads and rail level across on terrain

With terrain, every road or rail stretch on the ground (not a deck, ramp, trench or
tunnel) SHALL be drawn level across its width, at the height of the shaped ground's grid
under its centre line, interpolated bilinearly.

#### Scenario: Road along a slope

- **WHEN** a road drawn 10 m wide runs along a hillside that rises 50 % across it, with
  terrain
- **THEN** both edges of its ribbon lie at the height of the surface under its centre
  line, not 5 m apart

### Requirement: Points where the ground bends

With terrain, a level ribbon's line SHALL get as few points along each edge of the line as keep the
shaped ground's grid and the drawn ground, looked at every 5 m at most, within 0.1 m of the
straight line between two neighbouring points (0.5 m where the map is drawn light), and no points
where they are within it already.

#### Scenario: Road over a hump

- **WHEN** a road crosses a hump 3 m high and 40 m long on otherwise level ground
- **THEN** its centre line has points over the hump only and stays within 0.1 m of the surface at
  every place 5 m apart

#### Scenario: Road on level ground

- **WHEN** a straight road crosses level ground
- **THEN** its ribbon has no points but its own vertices

### Requirement: Level roads not hidden by their own slope

Level ribbons SHALL be drawn after the ground without writing depth, in the ribbons'
drawing order, with every vertex moved toward the camera along its line of sight by its
pull: the most the drawn ground rises above the ribbon at the vertex's cross section, at
the neighbouring ones and at the places between them, plus 0.3 m, divided by the sine of the
line of sight's angle above the horizon, taken as at least 0.25. A vertex moved along its line
of sight stays on the same pixel.

#### Scenario: Road cut into a slope

- **WHEN** the drawn ground lies up to 3 m above a level road at its uphill edge and the
  road is seen from above
- **THEN** the road's whole width is drawn

#### Scenario: Road behind a ridge

- **WHEN** a ridge stands between the camera and a road, farther in front of the road
  along the line of sight than the road's pull
- **THEN** the ridge hides the road

### Requirement: Cut and fill faces

The ground SHALL go over from the height of a street to its own beside it. Along each edge of a level ribbon that still lies 0.5 m or more
above or below the drawn ground beside it, an upright face pulled as the ribbon SHALL close the step, in the ground's colour darkened by the
factor 0.8; in the natural look it SHALL look like a wall of stone. Beside paths, stairs and tracks
the natural and the model look SHALL draw such a face from 3 m on only.

#### Scenario: Road on an embankment

- **WHEN** the ground lies 2 m below a level road's downhill edge
- **THEN** a wall reaches from that edge down to the ground

#### Scenario: Path across a lawn

- **WHEN** a path crosses a lawn whose drawn ground lies 1 m below it
- **THEN** the natural look draws the path on the lawn without a wall beside it

#### Scenario: Two turns of a hairpin

- **WHEN** one turn of a road lies a few metres above the next
- **THEN** each lies at its own height with a wall between them, and no bank covers the lower one

### Requirement: Anchors at the surface height

With terrain, the ground height at an anchor of a road or rail line, from which decks and
trenches take their base, SHALL be the height that the level ribbons take, and not the level of
water; for an anchor beyond a cut, the terrain file's height by the same bilinear rule
from the four grid points it holds for it. Piers, buildings, walls, trees and
the area layers stay on the drawn ground.

#### Scenario: Bridge end on a level road

- **WHEN** a bridge's deck starts where a level road ends
- **THEN** the deck's base at that vertex equals the road's height

#### Scenario: Bridge over a river

- **WHEN** a bridge ends on a quay beside a river that the shaped ground makes level
- **THEN** its deck lies as high as before the river was made level

#### Scenario: Anchor in a loaded neighbour

- **WHEN** an anchor beyond a cut lies in a loaded terrain tile
- **THEN** its height from the four stored points equals the height of that tile's file there
  within 1 mm

### Requirement: Markings on level roads

With terrain and markings on, markings on stretches on the ground SHALL lie on the level
ribbon at its height at their place and SHALL be pulled as the ribbon; markings on decks
stay as they are.

#### Scenario: Crosswalk on a sloping street

- **WHEN** a crosswalk lies on a level road on a slope
- **THEN** its stripes lie at the road's height across the whole width

### Requirement: Level roads only with terrain

Without terrain the viewer SHALL draw roads, rail and markings exactly as before this
change.

#### Scenario: Views without terrain unchanged

- **WHEN** every named view is shot without terrain, with and without markings
- **THEN** each image equals the newest accepted image of the same view over the whole
  picture

### Requirement: Folder list from a folder link

Opened without `?file=`, the viewer SHALL list the folder whose link `?dir=` gives, or
the default folder when `?dir=` is not given, read from the folder listing the server
answers with. A link that is not a full link SHALL be taken relative to the viewer page.
The page SHALL show the folder link, draw no map, and mark itself `list` once the list is
shown.

#### Scenario: Default folder

- **WHEN** `terrabake serve` serves the repository root, `data/baked/` holds
  `tokyo.city.parquet` and `osaka.city.parquet`, `viewer/settings.json` is as shipped,
  and `viewer/index.html` is opened with no parameters
- **THEN** the page shows the list of `../data/baked/` with the maps `osaka` and `tokyo`,
  draws no map, and is marked `list`

#### Scenario: Another folder

- **WHEN** `viewer/index.html?dir=../data/` is opened
- **THEN** the page shows the list of `../data/`, with `baked` among its folders

#### Scenario: Repository served under a path

- **WHEN** the repository is served under a path, so that the viewer page lies at
  `/<prefix>/viewer/index.html`, and the page is opened with no parameters
- **THEN** the list shows the city files of the repository's `data/baked/`, and each of
  them opens

### Requirement: Default folder from the settings

The viewer SHALL take the default folder's link from `default_dir` in
`viewer/settings.json`, relative to the viewer page unless it is a full link, and SHALL
ship that file with `../data/baked/`. Without the file, or without `default_dir` in it,
the default SHALL be `../data/baked/`. A file that is not a JSON object, or a
`default_dir` that is not a non-empty string, SHALL give an error naming the file, and
the page SHALL mark itself failed.

#### Scenario: Default folder changed

- **WHEN** `viewer/settings.json` holds `{"default_dir": "https://maps.example.org/baked/"}`
  and the page is opened with no parameters
- **THEN** the page lists `https://maps.example.org/baked/`

#### Scenario: No settings file

- **WHEN** `viewer/settings.json` is missing and the page is opened with no parameters
- **THEN** the page lists `../data/baked/`

#### Scenario: Broken settings file

- **WHEN** `viewer/settings.json` holds `{"default_dir": 5}` and the page is opened with
  no parameters
- **THEN** the page shows an error naming `viewer/settings.json` and `default_dir`, and is
  marked failed

### Requirement: Folder link typed on the page

The list page SHALL hold a field with the current folder link. When a link is typed into
it and confirmed, the viewer SHALL set the address's `?dir=` to that link as typed and
list that folder.

#### Scenario: Link to another folder

- **WHEN** `https://maps.example.org/baked/` is typed into the field and confirmed
- **THEN** the address holds `?dir=` with `https://maps.example.org/baked/`, and the page
  lists that folder

### Requirement: Entries of the folder list

The list SHALL show a card for each area: a city file (a name ending in `.city.parquet`) or a tile
set, sorted by name, a city file and a set of the same name on one card that opens the file and
carries a link to the set. A card SHALL show the name, the size in MiB with one decimal when the
server gives it, and a picture of the map, drawn by the viewer itself, one map after another, and
kept in the browser until the file changes. The parent folder (none at the server's root) and each
subfolder that is not a tile set SHALL be offered apart from the cards. Names starting with a dot and
every other file, but for a GLB, SHALL be left out.

#### Scenario: Other files left out

- **WHEN** the listed folder holds `tokyo.city.parquet`, `tokyo.report.json`,
  `tokyo.NOTICE.txt`, `tokyo.terrain.parquet` and a folder `.cache`
- **THEN** the list shows one map, `tokyo`, and no folder

#### Scenario: Size of a map

- **WHEN** the server gives the size of `tokyo.city.parquet` as 5 651 036 bytes
- **THEN** its card shows 5.4 MiB

#### Scenario: Up from a folder

- **WHEN** `../data/baked/` is listed
- **THEN** the up link leads to the list of `../data/`; when the listed folder is the
  server's root, there is no up link

#### Scenario: Set beside its joined file

- **WHEN** the listed folder holds `tokyo.city.parquet`, the set folder `tokyo/` with its
  `set.json`, and the folder `other/` without one
- **THEN** the list shows one card, `tokyo`, that opens the file and has a link to the tile set, and
  the folder `other/`, and no folder `tokyo/`

### Requirement: Terrain beside a map

When `<name>.terrain.parquet` lies in the same folder as `<name>.city.parquet`, the map's card SHALL
open it with terrain and carry a second link that opens it flat. A map without a terrain file beside
it SHALL have no such link.

#### Scenario: One map with terrain

- **WHEN** the listed folder holds `boston.city.parquet`, `boston.terrain.parquet` and
  `london.city.parquet`
- **THEN** the card of `boston` opens it with terrain and has a "flat" link, and the card of `london`
  has none

### Requirement: Every choice is an address

Each entry SHALL be a link to the viewer page's address for it: `?dir=` with the
subfolder's link or the parent's, `?file=` with the city file's link, `&terrain=1`
added for a map with terrain, and `&style=` with the look last chosen (the natural one before any
was). Each link SHALL be the folder link with the name appended, in
the folder link's form: relative stays relative, full stays full. The viewer SHALL add no
host, port or path of its own.

#### Scenario: Choosing a map

- **WHEN** `tokyo` is clicked in the list of `../data/baked/`
- **THEN** the address names `?file=` with `../data/baked/tokyo.city.parquet` and no host,
  Tokyo is drawn as with that address opened directly, and the browser's back button
  returns to the list

#### Scenario: Choosing a map with terrain

- **WHEN** the card of `boston` is clicked in the list of `../data/baked/`
- **THEN** the address names `?file=` with `../data/baked/boston.city.parquet` and
  `terrain=1`, and Boston is drawn on its terrain file

#### Scenario: Map on another server

- **WHEN** `boston` is clicked in the list of `https://maps.example.org/baked/`
- **THEN** the address names `?file=` with
  `https://maps.example.org/baked/boston.city.parquet`, and the file is read from there

### Requirement: Folder on another server

When the folder link points to another server, the viewer SHALL list the folder as any
other if that server lets the page read it. Otherwise it SHALL show an error naming the
link and saying that the server refused the read or could not be reached, and mark itself
failed.

#### Scenario: Server that lets the page read

- **WHEN** `?dir=` is the full link to a folder on another server that lets other sites
  read its files
- **THEN** its maps are listed with their sizes, and a map chosen from it is drawn

#### Scenario: Server that refuses

- **WHEN** `?dir=` is the full link to a folder on another server that does not let other
  sites read its files, or that cannot be reached
- **THEN** the page shows an error naming the link and saying the server refused the read
  or could not be reached, and is marked failed

### Requirement: Folder that cannot be listed

When the server answers the folder link with an error, the viewer SHALL show an error
naming the link and the HTTP status and mark itself failed. When the listing holds no
subfolder and no city file, the viewer SHALL say so, name the command `terrabake bake`,
and mark itself `list`.

#### Scenario: Missing folder

- **WHEN** `viewer/index.html?dir=../no-such-folder/` is opened
- **THEN** the page shows an error naming `../no-such-folder/` and the status 404, and is
  marked failed

#### Scenario: Folder without maps

- **WHEN** the listed folder holds no subfolder and no city file
- **THEN** the page says that the folder holds no city files, names `terrabake bake`, and
  is marked `list`

### Requirement: Back from a map to the list

While a map is shown, a button in the top-left corner and the Escape key SHALL open the
list of the folder the map's link points into: the `?file=` link cut after its last `/`,
in the form it was given, or `./` when it has no `/`. For a tile set it SHALL be the
folder that holds the set's folder. For a dropped file it SHALL be the default folder. The
list SHALL be opened without any of the map's view options.

#### Scenario: Back by the button

- **WHEN** Tokyo is shown from
  `?file=../data/baked/tokyo.city.parquet&terrain=1&markings=1` and the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

#### Scenario: Back from a map on another server

- **WHEN** a map is shown from `?file=https://maps.example.org/baked/boston.city.parquet`
  and the button is pressed
- **THEN** the list of `https://maps.example.org/baked/` is shown

#### Scenario: Back by the Escape key

- **WHEN** Tokyo is shown and the Escape key is pressed
- **THEN** the list of `../data/baked/` is shown

#### Scenario: Back from a dropped file

- **WHEN** a city file dropped onto the page is shown and the button is pressed
- **THEN** the list of the default folder is shown

#### Scenario: Back from a tile set

- **WHEN** Tokyo's set is shown from `?file=../data/baked/tokyo/set.json&markings=1` and
  the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

### Requirement: No back button in screenshots

With `?still=1` the viewer SHALL not draw the back button, and every other element on the
page SHALL keep the place it had before this button existed. Without `?still=1` the
button and the counters SHALL both be fully visible and SHALL not overlap.

#### Scenario: Screenshots unchanged

- **WHEN** every named view is shot with the screenshot tool
- **THEN** each image equals the newest accepted image of the same view as `--compare`
  counts it

#### Scenario: Button beside the counters

- **WHEN** a map is shown without `?still=1`
- **THEN** the button sits in the top-left corner and the counters sit to its right,
  neither covering the other

### Requirement: Template tree grid from the address

The viewer SHALL take the grid step of the template trees from `?treestep=` in metres,
20 m when it is not given, and SHALL place trees on a grid of S = step / unit coordinate
units of the file. It SHALL NOT take the grid from the file. A step that is not a number
above 0, or not a whole number of the file's units, SHALL give an error naming `treestep`,
and the page SHALL mark itself failed.

#### Scenario: Default grid

- **WHEN** a file with a unit of 0.1 m is shown without `?treestep=`
- **THEN** its template trees are the candidates of the grid of 200 units that lie in
  forest, and every named view equals its newest accepted image as `--compare` counts it

#### Scenario: Coarser grid

- **WHEN** `?treestep=40` is given for a file with a unit of 0.1 m
- **THEN** the template trees are the candidates of the grid of 400 units that lie in
  forest

#### Scenario: Step not a whole number of units

- **WHEN** `?treestep=0.25` is given for a file with a unit of 0.1 m
- **THEN** the page shows an error naming `treestep` and is marked failed

#### Scenario: File that still holds a tree spacing

- **WHEN** a file baked before this change, whose header holds `tree_spacing` 100, is
  shown without `?treestep=`
- **THEN** its template trees stand on the grid of 200 units, and the field is not used

### Requirement: Template tree placement rule

For grid cell (i, j) of step S, counted from the file's coordinate origin (0, 0) for any
integers i and j, negative ones included, the viewer SHALL compute
h = mix32((i·73856093 mod 2³²) ⊕ (j·19349663 mod 2³²)), with mix32 the 32-bit finaliser
of MurmurHash3, and place the cell's candidate at x = i·S + ⌊(h mod 65536)·S / 65536⌋,
y = j·S + ⌊⌊h / 65536⌋·S / 65536⌋, in integers.

#### Scenario: Pinned candidates

- **WHEN** the candidates of cells (3, 5) and (−1, −1) are computed with S = 200
- **THEN** they stand at (728, 1060) and (−143, −127), the positions the rule gave before
  this change

#### Scenario: Cell west of the origin

- **WHEN** the candidate of a cell (−1, j) is computed
- **THEN** its x lies in [−S, 0)

### Requirement: Template trees inside forest

A candidate SHALL become a template tree when its position lies inside a forest polygon
of the file by the even-odd rule over all the polygon's rings and no clearance of the
viewer leaves it out; its size factor SHALL be 0.8 + 0.4·(mix32(h) mod 1024)/1024.

#### Scenario: Clearing

- **WHEN** a candidate falls inside a hole of a forest polygon
- **THEN** no tree is placed there

### Requirement: No credit on screen

The viewer SHALL draw no credit line, licence link or file hash on the page, in any mode
and for any file, city or terrain. The SHA-256 of the loaded city file SHALL be kept in the
page's state for tools that need it.

#### Scenario: Nothing written over the map

- **WHEN** any file is shown, with or without `?still=1` and with or without terrain
- **THEN** no attribution line, licence link or hash appears on the page, and no button
  shows them

#### Scenario: Hash for tools

- **WHEN** a file has been read
- **THEN** `window.viewerState.sha256` holds the SHA-256 of the loaded city file

### Requirement: Camera in degrees through the file's system

The viewer SHALL convert the target of `?cam=` and of a named view from degrees to the
map's metres with the transverse Mercator of the file's `system`, the projection the bake
uses, and SHALL NOT convert any vertex of a file. Without `?cam=` and without an overview
view, the camera SHALL aim at the centre of `extent_m`.

#### Scenario: Camera at the anchor

- **WHEN** `?cam=` names the anchor of the Tokyo file
- **THEN** the camera's target lies at x = 0, y = 0

#### Scenario: Same place as the bake

- **WHEN** the viewer's projection converts the corners of Tokyo's box
- **THEN** each result lies within 1 mm of the bake's projection of the same corner, as
  recorded in the viewer's tests

### Requirement: File without a coordinate system

A city file whose header has no `system` or no `extent_m` SHALL be refused with an error
naming the missing field, and the page SHALL mark itself failed.

#### Scenario: File baked before the anchored system

- **WHEN** a city file whose header holds `origin` and `m_per_degree` but no `system` is
  opened
- **THEN** the page shows an error naming `system` and is marked failed

### Requirement: Loading a tile set

`?file=` naming a file called `set.json` SHALL open a point set, or with `&strip=<k>` one
strip of a grid. The viewer SHALL take the tile names from the server's listing of the tile
folder and from nothing else, SHALL read each tile it loads with its own reader and SHALL
show any error naming the file. A `set.json` dropped onto the page SHALL be refused with an
error saying that a set is opened by its link.

#### Scenario: Tokyo's set opened

- **WHEN** `?file=../data/baked/tokyo/set.json` is opened with Tokyo's 1 000 m set baked
- **THEN** its 100 tiles are read from `../data/baked/tokyo/tiles/`, drawn, and the page
  is marked ready

#### Scenario: Legacy folder

- **WHEN** a tile folder holds a `tile-index.json` naming three of its ten tiles, left by
  an earlier native bake
- **THEN** the viewer does not ask for that file and opens the ten tiles of the listing

#### Scenario: Tile missing

- **WHEN** the server answers a selected tile with 404
- **THEN** the page shows an error naming that tile and the status 404 and is marked failed

#### Scenario: Index without city tiles

- **WHEN** a set.json without a city part is opened
- **THEN** the page fails with an error naming the set and the city bake command

#### Scenario: Dropped index

- **WHEN** a set.json is dropped onto the folder list
- **THEN** the page shows an error saying that a tile set is opened by its link and is marked failed

### Requirement: Tiles placed by one translation

The viewer SHALL draw every vertex at its integer coordinates from the system's origin,
less one scene origin common to all loaded tiles, times the unit. It SHALL NOT convert
any vertex to another system and SHALL give no tile a transform of its own, so that a
point two tiles share takes the same position in the scene, bit for bit.

#### Scenario: Shared border point

- **WHEN** a lake is cut by the border x = 10 000 between tiles (0, 0) and (1, 0) and both
  tiles are loaded
- **THEN** each point of the lake on that border has the same scene coordinates, bit for
  bit, in the buffers built from both tiles

#### Scenario: Set of a strip far from the equator

- **WHEN** a set of strip 139 whose tiles lie about 3 950 km north of the equator is shown
- **THEN** its vertices are drawn as their coordinates less a tile corner among its loaded
  tiles, not as coordinates of millions of metres

### Requirement: Scene origin

The scene origin SHALL be the corner (N·⌊(i₀ + i₁ + 1) / 2⌋, N·⌊(j₀ + j₁ + 1) / 2⌋) in
units, N the tile edge in units and i₀ to i₁, j₀ to j₁ the range of the loaded tiles; for
a joined file the same corner over the tiles of its `extent_m` and `tile_grid`; for a tile
file opened alone over its one tile; for any other file the system's origin. The page's
state SHALL give it.

#### Scenario: Set and joined file share it

- **WHEN** Tokyo's 1 000 m set (i and j from −5 to 4) and its joined file (`extent_m`
  [−5000, −5000, 5000, 5000]) are shown
- **THEN** both have the scene origin (0, 0), the anchor

#### Scenario: Terrain under a moved origin

- **WHEN** a joined file whose scene origin is not (0, 0) is shown with its terrain file
- **THEN** the ground mesh and every height taken from it are moved by the same
  translation, and the map lies on the ground as it would at the origin (0, 0)

### Requirement: Sets loaded whole

A set whose tiles span no more than `?window=` metres (10 000 by default) east to west and
south to north SHALL be loaded whole when it is opened, and every tile of it drawn. A
window that is not a number of metres above 0 SHALL give an error naming `window`.

#### Scenario: Test area loaded whole

- **WHEN** Tokyo's 1 000 m set is opened without `?window=`
- **THEN** all 100 tiles are loaded and drawn

#### Scenario: Smaller window

- **WHEN** Tokyo's set is opened with `?window=5000`
- **THEN** it is loaded around the camera's target as a larger set is

### Requirement: Larger sets around the camera

Any other set SHALL be loaded around the camera's target: the tiles whose centres lie
within half the window of the target east to west and south to north, and no others.
When the target moves more than a quarter of the window from the place the tiles were
chosen for, the viewer SHALL load the tiles around the new target, drop the others and
draw them anew, keeping the old picture until the new one is built.

#### Scenario: Bangkok 100 × 100 km

- **WHEN** the 100 × 100 km Bangkok set of 1 000 m tiles is opened with the default window
- **THEN** at most 121 tiles are held at once, the page is marked ready once they are
  drawn, and its state names the loaded tiles

#### Scenario: Moving east

- **WHEN** the camera's target of that set is moved 20 km east
- **THEN** the tiles around the new target are drawn and none of the tiles around the old
  one is held

### Requirement: Layers merged before drawing

The viewer SHALL merge each layer of the loaded tiles into one layer before it builds any
mesh, so that a set takes the meshes and the draw calls that one file holding the same
features takes.

#### Scenario: Draw calls of a set

- **WHEN** the overview of Tokyo is shown from its set and from its joined file
- **THEN** both show the same number of draw calls

### Requirement: Buildings by 2 km squares

The viewer SHALL group buildings by the square of 2 000 m counted from the system's origin that holds their bounding-box centre, half the sum of their extremes rounded down in units. It SHALL combine the squares in deterministic order into one indexed building draw per pass. A building SHALL appear once with no cuts at tile boundaries.

#### Scenario: Building past its tile

- **WHEN** a building reaches into an adjacent tile and both are loaded
- **THEN** the building is drawn once and its wall and roof remain intact

#### Scenario: Same building meshes

- **WHEN** the buildings of Tokyo's set and of its joined file are built
- **THEN** both have the same full geometry and vertex order

### Requirement: Pieces of a cut line joined

In each line layer the viewer SHALL join the loaded pieces of one `line_key`, in order of
`piece_start_dm`, where a piece ends on a cut (code 1 or 2) and the next starts on one at
the same point: a point the cut added (1) dropped, a vertex on the border (2) kept once,
spans of that vertex alone dropped, equal spans meeting there merged, heights kept. A
piece ending at its line's own end and the next starting at its own start SHALL become
two parts of one line.

#### Scenario: Road across three tiles

- **WHEN** a road with a bridge span, cut into three pieces in three loaded tiles, is drawn
- **THEN** it is drawn as one line with the vertices, spans and heights of the road before
  cutting

#### Scenario: Bridge starting on a border

- **WHEN** a bridge span begins at a vertex of a road lying on the border between two
  loaded tiles
- **THEN** the joined road holds that vertex once and the bridge span from it, and no span
  of one vertex

#### Scenario: Water line of two parts

- **WHEN** a water line of two parts, each crossing a tile border, is loaded from its tiles
- **THEN** it is drawn as one line of two parts equal to the line before cutting

#### Scenario: Same lines as the joined file

- **WHEN** a baked set loaded whole and its joined file are printed by
  `node viewer/tools/dump.mjs --merged`
- **THEN** their segment, water line and wall layers, their buildings, road points and
  trees are equal feature by feature, as the test suite checks for a baked case and for
  every set in `data/baked/`

### Requirement: Joined pieces drawn as one line

Each line the viewer joins from pieces SHALL be drawn as a line never cut: one ribbon,
deck, trench, wall or water line through every joint, with the miters, piers, portals and
stretches that line's vertices and spans give.

#### Scenario: Ribbon across a border

- **WHEN** a road crosses the border between two loaded tiles at a point inside one of its
  edges
- **THEN** its ribbon runs through the border with no gap, overlap, step or bend there

### Requirement: Cut ends are not ends

A cut end left after joining, code 1 or 2 at a part's first or last vertex whose
neighbouring piece is not loaded or lies outside a joined file, SHALL NOT be drawn as an
end: no portal, no wall end face and no cap; ribbons, decks, trenches and walls SHALL end
square across the line at the cut point. A portal SHALL stand there only where a span of
that vertex alone says a tunnel begins or ends exactly there.

#### Scenario: Trench at the edge of the loaded tiles

- **WHEN** a trench below the ground reaches a cut end of code 1 whose neighbouring piece is
  not loaded
- **THEN** no portal is drawn at the cut end, and the trench ends square there

#### Scenario: Tunnel beginning on the border

- **WHEN** a piece ends at a cut of code 2 below the ground, holds a tunnel span of its last
  vertex alone and no longer tunnel span reaching it, and its neighbour is not loaded
- **THEN** a portal closes the trench at that vertex

#### Scenario: Wall cut by a border

- **WHEN** a wall piece starts at a cut end and ends at its line's own end
- **THEN** an end face closes the wall at its own end and none stands at the cut end

### Requirement: Dashes along the whole line

Dashed markings SHALL be counted along the line's own vertices from its first vertex,
parts in order, and each dashed line beside it SHALL take its dashes at the same places,
so that dashes and gaps go on across cuts, changes of width and any other change of
stretch. A line that begins at a cut end SHALL start the count at its first piece's
`piece_start_dm`; any other line at 0.

#### Scenario: Dashes across a tile border

- **WHEN** a dashed centre line crosses the border between two loaded tiles
- **THEN** the dashes on both sides keep 5 m dashes and 5 m gaps through the border, as on
  the road before cutting

#### Scenario: Piece without its neighbour

- **WHEN** a dashed road piece whose `piece_start_dm` is 12345 is drawn without the piece
  before it
- **THEN** its line begins with a dash 0.5 m long, then a 5 m gap

#### Scenario: Width change along a road

- **WHEN** a dashed road changes its width at a vertex 27 m along its line from its first
  vertex
- **THEN** the stretch after that vertex begins with a gap 3 m long, not with a new dash

### Requirement: Polygons across tile borders

Water, green and land use SHALL be drawn piece by piece as the loaded tiles hold them,
meeting at the points they share on each border. An edge lying on a tile border, or on a
tile grid line of a joined file, SHALL NOT be drawn as an outline, a shore or a wall by any
layer, and no line, gap or overlap SHALL show along a border.

#### Scenario: Lake across four tiles

- **WHEN** a lake covers the corner shared by four loaded tiles
- **THEN** it is drawn as one surface with no line, gap or overlap along the borders, and
  with the pixels its joined polygon gives

### Requirement: Template trees across tiles

Template trees SHALL be placed over the merged layers: the candidates of the grid of
`?treestep=` counted from the system's origin whatever the scene origin, each tested once
against the forest pieces, a candidate on a border standing in the tile that owns it, and
kept clear of the ribbons, water, buildings and open land use of every loaded tile.

#### Scenario: Forest across a border

- **WHEN** a forest crosses the border between two loaded tiles
- **THEN** its trees stand where the joined file's trees stand, none twice and none missing
  along the border

#### Scenario: Road of the neighbouring tile

- **WHEN** a road of tile (1, 0) runs 3 m east of its border with tile (0, 0) and a tree
  candidate of tile (0, 0)'s forest lies on its ribbon
- **THEN** no tree stands there

#### Scenario: Building reaching into a forest

- **WHEN** a building of tile (0, 0) reaches into a forest of tile (1, 0)
- **THEN** no tree stands inside the building

### Requirement: One order of drawing

The viewer SHALL build every layer's meshes from its features in one order of their own
content (vertices, then parts, kind and columns), land use by kind first as before, and
place trees in the order of their grid cells, so that the meshes depend on the features
drawn, not on the files they come from or on their order there.

#### Scenario: Same features in another order

- **WHEN** the same features are given once in file order and once shuffled across two
  tiles
- **THEN** the buffers built from them are equal byte for byte

#### Scenario: Footway meeting steps

- **WHEN** a footway and steps, of one rank and two colours, overlap where they meet
- **THEN** the same one of the two is drawn on top whether they come from a set or from its
  joined file

### Requirement: Same picture as the joined file

A tile set loaded whole and its joined file SHALL give the same picture in every view: no
pixel SHALL differ outside the credit strip and the counters box, and the draw calls SHALL
be equal. The counts of triangles and of geometry bytes are recorded; they differ because
polygon pieces take more triangles than the polygons they are joined into.

#### Scenario: Every view of a test area

- **WHEN** every named view of Tokyo is shot on its set with `--set --compare` against the
  shots of its joined file
- **THEN** no view has a differing pixel outside the strip and the counters box, and every
  view shows the same draw calls in both

### Requirement: Ground under a tile set

For a set the ground plane SHALL cover the smallest rectangle of whole tiles holding the
loaded tiles, which for a set loaded whole is its joined file's `extent_m`.

#### Scenario: Ground of Tokyo's set

- **WHEN** Tokyo's 1 000 m set is shown without terrain
- **THEN** the ground plane reaches from −5 000 to 5 000 m east and north of the anchor

### Requirement: Camera over a tile set

For a set the viewer SHALL convert the target of `?cam=` and of a named view through the
set's system, then by the scene translation. A point set SHALL take the named views of the
area its folder is named after; `?view=` on a strip SHALL give an error naming `cam`.
Without `?cam=` and an overview, the camera SHALL aim at the centre of the loaded tiles,
from 1.4 times their diagonal.

#### Scenario: Named view on a set

- **WHEN** `?view=palace-moats` is given for Tokyo's set and for Tokyo's joined file
- **THEN** both cameras stand at the same scene position and look at the same target

#### Scenario: View on a strip

- **WHEN** `?view=overview` is given for a grid strip
- **THEN** the page shows an error naming `cam`, and is marked failed

### Requirement: Credit of a tile set

Wherever the viewer shows or records the credit of a set, it SHALL build it from the
attribution lines of the loaded tiles: their first credit (Overture with its release)
once, then every other credit once, in an order that keeps the order of every loaded
tile's line, credits that no line orders in the order of their tiles by j, then i. It
SHALL be built again when other tiles are loaded.

#### Scenario: Two datasets

- **WHEN** one loaded tile credits OpenStreetMap and Google Open Buildings, and another
  OpenStreetMap, Microsoft ML Buildings and Google Open Buildings
- **THEN** the credit names Overture with its release, then OpenStreetMap, Microsoft ML
  Buildings and Google Open Buildings, each once, in that order

#### Scenario: Credit after moving

- **WHEN** the camera of a larger set moves to tiles whose lines credit another dataset
- **THEN** the credit names that dataset, and no dataset of the dropped tiles that the new
  tiles do not credit

### Requirement: Identity of a tile set

For a set the page's state SHALL hold the link of `set.json` and its SHA-256 as the loaded
file's, and the i and j of every loaded tile; wherever the loaded file's SHA-256 is shown,
the SHA-256 of `set.json` and the number of loaded tiles SHALL be shown.

#### Scenario: State of Tokyo's set

- **WHEN** Tokyo's set has been loaded
- **THEN** the page's state holds the link `../data/baked/tokyo/set.json`, the SHA-256 of
  that file and 100 tiles from (−5, −5) to (4, 4)

### Requirement: Tile borders on request

With `?tiles=1` the viewer SHALL draw the borders of the loaded tiles, each shared border
once, as lines on the ground over the flat layers and under everything that stands, in one
draw call; for a joined file the lines of its `tile_grid` over its `extent_m`. Without it,
and for a file without a tile grid, no border SHALL be drawn.

#### Scenario: Borders of Tokyo's set

- **WHEN** Tokyo's set is shown with `?tiles=1`
- **THEN** lines lie on the ground at every multiple of 1 000 m from −5 000 to 5 000 m east
  and north of the anchor, and the counters show one draw call more than without it

#### Scenario: File without a tile grid

- **WHEN** a city file whose header has neither `tile` nor `tile_grid` is shown with
  `?tiles=1`
- **THEN** no border is drawn and the page is marked ready

### Requirement: Tile sets in the folder list

A subfolder holding a point set's `set.json` with a city part SHALL be listed as a map
named after it, marked as a tile set, linking to `?file=` with that link. In a folder
holding the grid's `set.json`, each strip folder SHALL be listed so, linking with
`&strip=`. A subfolder whose `set.json` cannot be read SHALL be listed as a folder.

#### Scenario: Tokyo's set listed

- **WHEN** `../data/baked/` is listed with Tokyo's set baked
- **THEN** the row of the tile set `tokyo` links to `?file=../data/baked/tokyo/set.json`

#### Scenario: Strips listed

- **WHEN** `../data/baked/grid/` is listed and holds `set.json` and the strip folders
  `139/` and `140/`
- **THEN** the list shows the tile sets `139` and `140`

### Requirement: Ground meshes of a tile set

The viewer SHALL build terrain only over loaded tiles as specified in "Ground from the terrain grid". It SHALL batch their ranges in one ground mesh with bit-identical coordinates and heights on shared borders. The terrain step SHALL divide the tile edge.

#### Scenario: No crack at a tile edge

- **WHEN** neighbouring terrain ranges are batched
- **THEN** the border vertices coincide and no gap is visible

#### Scenario: Sparse tile set

- **WHEN** the loaded tiles leave a hole
- **THEN** the batch contains no ground faces for the missing tile

#### Scenario: Step that does not divide the tile

- **WHEN** a set of 1 000 m tiles is opened with `?terrain=1&terrainstep=30`
- **THEN** the page shows an error naming the step and tile edge and marks itself failed

### Requirement: Terrain tile must belong to its city tile

With a tile set the viewer SHALL compare each terrain tile's `system` and `tile` fields
`mode`, `strip`, `size_m`, `i` and `j` with its city tile's and, when any differs, show an
error naming the tile and the field and mark itself failed without draping.

#### Scenario: Terrain tile of another set

- **WHEN** a set's terrain tile is replaced by the terrain tile of the same i and j from
  another area's set
- **THEN** the page shows an error naming that tile and `system`, and marks itself failed

### Requirement: Shared terrain borders checked on load

With a tile set the viewer SHALL compare the border points of every two loaded terrain
tiles that share a border and, on any difference in height or source key, show an error
naming both tiles and mark itself failed.

#### Scenario: Neighbours that disagree

- **WHEN** a loaded terrain tile holds another height than its east neighbour at one point
  of their shared border
- **THEN** the page shows an error naming both tiles and marks itself failed

### Requirement: Ground looked up across tiles

With a tile set the drawn ground's height, the terrain's surface height and the slope used
for shading SHALL be taken at any point from the terrain tile that holds it, and beyond the
loaded tiles from the nearest loaded tile, so that nothing near a tile edge depends on
which tile it belongs to.

#### Scenario: Shade across a tile edge

- **WHEN** the ground's shade is taken at a point of a shared border, for the mesh of each
  of the two tiles
- **THEN** both give the same shade, equal to the shade the set's joined terrain file gives
  there, and no line shows along the border in a picture

#### Scenario: Flat layer past its tile

- **WHEN** a triangle of a flat layer of one tile reaches 3 m into the neighbouring tile
- **THEN** its part in the neighbour lies on the neighbour's ground

### Requirement: Buildings past their tile on the neighbour's ground

With a tile set a building SHALL stand at the lowest ground height under all the vertices
of its outline, those in a neighbouring tile included.

#### Scenario: Building reaching downhill into the next tile

- **WHEN** a building of tile (0, 0) reaches 120 m into tile (1, 0), where the ground under
  it lies 3 m lower than anywhere under it in tile (0, 0)
- **THEN** its base lies at that lower height and no part of its base floats

### Requirement: Cut lines on terrain as one line

With terrain and a tile set, the loaded pieces of one cut line (one key in one layer,
ordered by their distance) SHALL be joined at their cut points into one line, which counts
as one part for the anchors and bases of decks and trenches and for the level roads' added
points, pulls and faces, so that a cut point between two loaded pieces is not an end. Each
piece SHALL draw its own stretch of that line.

#### Scenario: Deck across a tile edge

- **WHEN** a bridge deck crosses the border between two loaded tiles 20 m above a valley
  floor, its two ends on the ground in the two tiles
- **THEN** its base at the cut point lies on the line between the ground heights at its two
  ends, as for the uncut line, and the deck does not dip toward the valley at the border

#### Scenario: Road level across a tile edge

- **WHEN** a road on a hillside crosses the border between two loaded tiles
- **THEN** both pieces give the cut point the same height and pull at both edges of the
  ribbon, and the ribbon shows no step or gap at the border

#### Scenario: Piece without its neighbour

- **WHEN** a piece's cut end lies on the outer edge of the loaded tiles at height 0 and needs
  no anchor
- **THEN** that end is treated as a part's end, as at the edge of a single file

#### Scenario: Deck without its neighbour

- **WHEN** a piece's cut end lies on the outer edge of the loaded tiles off the ground
- **THEN** its base takes the anchor its tile holds beyond that end, and equals the base the
  piece has when its neighbour is loaded within 1 cm

### Requirement: Terrain credit of a tile set

With a tile set, wherever the viewer shows or records the terrain's credit, it SHALL be
built from the attributions of the loaded terrain tiles, each credit once, in the order of
the tiles by j, then i.

#### Scenario: Two levels over the loaded tiles

- **WHEN** the loaded terrain tiles credit DEM1A and, some of them, DEM5A
- **THEN** the terrain credit holds DEM1A's and DEM5A's credits, each once

### Requirement: Loaded terrain in the page's state

With terrain the page's state SHALL name what was loaded: for a single file its path, for
a tile set its `set.json`, the number of terrain tiles loaded and the source keys they
list.

#### Scenario: State of a set with terrain

- **WHEN** Kamikōchi's set is shown with terrain
- **THEN** the page's state names the set's `set.json`, 100 terrain tiles and the GSI
  source keys of those tiles

### Requirement: Tile borders on the ground

With terrain and `?tiles=1`, the tile borders SHALL be drawn on the ground.

#### Scenario: Border over a ridge

- **WHEN** a tile border crosses a ridge and the set is shown with `?terrain=1&tiles=1`
- **THEN** the border line follows the ground over the ridge and is not hidden under it

### Requirement: Terrain link of a tile set

In the folder list, a tile set whose `set.json` has a terrain part SHALL open with terrain; a set
without one SHALL open flat.

#### Scenario: Set with terrain listed

- **WHEN** the listed folder holds the set `kamikochi` with terrain tiles and the set
  `osaka` without
- **THEN** the link to the set `kamikochi` asks for terrain and that of `osaka` does not

### Requirement: Buttons that open the bake panel

Under `terrabake serve`, the folder list SHALL show a button that opens the bake panel, and a
shown map SHALL show a button "New area here" that opens it with the camera's target as the
point. Neither SHALL be drawn with `?still=1` or under another server, and neither SHALL
cover the back button, the counters or the switches.

#### Scenario: Map under the bake server

- **WHEN** Tokyo is shown under `terrabake serve` without `?still=1`
- **THEN** the back button, the counters, the switches and the "New area here" button are
  all fully visible, none covering another

#### Scenario: Map under the standard server

- **WHEN** Tokyo is shown under a static file server without `/api/`
- **THEN** no "New area here" button is drawn, and the page looks as before this change

### Requirement: Terrain file answers its city file's anchors

With terrain, the viewer SHALL compare the anchors of every loaded city file, its cut point
moved by the anchor's x and y, with the anchor cells its terrain file holds, and on a
different number or cell show an error naming the file and `terrabake bake-terrain` and mark
itself failed without draping.

#### Scenario: Terrain tile older than its city tile

- **WHEN** a city tile's seams were completed after its terrain was baked, and it now holds
  one anchor more than its terrain tile
- **THEN** the page shows an error naming that tile and `terrabake bake-terrain`, and marks
  itself failed

### Requirement: Anchor beyond a cut end

With terrain, the anchor a file holds beyond a cut end that needs an anchor SHALL count as
one of the part's anchors, at its distance in centimetres beyond the cut point; the mark of
no anchor beyond, and an anchor whose terrain is not baked (its four sources −1 in the
terrain file), SHALL leave the part to its own anchors; and the own ends of a row the file lists in
`anchorless_rows` SHALL be anchors.

#### Scenario: Tile opened alone

- **WHEN** a single tile file is opened with its terrain tile, and a deck in it crosses the
  tile's east border 20 m above a valley floor and lands 600 m beyond it in a baked tile
- **THEN** every vertex of the deck has the base it has in the set's joined file, within
  1 cm, and the deck does not dip toward the valley at the border

#### Scenario: Viaduct at the edge of an area

- **WHEN** a viaduct leaves an area's joined file at its border off the ground, its cut end
  holding −1, 0, 0
- **THEN** its base holds the height of its last anchor inside the area, and does not come
  down to the ground at the area's border

#### Scenario: Anchor where no terrain is baked

- **WHEN** a tile is opened with its terrain tile, and a deck in it leaves the tile off the
  ground toward an anchor whose four points the terrain tile holds with the source −1
- **THEN** the deck's base is the one it has with the mark of no anchor beyond, holding the
  height of its last anchor inside the tile, and does not come down toward height 0

#### Scenario: Anchor over the sea

- **WHEN** a deck's anchor beyond a cut lies where the provider has no data, its four points
  of source 0 at height 0, as at Kobe's port
- **THEN** the anchor counts at the ground height 0 m, as the joined file's ground gives it

#### Scenario: Tunnel piece opened alone

- **WHEN** a tile holding the first piece of a line in a tunnel all the way, listed in
  `anchorless_rows`, is opened with its terrain tile
- **THEN** its base runs between the ground heights at the line's first vertex and at the
  anchor beyond its cut, as in the joined file

### Requirement: Cliffs drawn on the ground

The viewer SHALL draw each wall of kind cliff not as a body but as a dark rock-coloured
band 2 m wide lying on the ground along its line, on the terrain when it is drawn, without
writing depth, after the land use surfaces and before water.

#### Scenario: Cliff in a mountain area

- **WHEN** Kamikōchi is drawn with terrain
- **THEN** each cliff shows as a dark band on the slope along its line, and no wall body
  stands there

### Requirement: Terrain points read, not drawn

The viewer SHALL read the `terrain_points` layer and draw nothing from it.

#### Scenario: File with terrain points

- **WHEN** a file with terrain points is loaded
- **THEN** the page loads without error and draws no mark for them

### Requirement: Infrastructure read

The viewer SHALL read the `infrastructure` layer, with the readers' checks of its roles, and
a file without the layer SHALL draw the same picture as before the layer existed.

#### Scenario: File without infrastructure

- **WHEN** a file baked without infrastructure is loaded
- **THEN** the picture equals the one drawn before this requirement, and the page loads
  without error

### Requirement: Large infrastructure drawn

The viewer SHALL draw from the infrastructure layer areas of the types bridge, pier and quay
and of the class platform as flat polygons, and lines of the types power and aerialway as
thin ribbons raised above the ground.

#### Scenario: Bridge outline and power line

- **WHEN** a file with the types bridge and power is loaded
- **THEN** its bridge outlines are drawn as flat polygons and its power lines as raised
  ribbons

### Requirement: Towers drawn as columns

The viewer SHALL draw points of the classes power_tower and pylon and of the type tower as
thin columns, of the stated height or, where none is stated, a starting height.

#### Scenario: Power tower with a height

- **WHEN** a power tower states a height of 42 m
- **THEN** its column is 42 m high

### Requirement: Small infrastructure not drawn

The viewer SHALL read and count every infrastructure feature outside the two requirements
above and SHALL draw nothing for it. `?layers=` SHALL name the layer `infrastructure` to
draw it, as for any layer.

#### Scenario: Street furniture not drawn

- **WHEN** a file with the types pedestrian and transportation is loaded
- **THEN** the page loads, the counters show the infrastructure features read, and no mesh is
  added for them

#### Scenario: Layer left out of `?layers=`

- **WHEN** a file with infrastructure is loaded with `?layers=buildings`
- **THEN** no infrastructure is drawn

### Requirement: Tiles checked by their headers

Each tile the viewer loads SHALL have a `tile` object whose mode, edge, i and j (and
strip) are those of its file name and folder, the set's `unit_m`, and one `system` with
every other loaded tile, that of `set.json` for a point set. On any difference the page
SHALL show an error naming the tile and the field, draw nothing, and mark itself failed.

#### Scenario: Tile of another set
- **WHEN** a tile of Tokyo's set is replaced by Osaka's tile of the same i and j
- **THEN** the page shows an error naming that tile and `system`, and is marked failed

#### Scenario: Damaged tile
- **WHEN** one byte of a tile's data is changed after the bake
- **THEN** the page shows an error naming that tile, and is marked failed

### Requirement: Rendering a stationary map
The Three.js viewer SHALL avoid submitting repeated unchanged frames while idle and SHALL redraw after camera movement, changes of visible layers, tile replacement, and resize.

#### Scenario: Resume after idle
- **WHEN** the camera remains still and then the user moves it
- **THEN** the completed scene stays visible without repeated draws and the next view is rendered with updated counters

### Requirement: City lighting and optional shadows
The viewer SHALL use a warm sun, cool sky, more distinct water and vegetation, and fog. The viewer SHALL keep shadows disabled by default and allow a URL and an interactive switch to enable shadows without altering the dataset. The shadow map SHALL be reused between camera frames within its coverage, updated on scene changes and released on disabling.

#### Scenario: Default render
- **WHEN** a map is opened without shadow options
- **THEN** the new palette, lighting and fog are visible and no shadow texture is allocated

#### Scenario: Shadows over a moving window
- **WHEN** a user enables shadows and moves onto a new group of tiles
- **THEN** the current solids cast shadows on the visible ground and the new meshes retain the palette

#### Scenario: Disable shadows
- **WHEN** a user disables shadows
- **THEN** the same camera and map remain visible in every look, the houses with their walls, the shadow pass stops and the shadow target is released

### Requirement: Optional viewer movement
The viewer SHALL provide an explicit smooth flyover and an assembly animation for loaded flat tile sets. Each action SHALL stop on completion, a stop request or navigation input. The viewer SHALL preserve the initial camera and stationary rendering until the user requests motion. Still captures SHALL omit the new controls.

#### Scenario: Assembly
- **WHEN** assembly is requested on a flat tile set
- **THEN** the loaded tile meshes move together before normal merged rendering resumes

#### Scenario: Interrupt flight
- **WHEN** the user takes control during a flight
- **THEN** camera navigation resumes from the current pose and automatic motion stops

### Requirement: Optional landscape styling
The viewer SHALL allow independent control of terrain shading, water detail, and tree instances through the interactive view and its URL. In the plain look the additional terrain and water shading SHALL default to off. The viewer SHALL preserve the geometry, layers, camera and on-demand rendering when styles change.

#### Scenario: Mountain relief
- **WHEN** relief detail is selected on terrain with green polygons
- **THEN** rock, vegetation and high-altitude colours follow the surface consistently across ground and vegetation meshes

#### Scenario: River shading
- **WHEN** water detail is enabled without shadows
- **THEN** visible water areas and lines have view-dependent highlights with no continuous drawing at rest

#### Scenario: Reduced rendering cost
- **WHEN** tree instances and new shading are disabled
- **THEN** the map uses the ordinary flat materials and draws no tree instances

#### Scenario: Replacing a window
- **WHEN** navigation loads new map tiles
- **THEN** the chosen styles and tree visibility apply to the replacement meshes

### Requirement: Conservative visibility within draws

The viewer SHALL exclude out-of-view groups of trees, piers and large indexed layers from ordinary camera submissions without changing tree placement or removing visible geometry. The retained primitives SHALL preserve the drawing order of overlapping flat layers. Shadow updates SHALL include casters outside the visible camera that can affect the shadow projection.

#### Scenario: Forest close-up

- **WHEN** the camera frames a small part of a large forest
- **THEN** fewer instances than the loaded tree count are submitted in a single instanced tree draw and the visible trees keep their original shapes and positions

#### Scenario: Camera and class changes

- **WHEN** a user moves, hides a road class and then restores it
- **THEN** the camera sees the currently enabled ribbons and piers, including previously culled groups

#### Scenario: Shadows from the edge

- **WHEN** shadows are updated with an off-screen caster in the shadow volume
- **THEN** its shadow is retained on the visible map

### Requirement: Batched tile assembly

The viewer SHALL retain independent motion for loaded tiles and use grouped submissions for compatible moving surfaces on browsers with WEBGL_multi_draw. It SHALL release temporary buffers at completion or cancellation and retain individual tile rendering on browsers without the extension.

#### Scenario: Finishing assembly

- **WHEN** an assembly finishes or is interrupted
- **THEN** the temporary batches are released and the ordinary merged map returns

### Requirement: Ordered road and terrain submissions

The viewer SHALL limit index updates and overdraw in large road and draped surface layers while preserving the order of visible triangles, their coordinates, class filters and stencil coverage. Unchanged selections SHALL reuse the active index buffer. Changes in camera or light visibility SHALL restore needed ranges.

#### Scenario: Overlapping classes

- **WHEN** a user hides and restores a road class while moving over terrain
- **THEN** the enabled ribbons, faces and bridge geometry return in the same order as in the source mesh

#### Scenario: Moving across a terrain edge

- **WHEN** a triangle crosses the edge of a visible region
- **THEN** the viewer retains it if its bounds intersect the camera or a relevant shadow refresh volume

### Requirement: Terrain shading with bounded height

The viewer SHALL avoid redundant work for low terrain where height-dependent shader contributions are known to vanish. It SHALL preserve slope shading, hill colours, the general mountain path and independent relief and shadow switches.

#### Scenario: Changing terrain

- **WHEN** moving from low terrain to a window that can include high mountains
- **THEN** the current surface selects the appropriate shading with no stale lowland program or pattern shift

#### Scenario: Lowland shadows

- **WHEN** relief is enabled with shadows on or off
- **THEN** the lowland path keeps its surface appearance and only the requested shadow state is used

#### Scenario: Returning to a cached program

- **WHEN** a user switches relief off and back on at the same pose
- **THEN** the viewer releases the disabled texture and restores the same shading as on initial display

### Requirement: Ordered and checked startup

The viewer SHALL read the required columns of a city row group together and retain metadata, checksum, type and geometry checks. The merged layers SHALL retain coordinates, ordering, attributes and seams when translating during the first copy and comparing leading coordinates first.

#### Scenario: Partial or damaged group

- **WHEN** a city group fails its column or integrity checks
- **THEN** the read rejects without returning a partial city or leaving an unhandled sibling rejection

#### Scenario: Equal first vertex

- **WHEN** two translated features start at the same point
- **THEN** the remaining coordinates, parts, kinds and columns still determine their order

### Requirement: On-demand tunnel overlay

The viewer SHALL put hidden tunnel ribbons on the graphics card only when the overlay is first enabled on a map. It SHALL use the current road and rail filters, reuse the geometry for later toggles and honour the URL on initial and replacement maps.

#### Scenario: First reveal

- **WHEN** a user hides a road class and then enables tunnels
- **THEN** only enabled classes are visible and restoring the class restores its tunnel ribbons

#### Scenario: Requested at load

- **WHEN** tunnels are enabled by the link or the loaded tile window changes with tunnels enabled
- **THEN** the first displayed frame of the new map includes the enabled tunnels

### Requirement: Looks of a map

The viewer SHALL draw a map in the plain look, or with `?style=natural` or `?style=model` in one of
two others, from the same file and with no geometry or height of its own invention but the forest's
trees. In these looks terrain shading, water detail and shadows SHALL be on unless the address
switches them off.

#### Scenario: Look by the address

- **WHEN** Tokyo is opened with `?style=model`
- **THEN** it is drawn in the model look, with shadows

### Requirement: Look changed in place

A change of the look, the moving water, the terrain, the markings or any other switch SHALL keep
the page, the camera and the picture until the new one is ready, and SHALL be told in the address.

#### Scenario: Another look

- **WHEN** another look of a shown map is chosen
- **THEN** it is drawn with the same camera without loading the page or the file again

#### Scenario: Changes in quick succession

- **WHEN** the terrain is switched off and two looks are chosen before the first change is drawn
- **THEN** the map ends as the address says, and what only the earlier choices needed is given up

### Requirement: Moving water

In the natural and the model look `?flow=1` and `?flow=2` SHALL let the water of rivers move
downstream, as a current or as streaks. It SHALL stand still by default, with `?still=1`, on a hidden
page and where the system asks for reduced motion.

#### Scenario: Still by default

- **WHEN** a map is opened without `flow`
- **THEN** no frame is drawn while the camera rests

### Requirement: Height of the snow line

In the natural and the model look snow SHALL lie above a line that follows the terrain, or above
`?snow=<metres>`. The slider SHALL stand at the line that is drawn, also when that is the terrain's
own, and SHALL follow the hand.

#### Scenario: From the terrain's own line

- **WHEN** the slider is moved a little from the terrain's own line of 2580 m
- **THEN** the line moves a little from 2580 m, and the slider stays under the pointer

### Requirement: Controls for what the map has

The bar over a map SHALL offer only what the map and the look have: the snow line where the ground
reaches 500 m, trees where there are some, moving water where a river, a stream or a canal runs,
rail, tunnels and markings where the map has them, and the terrain where a terrain file lies beside.
Actions (the flight, the assembly) SHALL be buttons apart from the switches. The bar SHALL fit a
screen 360 units wide.

#### Scenario: Map without rail

- **WHEN** Kamikochi is shown
- **THEN** the settings of the roads hold no rail

#### Scenario: Low ground

- **WHEN** Tokyo is shown with terrain
- **THEN** no snow line is offered

### Requirement: Map drawn light

On a device used by touch alone, or with `?light=1`, the viewer SHALL draw a map with less memory and
fewer triangles: fewer pixels and samples of the canvas, a coarser ground, coarser shadow maps and pictures from
above, lighter roads, small houses left out where they would be hardly a pixel, and one look held at a time.
`?light=0` SHALL switch this off, and what is left out or made coarser for a map drawn light SHALL change no
picture of a map drawn in full.

#### Scenario: Telephone

- **WHEN** a map is opened on a telephone
- **THEN** it is drawn light, and a change of the look frees the look before

#### Scenario: Drawn in full

- **WHEN** the same view is drawn with `?light=0` before and after a change to what is drawn light
- **THEN** the two pictures are the same

### Requirement: Memory let go

The page SHALL keep no copy of buffers and textures that are on the graphics card. The threads SHALL end with
their memory when nothing is left to work out, and the bytes of the map's files SHALL go then; a switch that
needs them SHALL read them again, and a map baked anew meanwhile SHALL be opened anew. A lost graphics context
SHALL load the map again at the same camera, and a page that is left SHALL free its memory.

#### Scenario: Graphics context lost

- **WHEN** the browser takes the graphics context away and gives it back
- **THEN** the map is loaded again and seen from the same place

#### Scenario: Files asked for again

- **WHEN** the terrain is switched off and on again after the map has come to rest
- **THEN** the map is drawn as before

### Requirement: Map begun from its card

A map pressed in the list SHALL open without loading the page again. When the pointer rests on its
card the viewer SHALL begin to read and work out the map, and SHALL give it up when another card is
rested on or nobody opens it.

#### Scenario: Pointer rests on a card

- **WHEN** the pointer rests on Tokyo's card for two seconds and the card is pressed
- **THEN** the map is shown sooner than when it is pressed at once

#### Scenario: Back to the list

- **WHEN** the browser's back button is pressed on a map opened from the list
- **THEN** the list is shown

### Requirement: One city for all looks

What the looks draw alike, the ground, water, green, land use, walls, roads and the shapes of the
buildings, SHALL lie on the graphics card once for as long as the map is open, and so SHALL the shadow maps, the
tables of the houses' colours and the pictures of the map from above that a look reads. A look SHALL differ from
another by its shaders, its table of colours and what is written over when it is chosen.

#### Scenario: Looks changed many times

- **WHEN** the look of Tokyo is changed twelve times
- **THEN** the page and its graphics process hold no more memory than after the first change, measured as
  their private memory

#### Scenario: Look opened at once and look changed to

- **WHEN** a view is opened in the model look, and opened in the natural look and changed to the model
  look
- **THEN** no pixel of the two pictures differs by more than 8 of 255

### Requirement: Map out of focus while a look is made

From the choice of another look until it is drawn, the viewer SHALL show the map before out of focus
under the name of the look and a line that fills with the work done. The bar SHALL stay in use.

#### Scenario: Slow change

- **WHEN** another look is chosen on a telephone
- **THEN** the map goes out of focus at once, the line fills, and the new look comes into focus

#### Scenario: Another choice before the end

- **WHEN** a second look is chosen while the first is being made
- **THEN** the name changes, the line begins again and only the second look is drawn

### Requirement: Simpler ground from afar

On terrain the ground and what lies flat on it SHALL be drawn simpler where the difference would not be
seen, block by block, without a gap between blocks of different detail; houses that would be smaller
than a pixel and a half SHALL be left out.

#### Scenario: Camera moves away

- **WHEN** the camera moves away from a city on terrain
- **THEN** fewer triangles are drawn and no sky shows between two blocks

### Requirement: Wheel as one motion

The steps of the wheel SHALL move the camera in one smooth motion, whatever their number and size, that
ends by itself; the counters SHALL show the frames a second of the last motion.

#### Scenario: Three notches in quick succession

- **WHEN** the wheel is turned by three notches
- **THEN** the camera glides through frames at the display's rate and stops

### Requirement: Surfaces in one plane keep their order

Where two surfaces of standing things lie in the same plane, such as the shared wall or the equal
roofs of two buildings, the viewer SHALL show the same one of them at every place they share and
from every camera, in every look.

#### Scenario: Two buildings with one wall

- **WHEN** two buildings of different colours share a wall and the camera flies past them
- **THEN** the wall has one colour in every frame, without stripes or patches of the other

#### Scenario: Parts of a building with one roof

- **WHEN** two parts of a building have roofs at the same height that overlap
- **THEN** the overlap shows one roof in every frame

### Requirement: Trees keep their order

Trees whose crowns grow into one another SHALL keep which of them is in front as long as the camera
does not pass between them, and a tree SHALL NOT appear, vanish or change its shape in one frame.

#### Scenario: Flight over a forest

- **WHEN** the camera flies over a forest of Kamikochi in the natural look
- **THEN** no crown shows through another in one frame and hides behind it in the next

#### Scenario: Trees at the edge of their reach

- **WHEN** the camera comes nearer to trees that were too far to be drawn
- **THEN** they fade or grow in over several frames

### Requirement: Things narrower than a pixel fade

Roads, walks, decks, rails, walls and streams that are narrower than a pixel in the picture SHALL
fade toward what lies under them instead of breaking into dots that come and go.

#### Scenario: Whole city from afar

- **WHEN** Bangkok is seen whole and the camera zooms in slowly
- **THEN** its walks and small bridges grow out of the ground without sparkling

### Requirement: Far surfaces do not fight

Flat layers and standing things SHALL keep their order at every distance the camera can see, also
when the camera is close to the ground and looks at the horizon.

#### Scenario: Low over the city

- **WHEN** the camera flies 50 m over Bangkok and looks toward the horizon
- **THEN** roads, water and green behind it all stay on the ground without flicker

### Requirement: No holes in the ground

Inside the map's extent the viewer SHALL draw a closed ground: no place, at any level of detail and
in any look, shows the sky or the page behind the map, but for a trench or a portal the data has.

#### Scenario: Sweep over an area

- **WHEN** the flight recorder sweeps a test area with the sky in a colour the map has not
- **THEN** no pixel of that colour lies under the horizon inside the map

### Requirement: Same keyboard speed on every map

The speed of the keyboard flight SHALL follow the distance between the camera and the ground it looks
at, and SHALL NOT depend on how high the ground lies over the sea. A key held for a second SHALL move
the camera by 0.6 to 1.2 of that distance, but never by less than 80 m. Where the distance leaps, as
behind a ridge, the speed MAY take up to a second to follow it.

#### Scenario: City by the sea and mountain lake

- **WHEN** the forward key is held for 3 s from the same height over the ground, with the same tilt,
  over Bangkok and over an area whose ground lies above 2 500 m
- **THEN** the two ways differ by less than 10 %

#### Scenario: Over the streets

- **WHEN** the camera stands 40 m over a street and the forward key is held for a second
- **THEN** it moves at least 80 m

### Requirement: Keyboard flight without jerks

The keyboard flight SHALL gather speed when a key goes down and run out when it goes up, each within
0.4 s, and its speed SHALL NOT jump where the ground or a building under the view rises or falls.

#### Scenario: Key let go

- **WHEN** the forward key is let go in full flight
- **THEN** the camera slows down over several frames and stands still after 0.4 s at the latest

#### Scenario: Over a ridge

- **WHEN** the camera flies over a ridge with the forward key held
- **THEN** the way from one frame to the next changes by less than 10 %

#### Scenario: Window loses the keyboard

- **WHEN** the window loses the focus while a key is held
- **THEN** the camera runs out as if the key had been let go

### Requirement: Keyboard flight at any frame rate

The way the keyboard flight goes in a given time SHALL be the same at 30, 60 and 120 frames a second,
within 5 %.

#### Scenario: Slow and fast display

- **WHEN** the same key is held for 2 s at 30 and at 120 frames a second from the same place
- **THEN** the camera ends within 5 % of the same way

### Requirement: Nothing made at a change of the look

Once a map has come to rest after its opening, a change of the look SHALL make no picture and no geometry of the
map on the graphics card and SHALL start no thread: what the looks need lies there already, or is worked out,
once for a map.

#### Scenario: All six changes

- **WHEN** the six changes between the three looks of a city are made one after another, full and drawn light
- **THEN** none makes more on the graphics card than what the test names as left

#### Scenario: Look chosen before that

- **WHEN** another look is chosen as soon as the map stands, before the work ahead is done
- **THEN** it is worked out then, and drawn as it is at rest

### Requirement: Memory measured

`viewer/tools/memory.mjs` SHALL open an area in a browser of its own, fly over it, choose its three looks and
fly in each, and SHALL give the greatest memory of the map first: the page's process, the graphics process and
what the browser's other processes have grown by since the tab was empty, at one moment.

#### Scenario: One area

- **WHEN** `node viewer/tools/memory.mjs --area tokyo` is run under a server of the repository
- **THEN** its line begins with the peak in MB, followed by the peak while opening, in the flight and over the
  looks and what is held at rest, each with its parts

#### Scenario: Limit

- **WHEN** a limit is given and the peak is over it
- **THEN** the tool ends with an error

### Requirement: Strips on the ground meet

Where roads or walks on the ground share a point of the data, their strips SHALL close there: no ground
shows in the angle between them on the outer side, in every look and at every width the look draws them.
An end that lies closed under what it meets already SHALL stay as it is.

#### Scenario: Bend between two segments

- **WHEN** two segments of a street meet end to end at an angle
- **THEN** the outer edge runs on around the bend without a notch

#### Scenario: Street into a wider one

- **WHEN** a side street ends on the line of a wider street
- **THEN** it reaches under that street's edge, without a gap and without showing on its far side

### Requirement: Decks meet

Where raised roads or walks share a point of the data at the same height and, drawn line by line, would have
a fault there, their decks SHALL be one surface there, with one outline: no gap, no overlap that blinks, no
parapet, side or end face across the way from one to the other.

#### Scenario: Walks over a lake

- **WHEN** the walks over the lake in Bangkok's `expressway` view are seen near by
- **THEN** each runs on through its bends and forks, with parapets along the outside alone

#### Scenario: Deck and ramp

- **WHEN** a bridge goes on as a ramp or as a road on the ground
- **THEN** the two surfaces meet at one height without a step, and the end of the parapet stands beside
  the way

### Requirement: Joined only where it is better

A point SHALL be joined in every look or in none. One whose lines have no fault when they are drawn by
themselves SHALL be drawn line by line, and so SHALL railways, whatever they meet. A joint off the ground SHALL be
compared, as it is seen, with its lines drawn by themselves, and SHALL be given up where it uncovers ground that was
covered, leaves the edge of a deck without its parapet, adds steps or lays a line over itself.

#### Scenario: Rail into its bridge

- **WHEN** a railway goes on from the ground onto its bridge
- **THEN** it is drawn as each of its lines is by itself

#### Scenario: Outer edge that runs on

- **WHEN** joining a fork of decks would break an outer edge that runs on straight
- **THEN** the fork is drawn line by line, with the parapets of each line

#### Scenario: Ramp that begins under the ground

- **WHEN** the first metres of a ramp lie under a bulge of the drawn ground, and the road it leaves would be cut
  there by the joint
- **THEN** the road is drawn over the place as far as without the joint, and no ground shows in it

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

### Requirement: Joints across tiles and levels

A joint SHALL look the same in a joined file and in its tile set, at the full and at the simpler level
of detail, with terrain and without.

#### Scenario: Joint on a tile border

- **WHEN** two streets meet at a point near a border between two loaded tiles
- **THEN** the joint is drawn as in the joined file

### Requirement: GLB opened

The viewer SHALL open a GLB made by the project's export, by `?file=`, from the folder list, chosen or dropped onto
the page. It SHALL draw the map from the files the GLB holds, as it draws a city file with its terrain: in every look,
on the terrain, which can be switched off, and with all that is switched or chosen on a map. Of the file it SHALL
read no more than that takes, where the server or the browser gives it in parts.

#### Scenario: Three looks

- **WHEN** Tokyo's GLB is opened from the list and the model, the plain and the natural look are chosen in turn
- **THEN** each is drawn on Tokyo's terrain as it is of Tokyo's city file

#### Scenario: Broken file

- **WHEN** a GLB cut off in the middle is opened
- **THEN** the page says that the file cannot be read and draws nothing

### Requirement: Shapes of a GLB

With `&shapes=1`, and for a GLB without the files it was made from, the viewer SHALL draw the shapes in it as other
programs see them, with the camera, the named views of its area and the switches of its layers. A layer of the ground
that is switched off SHALL be painted as bare ground, since nothing lies under it. A GLB of another origin SHALL be
drawn as it is, without the views and switches it cannot give.

#### Scenario: Exported map

- **WHEN** the GLB of a test area is opened with `&shapes=1` and `&view=` naming one of the area's views
- **THEN** the page reaches the ready mark, shows that view, and its layer switches hide and show the
  layers

### Requirement: From the shapes to the map

From the shapes of a GLB the page SHALL offer to open the map itself, from the files in the GLB or else from those
beside it, with the camera where it stands.

#### Scenario: All looks

- **WHEN** Tokyo's GLB is opened with `&shapes=1` and `All looks` is pressed
- **THEN** the map is shown from the same place, with its three looks

### Requirement: GLB in the folder list

The folder list SHALL name the files that end in `.glb`: as a link on the card of the city file of the same
name, or with a card of its own where there is none.

#### Scenario: GLB beside its map

- **WHEN** the listed folder holds `tokyo.city.parquet` and `tokyo.glb`
- **THEN** the list shows one card, `tokyo`, that opens the city file and has a link to the GLB

### Requirement: Files of this computer opened

The viewer SHALL open files of the visitor's computer that are chosen on the list or dropped onto the page,
on the list as well as on an open map: a city file, on its terrain where the terrain file comes with it, or a
GLB. What cannot be opened SHALL be told, and a map that is open SHALL stay then.

#### Scenario: City file with its terrain

- **WHEN** `kamikochi.city.parquet` and `kamikochi.terrain.parquet` are dropped together onto the list
- **THEN** the map is drawn on its terrain, which can be switched off and on

#### Scenario: Dropped onto an open map

- **WHEN** a city file is dropped onto the page that shows a GLB, or a GLB onto a city's map
- **THEN** the page shows the dropped map

#### Scenario: Terrain alone

- **WHEN** a terrain file is dropped by itself onto an open map
- **THEN** the page names the city file it needs, and the map stays

### Requirement: Map drawn as it is

With `?asis=1` the viewer SHALL draw everything in its own size and colour, however small it is in the
picture: no road widened or paled, no small house left out. Without it nothing SHALL change.

#### Scenario: City from afar

- **WHEN** a city file is opened in its overview with `&asis=1`
- **THEN** its smallest houses are drawn, and its footpaths are as wide as the map has them

### Requirement: Same picture from both files

The picture of the shapes in an area's GLB SHALL be compared with that of its city file in the plain look, both with
`&asis=1`, at the screenshot tool's fixed size and both with or both without template trees, in every named
view of the five test areas. Where more than 0.5 % of the pixels differ by more than 16 of 255 in a colour
channel, the change's record SHALL name the view and the cause.

#### Scenario: All views

- **WHEN** the screenshot tool takes every named view from both files and compares them
- **THEN** each view's share is written into the change's record, and every view over the limit with its cause

### Requirement: Fog at a distance from the camera
In every look the fog SHALL at the nearest be whole 1 500 m from the camera, or at four times the distance between
the camera and its target or five times the height of the camera over the ground, where one of these is more, so
that it begins well behind what is looked at. It SHALL set in at half of that distance. It SHALL NOT come
nearer by any setting.

#### Scenario: Zooming in
- **WHEN** the camera goes from 370 m to 50 m from its target, 100 m over the ground
- **THEN** the fog is whole at 1 500 m all the way

#### Scenario: A city from above
- **WHEN** the camera looks at a city from 1 250 m, 57° from straight down
- **THEN** the fog sets in no nearer than 2 500 m

#### Scenario: A whole map
- **WHEN** the camera looks at a map of 10 km from 17 km
- **THEN** the whole map is seen

### Requirement: Nothing drawn behind the fog
The viewer SHALL NOT draw what lies where the fog is whole, and the fog SHALL end there in the colour of
the sky or the backdrop behind it, so that no edge of what is left out shows.

#### Scenario: Mountains behind a city
- **WHEN** a city is looked at from 500 m with mountains 3 km behind it
- **THEN** the mountains are neither drawn nor seen as a shape before the sky

#### Scenario: Turning and flying
- **WHEN** the camera moves, turns or zooms
- **THEN** each frame shows what a selection made for that frame alone would show

### Requirement: Setting the fog
`?fog=<percent>` SHALL set how much fog a map has: 100, the default, is the fog at the nearest, less divides 100 by
the percent and puts it so many times farther off, and 0 is no fog, with the whole map drawn. A map opened with
`?asis=1` SHALL have no fog unless `?fog=` gives some.

#### Scenario: Opened with half the fog
- **WHEN** a map is opened with `?fog=50`, the camera 300 m from its target and 100 m over the ground
- **THEN** the fog is whole at 3 000 m and the slider stands in its middle

#### Scenario: Not a percent
- **WHEN** a map is opened with `?fog=150`
- **THEN** the page says that fog goes from 0 to 100

#### Scenario: Turned off
- **WHEN** the slider is drawn to its right end
- **THEN** it reads "No fog", the whole map is drawn without fog, and the address holds `fog=0`

#### Scenario: Another look
- **WHEN** the fog is set and another look is chosen
- **THEN** the fog stays as it was set

### Requirement: Slider of the fog
The bar over a map SHALL have a slider from 100 % of the fog at its left end to none at its right. It SHALL tell how
far from the camera the fog is whole in the picture that is drawn. The picture SHALL follow the hand, and the address
SHALL keep what is set.

#### Scenario: From every height
- **WHEN** the slider is moved to the right with the camera 300 m, 1 250 m or 5 000 m from its target
- **THEN** the fog goes farther off with every step, and the number told grows with it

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

### Requirement: Continuous pavement edges

At bends, forks and changes of width the drawn edges SHALL follow the connected route without spikes, folded corners or exposed wedges of ground. A correction SHALL preserve the mapped connections, islands and separate paths.

#### Scenario: Narrow branch on a bend

- **WHEN** a narrow street leaves the outside of a bend
- **THEN** the street opens into the bend and the walk follows the corner without a tip projecting into the street

#### Scenario: Tight return

- **WHEN** two arms of a hairpin run close together
- **THEN** their ends stay connected around the turn and the space between the arms stays open

### Requirement: Paint follows the visible roadway

Every source of drawn road paint SHALL respect the same paved edges and openings at its own level. A line interrupted by a crossing SHALL leave no detached stub in the opening. Valid through lines at shallow forks SHALL continue.

#### Scenario: Road over a crossing

- **WHEN** a bridge passes over a street junction
- **THEN** paint stops at the street openings below and the through lines on the bridge remain intact

### Requirement: Clearance at the edges of structures

Where routes are separated in height, the visible space for the lower route SHALL extend to its outer edges, including its walks. Added supports and side faces SHALL keep that space clear. At connected branches the exposed edges SHALL remain continuous. Independent spans SHALL keep their real gaps.

#### Scenario: Crossing at an angle

- **WHEN** the centre of a lower road clears a support but its pavement edge would run through it
- **THEN** the support leaves the full passage open

#### Scenario: Branch on the same deck

- **WHEN** a connected ramp leaves a deck at the same height
- **THEN** the deck edges meet without an internal wall or blinking overlap and the outer barrier continues along the exposed edge

### Requirement: Supports above a ramp or an underpass

Above a ramp or an underpass that runs along beneath a deck, supports SHALL stand beside it or a little farther along, and under a railway above the underpass in the very middle of its street as frames over the whole of that. Where these find no room and a road or a railway would hang long between two supports, the stated width of the lower route SHALL give way: a support stands clear of the lanes its class has, or else where it would stand without the lower route.

#### Scenario: Underpass along beneath a railway

- **WHEN** an elevated railway runs along above the lanes of an underpass in the middle of a street, with a carriageway on either side
- **THEN** no column stands in the lanes, and frames with their columns behind both kerbs carry the railway

#### Scenario: Ramp as wide as the whole street beneath an overpass

- **WHEN** the file gives a ramp the width of the whole street, so that no support finds room beneath an overpass beside it for more than 60 m
- **THEN** supports stand beside the lanes of the ramp, no more than it takes to carry the overpass

### Requirement: Ambiguous overlaps retain mapped features

A drawing correction SHALL distinguish an inferred extent from a mapped boundary and a shared level from a crossing at different heights. A plan overlap alone SHALL NOT remove a feature, invent a structure or close a passage.

#### Scenario: Road through a building

- **WHEN** the data describes a covered passage or a tunnel and the way goes through the wall of a building at its own height
- **THEN** the building remains and a dark mouth as wide as the way shows in the wall where it goes in and where it comes out

#### Scenario: Unmarked way through a building

- **WHEN** a way runs through the outline of a building and nothing says that it is covered
- **THEN** the building remains, the way runs up to its wall and no opening is made up

#### Scenario: Bridge beside a building

- **WHEN** an inferred pier would intersect a mapped building
- **THEN** the building retains its outline and the pier does not extend through its roof, nor touch its wall with a corner

#### Scenario: Apparent height outlier

- **WHEN** the drawn height differs from its neighbours but the building has a recorded height
- **THEN** the recorded height remains in use and the comparison alone does not change its source

### Requirement: Roofs and stations above a street leave it open

A mapped roof, shelter or carport over a street or a walk SHALL stand above it, so that the way beneath is open. A station of assumed
height on a viaduct that lies along a street SHALL stand above the street and reach up to its tracks. A building with a recorded height or
known floors SHALL keep the height of its roof.

#### Scenario: Arcade

- **WHEN** the outline of a roof covers a shopping street
- **THEN** the street is open beneath it from one end to the other, also where it climbs

#### Scenario: Station over an avenue

- **WHEN** a station of assumed height lies on a viaduct above an avenue
- **THEN** the lanes run on beneath it, and columns may stand between them

#### Scenario: Street across a viaduct

- **WHEN** a street only crosses beneath a viaduct with a building in it
- **THEN** the building stands on the ground as before

### Requirement: Buildings of assumed height end under the deck above them

A building whose height is only assumed and most of which lies beneath a deck SHALL end below the deck. The hall of a terminus, in which tracks end, SHALL stay over them, and a recorded height or known floors SHALL NOT change.

#### Scenario: Shops under a railway

- **WHEN** shops of assumed height lie in the arches of a viaduct
- **THEN** the tracks run unbroken above their roofs

#### Scenario: Terminus

- **WHEN** two railways end inside a building of assumed height
- **THEN** the building keeps its height

### Requirement: Vegetation respects visible boundaries

The position of each drawn trunk, mapped or generated, SHALL respect the full paved area at its level, including the space between the arms of a junction. A planted island SHALL remain eligible for trees.

#### Scenario: Planted island beside a turn

- **WHEN** trees stand inside a planted island and a candidate trunk falls on the turning lane beside it
- **THEN** the island keeps its trees and the lane has no trunk even where a crown overhangs it

### Requirement: Mapped trees beside the paved ground

A mapped tree whose trunk would stand on a way at its level, on the surface of a junction, in a house or in water SHALL be drawn at the
nearest place that is free of all of them, at most 6 m away, and SHALL be left out when there is none. The place SHALL be the same in every
look, in a joined file and in its tile set.

#### Scenario: Row of street trees under a wide roadway

- **WHEN** the trees of a street are mapped where the drawn roadway covers them
- **THEN** they stand beside it in their row, and none stands in a lane

#### Scenario: Tree beside a tunnel or under a high deck

- **WHEN** a tree is mapped over a tunnel, or under a deck 8 m up
- **THEN** it stands where it is mapped

#### Scenario: Narrow gap between a kerb and a walk

- **WHEN** the gap beside a kerb is too narrow for a trunk with room on both sides
- **THEN** the trunk stands at the very edge of the walk, and never at that of the roadway

#### Scenario: Tree on a plaza

- **WHEN** a tree is mapped on a plaza, a pitch or a parking lot, away from every way
- **THEN** it stays where it is mapped

### Requirement: Stated widths end at rows of trees

On the ground a road that is wider than its class, and a walk whose stated width is wider than that of the class, SHALL end beside a row of mapped trees
that runs along the way, and SHALL NOT become narrower than 0.8 of the width of the class. The side without trees SHALL stay as it is.

#### Scenario: Planted median between two carriageways

- **WHEN** both carriageways of a street state a width that reaches over the trees of the median between them
- **THEN** both end before the trees, and the median lies between them

#### Scenario: Carriageway with trees on one side

- **WHEN** a carriageway has a row of trees at its median and a walk along its other side
- **THEN** it ends before the trees, and on the side of the walk at the kerb before it

#### Scenario: Trees that are no row

- **WHEN** one tree alone, or two at the end of a stretch, stand within a stated width
- **THEN** the road is drawn as wide as it was

### Requirement: Stable boundaries between visible surfaces

Where land, vegetation, paving and water meet, their visible boundaries SHALL remain stable during a pan or zoom. Removing an overlap SHALL preserve genuine narrow features and openings.

#### Scenario: River beside a wooded bank

- **WHEN** the camera moves along a narrow bank between woods and water
- **THEN** the bank remains visible while it can be resolved and no competing surface flashes across the water

#### Scenario: Edge across a tile boundary

- **WHEN** the same shore crosses two loaded tiles
- **THEN** the shore continues without a bright slit or duplicate strip and matches the joined view

### Requirement: Columns carry a head

An inferred column under a road or railway deck wider than itself SHALL carry a head that reaches to the edges of the deck, its top at the underside of the deck. Over a roadway the head SHALL leave the room traffic needs.

#### Scenario: Railway above a strip

- **WHEN** an elevated railway runs above the strip between two carriageways
- **THEN** single columns stand on the strip, each with a head beneath the deck, and none on the walks

#### Scenario: Deck too low for a head

- **WHEN** the head would leave a lane beneath less room than traffic needs
- **THEN** the head is lower, ends before the lane or is missing, and the column stands

### Requirement: Columns between carriageways without a strip

Where two carriageways run along beneath a deck and their drawn edges leave no strip or overlap a little, inferred columns SHALL stand on the line between them.

#### Scenario: Two carriageways edge to edge

- **WHEN** an elevated railway runs above two carriageways whose drawn edges touch
- **THEN** its columns stand on the line between them and none stands farther in a lane

### Requirement: Step of the columns under a railway above a street

Under a railway that runs along above a street, with a carriageway of that street reaching beneath the deck, inferred columns on land SHALL stand 30 m apart, and those of tracks side by side at the same places. Under a railway on its own ground they SHALL stand 12 m apart.

#### Scenario: Railway above the strip of a street

- **WHEN** an elevated railway runs above the strip of a street and a carriageway reaches beneath its deck
- **THEN** its columns stand 30 m apart, and one that finds no room stands a little farther along

#### Scenario: Viaduct on its own ground

- **WHEN** an elevated railway runs beside a street that does not reach beneath its deck, or across one
- **THEN** its columns stand 12 m apart

### Requirement: Supports of a deck that would hang long

Where a road or a railway would hang over 60 m between two supports, or a railway above a street over 50 m, a support SHALL be looked for a little farther along and then off the middle of the deck. An island in the middle of a crossing SHALL be taken only after the places before and behind the crossing. Beneath a deck above a ramp a column SHALL stand beside the lanes of the ramp or at their edge before it stands in them.

#### Scenario: Crossing beneath a long span

- **WHEN** a deck would hang long over a crossing with an island in its middle and there is room right behind the crossing
- **THEN** the column stands behind the crossing and the island stays free

### Requirement: Frames only over a street whose middle is a trench

A frame SHALL stand only under a railway that follows a street whose very middle is a trench or an underpass with lanes over a long way, with a carriageway on either side of it and room for a column right behind both kerbs. Such frames SHALL stand in a row at even steps. Under road decks, at ramps beside a deck and at single crossings there SHALL be none.

#### Scenario: Railway above an underpass

- **WHEN** an elevated railway runs along above an underpass with a carriageway on either side
- **THEN** a row of frames stands over the whole street, its columns behind the kerbs and none in a lane or in the underpass, and a higher track stands on blocks upon the beams

#### Scenario: Ramp beside a deck

- **WHEN** a ramp runs beneath a road deck or along one side of a railway
- **THEN** no frame stands there, and the deck is no longer without a support than it was

### Requirement: A frame carries its deck

A frame SHALL have a column on either side and one unbroken beam over both, whose top is the underside of the deck.

#### Scenario: No room on one side

- **WHEN** a house reaches to the kerb on one side of such a street
- **THEN** no frame stands there and none with a column on the other side alone

### Requirement: Junctions on a deck drawn as one surface

Where roads meet on a deck, all pieces of the roads that join near one another at one level SHALL be drawn as one paved surface with rounded corners in place of the pieces: at one even height, without slits, steps or lines within it, its lines beginning on the arms outside it. Ways that part at a narrow angle SHALL lie over one another without one. A railing SHALL stand along the outer edge of the whole alone. What the decks around such a junction enclose SHALL be floor unless it is large. A walk beside the lanes SHALL lie on the surface, one that crosses lanes or tracks SHALL not be drawn over them, and tracks SHALL run over the paving. The GLB export SHALL draw the same.

#### Scenario: Four arms on a bridge

- **WHEN** four roads and their walks meet on a deck
- **THEN** no edge, wall or railing of one lies across another

#### Scenario: Short pieces at every angle

- **WHEN** a dozen pieces of road of a few metres join on a deck at heights that differ by decimetres
- **THEN** every place between them is covered by one surface once, and no railing stands within it

#### Scenario: Corner between a walk and two roads

- **WHEN** a walk on a deck leads around the corner of such a junction and leaves a hole of some metres between itself and the roads
- **THEN** the hole is floor, without a railing round it

### Requirement: Bridges over a cut stand on the ground of their streets

On terrain, decks that hang together and lie for the greater part over land lower than the streets they come down to SHALL have one ground, that of these streets. They SHALL be only as much higher as what they cross needs room beneath and the cut does not give.

#### Scenario: Crossing above a motorway in a cut

- **WHEN** the pieces of a crossing begin partly on the street and partly above a motorway that lies 7 m lower
- **THEN** all of them lie at the height of the street

### Requirement: Feet of ramps lie on the ground

Beside the foot of a ramp the ground SHALL be no higher on either side than in its middle, and a deck that leaves a street SHALL not lie in the ground before that falls away. A ramp SHALL not lie beneath the land it runs through. The GLB export SHALL draw the same.

#### Scenario: Ramp on a slope

- **WHEN** a ramp comes down to a junction and the land rises by half a metre across it
- **THEN** the ramp is seen over its whole width down to the junction

#### Scenario: Embankment under a ramp

- **WHEN** the elevation data have an embankment that lies a metre over the straight way from the foot of a ramp to its deck
- **THEN** the ramp goes over the embankment and is seen all the way

### Requirement: Banks reach the deck

Where a street, a railway or a walk falls steeply within its last metres before a deck, the ground beneath it SHALL go on at the height at which the fall begins, unless another street lies lower beside it there.

#### Scenario: Bridge mapped to begin within the cut

- **WHEN** the elevation data have a slope of 8 m at the edge of a cut and a bridge begins 10 m within it
- **THEN** the street stays level up to the bridge and the deck does not hang down at that end

### Requirement: Nothing stands over a low bridge

Where a bridge lies as low as its road, the water it crosses SHALL be drawn beneath its deck, and so SHALL the ground, whatever the elevation data have there. Other water SHALL keep its level. The GLB export SHALL draw the same.

#### Scenario: Garden pond with trees on its islands

- **WHEN** the elevation data have a pond 4 m higher than its banks and a footbridge crosses it from bank to bank
- **THEN** the pond lies beneath the bridge

### Requirement: A carriageway no wider than its street

The viewer SHALL doubt a stated width on the ground, too large or too small, that the mapped walks beside the road, its twin carriageway or its class contradict. It SHALL draw such a road up to the kerb that these show, shared with a twin carriageway where there is one, and SHALL show what is mapped between them. Pavement that a motorway shares with its ramps SHALL stay unbroken.

#### Scenario: Width of a whole square on one line

- **WHEN** a one-way carriageway states 47 m and the pieces before and after it 7 to 10 m
- **THEN** it is drawn about as wide as they are, with a taper, and the island beside it shows

#### Scenario: Stated width far too small

- **WHEN** a carriageway states 4.5 m and the mapped walks beside it lie 14 m apart
- **THEN** it is drawn about as wide as the room between the kerbs

#### Scenario: Broad motorway

- **WHEN** a motorway and a ramp beside it lie on one pavement
- **THEN** no gap opens between them, also where the stated width is doubted

### Requirement: No house on an assumed roadway

Where the width of a road is only assumed, the road SHALL give way to the houses beside it evenly from junction to junction, down to a least width of its class. The outline of a house SHALL NOT change.

#### Scenario: House in a fork

- **WHEN** a house stands between two streets shortly before they meet
- **THEN** both streets pass beside it and the paved wedge begins behind it

#### Scenario: House over the middle of a road

- **WHEN** the outline of a house reaches over the middle line of a road by more than a metre on both sides
- **THEN** neither the house nor the road is changed

#### Scenario: Stairs of an underpass beside a street

- **WHEN** a mapped walk goes below the ground 6 m from the middle line of a street that could be 8 m wide on that side
- **THEN** the street ends before the stairs, as before a house

### Requirement: Kerbs told by what lies beside a street

Where a road on the ground states no width, each of its sides SHALL reach up to the kerb that a mapped walk beside it, or beside the same street
before or behind it, shows; else as far as its class. Its line SHALL lie in the middle of the two. A street SHALL end before rails beside it and
before the columns of a viaduct along it, unless they stand in its lanes.

#### Scenario: Walks at unlike distances

- **WHEN** a street has a walk 8 m to its left and one 4 m to its right
- **THEN** its roadway reaches about 6.4 m to the left and 3 m to the right of its line

#### Scenario: Street beneath a viaduct

- **WHEN** a railway on a viaduct runs along a street, 6 m to its side
- **THEN** the street ends before the columns that stand beneath the middle of the viaduct

### Requirement: One width between two junctions

Between two junctions a street SHALL have one width, and a short stretch at a crossing SHALL have that of the street it goes on in.

#### Scenario: Between the carriageways of a cross street

- **WHEN** a street 6 m wide crosses a divided road and the 25 m between its two carriageways have the walks of the crossing 13 m to either side
- **THEN** the street is no wider there than before and behind

### Requirement: Widths led evenly over a junction

Every street SHALL come to a junction along its own line. Where a street goes straight on with another width or a little aside, the edge of the paved
surface SHALL lead from one to the other without a step or a notch. The middle that the four carriageways of two divided roads enclose where they cross
SHALL be paved; the island of a roundabout SHALL stay.

#### Scenario: Street that gets narrower at a fork

- **WHEN** a street forks into one as wide as before and one whose edge lies 3 m farther in
- **THEN** the edge comes over to it within some metres

#### Scenario: Two broad divided roads

- **WHEN** two divided roads cross, with 20 m between their carriageways
- **THEN** no piece of ground is left in the middle of the crossing

### Requirement: Carriageways part at their own halves

Where a deck of both directions goes on in carriageways of one direction that part at a narrow angle, each SHALL begin at the half of the deck it belongs
to and come back to its own line within some tens of metres. The GLB export SHALL draw the same.

#### Scenario: Divided bridge

- **WHEN** a bridge 14 m wide goes on in two carriageways of 7 m whose lines begin at one point in its middle
- **THEN** their outer edges go on from those of the bridge, without a neck or a step

### Requirement: Lanes of a one-way road

In the natural look a road of one direction SHALL have dashes between its lanes and no line along its middle, with as many lanes of 3.25 m as its drawn width holds between two edges of half a metre.

#### Scenario: Three lanes in one direction

- **WHEN** a one-way carriageway is drawn 11 m wide
- **THEN** it has two rows of dashes and no whole line

### Requirement: Memory of a tile set let go

Once nothing is left to work out for a set of tiles, the page SHALL let go of the bytes of its tiles, as it does for a joined map. A switch that needs them
SHALL read them again. Where a tile has been baked anew meanwhile, the set SHALL be opened anew and SHALL NOT be drawn from old and new tiles together.

#### Scenario: Set at rest

- **WHEN** the set of an area has come to rest and all its looks are worked out
- **THEN** the page holds the bytes of none of its tiles

#### Scenario: Terrain switched after that

- **WHEN** the terrain of that set is switched off and on again
- **THEN** the set is drawn as before

#### Scenario: Tile baked anew

- **WHEN** a tile of that set is baked anew and the terrain is switched
- **THEN** the set is opened anew

### Requirement: Moving on over a large set

When the tiles are chosen anew, the viewer SHALL NOT read a tile again whose rows it still holds, SHALL show the old picture until the new one is there, and
SHALL hold nothing of the tiles outside the new window once it rests.

#### Scenario: Half a window farther

- **WHEN** the target moves so that half of the tiles are in both windows
- **THEN** only the other half is read, and at no moment is the picture empty

### Requirement: Memory of a set measured

`viewer/tools/memory.mjs` SHALL take a set of tiles in place of a joined map, with terrain or without, and SHALL give for a set larger than its window the
peak of a move to another window beside those of the opening, the flight and the looks.

#### Scenario: Set without terrain

- **WHEN** the tool is run for the Bangkok set of 100 km, which has no terrain tiles
- **THEN** it gives its line, with the peak of the move

### Requirement: Window of a set drawn light

Drawn light, the viewer SHALL load the tiles of a set within a window of 6 000 m around the camera's target, unless the address gives another (`?window=`); drawn in full
the window SHALL stay 10 000 m. A set that is wider than its window SHALL open over the middle of what is loaded. Where the camera has gone beyond the last tiles of
the set, the picture SHALL stay as it is and nothing SHALL be worked out until it has moved on.

#### Scenario: Set of an area on a telephone

- **WHEN** the set of an area of 10 km is opened drawn light
- **THEN** 36 of its 100 tiles are loaded, and the next ones as the camera moves on

#### Scenario: Window asked for

- **WHEN** the same set is opened drawn light with `&window=10000`
- **THEN** all its tiles are loaded

#### Scenario: Beyond the last tiles

- **WHEN** the camera is moved 30 km away from the set
- **THEN** no thread works, and the map is there again when the camera comes back

### Requirement: Mountains in the natural look

In the natural look the ground of steep faces SHALL read as broken rock, loose rock SHALL lie below such faces on ground that is less steep, and rock SHALL go
over into what grows without a line along the triangles of the terrain. Ridges behind one another SHALL be told apart by light and haze, while the floor of a
valley and its water stay as clear from above as they are without them. The fog SHALL keep its distances.

#### Scenario: Foot of a steep face

- **WHEN** a steep face of the Hotaka range is seen from the side
- **THEN** rock covers the face, scree lies at its foot, and grass begins gradually farther down

#### Scenario: Valley from above

- **WHEN** the valley of Kamikochi is seen from above
- **THEN** its river and its paths can be followed as before

### Requirement: Forests in the natural look

In the natural look a forest SHALL be drawn as groups of trees with clearings and an uneven edge within its outline. Its mix of trees, their heights and their
tones SHALL change with the height and the slope of the ground. The trees SHALL be the same on every opening, from a joined file and from its set of tiles, and
SHALL NOT change with the camera but for how finely they are drawn. No tree SHALL be added outside a forest, and mapped trees SHALL stand where the file has them.

#### Scenario: Slope above a valley

- **WHEN** a forest climbs a slope of some hundred metres
- **THEN** the share of conifers grows gradually with the height

#### Scenario: Forest across a tile border

- **WHEN** a forest is drawn from a joined file and from its tiles
- **THEN** the same trees and the same clearings are in both

### Requirement: Water and banks in the natural look

In the natural look water SHALL be lighter along its shore than in the middle, on a narrow stream as far as its width allows, and a bridge SHALL lay a shadow on
the water beneath it. The shoreline SHALL stay clear, and at rest no frame SHALL be drawn for the water.

#### Scenario: Bridge over a river

- **WHEN** a low bridge over a wide river is seen from above
- **THEN** the water under its edge is darker, and the shore on both sides is a clear line

### Requirement: Landscape drawn light

Drawn light, the natural look SHALL leave out what of its landscape costs memory or frame time beyond what it cost before, and SHALL keep the colours of ground, forest
and water so that the same place is recognised.

#### Scenario: Mountains on a telephone

- **WHEN** Kamikochi is opened drawn light
- **THEN** it takes no more memory than before these rules beyond the spread of the measurement

### Requirement: Look of the shapes of a GLB

The shapes of a GLB that was exported in a look SHALL be drawn with the materials and textures of the file, those of a GLB that names no look in the plain look.

#### Scenario: Exported map with a look

- **WHEN** the GLB of a test area in the natural look is opened with `&shapes=1`
- **THEN** its houses show the windows and its roads the lane lines that the file holds
