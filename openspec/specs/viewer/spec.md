# viewer Specification

## Purpose

A minimal browser page that reads a city file by itself and draws it, so that the format
and the bake can be checked by eye and by screenshots. It loads, shows, and lets the user
move around; nothing more.

## Requirements

### Requirement: Separate and without a build step

The viewer SHALL live in `viewer/`, SHALL import nothing from the Python packages, and
SHALL run as static files served by any static web server, with no build step and no
package installation.

#### Scenario: Served by the standard library

- **WHEN** `python -m http.server` runs at the repository root and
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

### Requirement: Buildings drawn

The viewer SHALL draw each building as its outline extruded from its lower height to its
height, with holes open and every outer ring drawn, on a flat ground plane covering the
area's extent (`extent_m`).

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
- **THEN** the camera moves forward over the map at a speed that grows with its height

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

The viewer SHALL leave out a tree whose position lies on the drawn ribbon of a road,
rail or trail.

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

### Requirement: Walls drawn

The viewer SHALL draw each wall as a thin body standing on the ground along its line, as
tall as its height, as wide as its kind's width in the viewer's table (wall 0.4 m,
retaining wall 0.8 m, city wall 2.5 m), in a stone colour for city walls and a concrete
colour otherwise, shaded like the buildings, using the depth buffer, in one draw call.

#### Scenario: City wall

- **WHEN** a city wall of height 6.0 m runs along a line
- **THEN** a stone wall 6 m tall and 2.5 m wide stands along it

#### Scenario: Walls switched off

- **WHEN** `?layers=` does not name `walls`
- **THEN** no wall is drawn

### Requirement: Land use drawn

The viewer SHALL draw land use as flat surfaces with holes open, one colour per kind from
its table, with residential, commercial and industrial in one shared colour. Base kinds
(all but sport, playground, plaza and parking) SHALL be drawn after the ground and before
the green layer; the surface kinds after the forest and before water; all without writing
depth, in two draw calls.

#### Scenario: Pitch in a park

- **WHEN** a sports pitch lies inside a park with forest over it
- **THEN** the pitch's colour shows over the park's and the forest's

#### Scenario: School under a park

- **WHEN** a park lies inside school grounds
- **THEN** the park's colour shows over the school's

### Requirement: No trees on open surfaces

The viewer SHALL leave out a template tree whose position lies inside a land use feature
of kind sport, playground, plaza or parking.

#### Scenario: Playground in forest

- **WHEN** a playground lies inside a forest polygon
- **THEN** no tree stands on the playground, and trees stand in the forest around it

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, which loads the terrain file next
to the city file (`<area>.terrain.parquet` for `<area>.city.parquet`), with
`?terrain=<path>`, or after the terrain switch is turned on. Without any of these it
SHALL draw exactly as before.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel over the
  whole picture

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

### Requirement: Terrain file must belong to the city file

The viewer SHALL compare the terrain file's `system` and `extent_m` with the city file's
and, when either differs, show an error naming the field and mark itself failed without
draping.

#### Scenario: Terrain of another area

- **WHEN** Tokyo's city file is loaded with Osaka's terrain file
- **THEN** the page shows an error naming `system` and marks itself failed

### Requirement: Ground from the terrain grid

With terrain, the ground SHALL be a mesh of points every `?terrainstep=` metres (20 m by
default, a whole multiple of the file's spacing), at the file's heights, in place of the
flat ground plane, keeping the ground's role in the drawing order and the stencil.

#### Scenario: Mountain drawn

- **WHEN** the Kamikōchi overview is shown with terrain
- **THEN** the valley and the mountains around it are drawn as one ground surface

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

With terrain, each building SHALL stand at the lowest ground height under the vertices of
its outline; walls and template trees SHALL stand on the ground at each vertex and
position; piers SHALL reach from a deck's underside down to the ground below them.

#### Scenario: Building on a slope

- **WHEN** a building stands on ground that rises across its outline
- **THEN** its base is at the lowest of those heights and no part of its base floats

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

#### Scenario: Line cut at the map's edge inside a tunnel

- **WHEN** a rail line enters the map in a tunnel under a hill 160 m high, comes out onto a
  viaduct over a valley whose floor is at 40 m, and leaves the map in another tunnel under
  a hill 290 m high
- **THEN** the viaduct stands on a base between the ground heights at the two tunnel
  mouths, not on the line between the hills at the map's edges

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
tunnel) SHALL be drawn level across its width, at the height of the terrain file's
surface under its centre line, interpolated bilinearly in the file's grid.

#### Scenario: Road along a slope

- **WHEN** a road drawn 10 m wide runs along a hillside that rises 50 % across it, with
  terrain
- **THEN** both edges of its ribbon lie at the height of the surface under its centre
  line, not 5 m apart

### Requirement: Points where the ground bends

With terrain, a level ribbon's line SHALL get points every 5 m at most along each edge of
the line where the terrain file's surface or the drawn ground along the edge departs by
more than 0.1 m from the straight line between the edge's two ends, and no points where
neither does.

#### Scenario: Road over a hump

- **WHEN** a road crosses a hump 3 m high and 40 m long between two vertices 100 m apart
- **THEN** its centre line has points at most 5 m apart over the hump and stays within
  0.1 m of the surface between them

#### Scenario: Road on level ground

- **WHEN** a straight road crosses level ground
- **THEN** its ribbon has no points but its own vertices

### Requirement: Level roads not hidden by their own slope

Level ribbons SHALL be drawn after the ground without writing depth, in the ribbons'
drawing order, with every vertex moved toward the camera along its line of sight by its
pull: the most the drawn ground rises above the ribbon at the vertex's cross section and
at the neighbouring ones, plus 0.3 m, divided by the sine of the line of sight's angle
above the horizon, taken as at least 0.25. A vertex moved along its line of sight stays
on the same pixel.

#### Scenario: Road cut into a slope

- **WHEN** the drawn ground lies up to 3 m above a level road at its uphill edge and the
  road is seen from above
- **THEN** the road's whole width is drawn

#### Scenario: Road behind a ridge

- **WHEN** a ridge stands between the camera and a road, farther in front of the road
  along the line of sight than the road's pull
- **THEN** the ridge hides the road

### Requirement: Cut and fill faces

Along each edge of a level ribbon, wherever the edge lies more than 0.2 m above or below
the drawn ground, the viewer SHALL draw a face from the edge to the drawn ground, in the
ground's colour darkened by the factor 0.8, pulled as the ribbon.

#### Scenario: Road on an embankment

- **WHEN** the drawn ground lies 2 m below a level road's downhill edge
- **THEN** a face reaches from that edge down to the ground

### Requirement: Anchors at the surface height

With terrain, the ground height at an anchor of a road or rail line, from which decks and
trenches take their base, SHALL be the terrain file's surface height that the level
ribbons take. Piers, buildings, walls, trees and the area layers stay on the drawn
ground.

#### Scenario: Bridge end on a level road

- **WHEN** a bridge's deck starts where a level road ends
- **THEN** the deck's base at that vertex equals the road's height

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

- **WHEN** `python -m http.server` serves the repository root, `data/baked/` holds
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

The list SHALL hold a link up to the parent folder (none at the server's root), then
each subfolder, then each city file (a name ending in `.city.parquet`), folders and files
each sorted by name. A city file SHALL show its name without `.city.parquet` and its size
in MiB with one decimal, when the server gives the size. Names starting with a dot and
every other file SHALL be left out.

#### Scenario: Other files left out

- **WHEN** the listed folder holds `tokyo.city.parquet`, `tokyo.report.json`,
  `tokyo.NOTICE.txt`, `tokyo.terrain.parquet` and a folder `.cache`
- **THEN** the list shows one map, `tokyo`, and no folder

#### Scenario: Size of a map

- **WHEN** the server gives the size of `tokyo.city.parquet` as 5 651 036 bytes
- **THEN** its row shows 5.4 MiB

#### Scenario: Up from a folder

- **WHEN** `../data/baked/` is listed
- **THEN** the up link leads to the list of `../data/`; when the listed folder is the
  server's root, there is no up link

### Requirement: Terrain beside a map

When `<name>.terrain.parquet` lies in the same folder as `<name>.city.parquet`, the map's
row SHALL carry a second link that opens the map with terrain. A map without a terrain
file beside it SHALL have no such link.

#### Scenario: One map with terrain

- **WHEN** the listed folder holds `boston.city.parquet`, `boston.terrain.parquet` and
  `london.city.parquet`
- **THEN** the row of `boston` has a terrain link and the row of `london` has none

### Requirement: Every choice is an address

Each entry SHALL be a link to the viewer page's address for it: `?dir=` with the
subfolder's link or the parent's, `?file=` with the city file's link, and `&terrain=1`
added for a terrain link. Each link SHALL be the folder link with the name appended, in
the folder link's form: relative stays relative, full stays full. The viewer SHALL add no
host, port or path of its own.

#### Scenario: Choosing a map

- **WHEN** `tokyo` is clicked in the list of `../data/baked/`
- **THEN** the address names `?file=` with `../data/baked/tokyo.city.parquet` and no host,
  Tokyo is drawn as with that address opened directly, and the browser's back button
  returns to the list

#### Scenario: Choosing a map with terrain

- **WHEN** the terrain link of `boston` is clicked in the list of `../data/baked/`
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
subfolder and no city file, the viewer SHALL say so, name the command `citybake bake`,
and mark itself `list`.

#### Scenario: Missing folder

- **WHEN** `viewer/index.html?dir=../no-such-folder/` is opened
- **THEN** the page shows an error naming `../no-such-folder/` and the status 404, and is
  marked failed

#### Scenario: Folder without maps

- **WHEN** the listed folder holds no subfolder and no city file
- **THEN** the page says that the folder holds no city files, names `citybake bake`, and
  is marked `list`

### Requirement: Back from a map to the list

While a map is shown, a button in the top-left corner and the Escape key SHALL open the
list of the folder the map's link points into: the `?file=` link cut after its last `/`,
in the form it was given, or `./` when it has no `/`. For a dropped file it SHALL be the
default folder. The list SHALL be opened without any of the map's view options.

#### Scenario: Back by the button

- **WHEN** Tokyo is shown from `?file=../data/baked/tokyo.city.parquet&terrain=1&markings=1`
  and the button is pressed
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
