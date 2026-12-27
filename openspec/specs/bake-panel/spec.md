# bake-panel Specification

## Purpose

The viewer's panel through which an area is chosen or made, every setting set, a run
checked, started, followed, stopped and its outputs opened, using the API of
`terrabake serve`.

## Requirements

### Requirement: Panel only with the bake server

The viewer SHALL offer the panel only when `GET /api/info` of its own server answers as
`terrabake serve` does. Under any other server the page SHALL work as before and offer no
panel, and `?bake=1` SHALL show a message that baking needs `terrabake serve`.

#### Scenario: Served by the standard server

- **WHEN** the repository is served by a static file server without `/api/` and the viewer
  is opened
- **THEN** the folder list shows no bake button, and `?bake=1` shows the message naming
  `terrabake serve`

#### Scenario: Served by the bake server

- **WHEN** the repository is served by `terrabake serve` and the viewer is opened
- **THEN** the folder list shows the bake button

### Requirement: Nothing of the panel in screenshots

With `?still=1` the page SHALL draw no element of the panel and no button that opens it,
and every other element SHALL keep its place.

#### Scenario: Views shot under the bake server

- **WHEN** every named view is shot with the page served by `terrabake serve`
- **THEN** each image equals the newest accepted image of the same view as `--compare`
  counts it

### Requirement: Addresses of the panel

The panel SHALL be the page's address `?bake=1`; an area chosen SHALL add
`&area=<folder>/<key>`, a point not yet saved `&anchor=<longitude>,<latitude>`, and a run
shown `&run=<run>`. Opening such an address SHALL show the same panel, and the browser's
back button SHALL return to the address before.

#### Scenario: Run reopened

- **WHEN** `?bake=1&run=20261127-153012-1` is opened in a new tab
- **THEN** the panel shows that run with its steps and log

### Requirement: Point by latitude and longitude

The panel SHALL take a point in two fields labelled latitude and longitude, in decimal
degrees, latitude from −90 to 90 and longitude from −180 to 180, refusing any other value
in the field it was typed into. The area file SHALL receive it as `anchor = [longitude,
latitude]`.

#### Scenario: Boston typed

- **WHEN** 42.36 is typed as latitude and −71.06 as longitude, and the area is saved
- **THEN** the area file holds `anchor = [-71.06, 42.36]`

### Requirement: Point pasted

A paste field SHALL read a point from: two decimal numbers in the order map sites copy them,
latitude first, separated by a comma or a space, with or without `°` and N, S, E or W;
degrees, minutes and seconds; an openstreetmap.org link with `#map=<zoom>/<lat>/<lon>` or
`mlat` and `mlon`; a Google Maps link with `@<lat>,<lon>`, `q=<lat>,<lon>` or
`ll=<lat>,<lon>`; a `geo:<lat>,<lon>` link.

#### Scenario: Pair copied from a map site

- **WHEN** `35.685, 139.753` is pasted
- **THEN** latitude is 35.685 and longitude 139.753

#### Scenario: Degrees, minutes and seconds

- **WHEN** `35°41′06″N 139°45′11″E` is pasted
- **THEN** latitude is 35.685 and longitude about 139.75306

#### Scenario: Link of openstreetmap.org

- **WHEN** `https://www.openstreetmap.org/#map=16/35.68500/139.75300` is pasted
- **THEN** latitude is 35.685 and longitude 139.753

### Requirement: Pasted text that is not a point

A pasted text from which no point can be read SHALL be refused with a message that says
which forms are read; a bare pair whose first number cannot be a latitude SHALL be refused
with a message that the first number is read as the latitude, and SHALL never be swapped.

#### Scenario: Longitude first

- **WHEN** `139.753, 35.685` is pasted
- **THEN** the point is refused with a message that 139.753 is not a latitude and that the
  latitude comes first, and the fields keep their values

### Requirement: Point shown back

A point SHALL be shown back as degrees with hemisphere letters (`35.68500° N,
139.75300° E`), with a link that opens it on openstreetmap.org in a new tab. The page itself
SHALL send no request to any other site.

#### Scenario: Link to check

- **WHEN** the point 35.685, 139.753 is set
- **THEN** the panel shows `35.68500° N, 139.75300° E` and a link to
  `https://www.openstreetmap.org/?mlat=35.685&mlon=139.753#map=16/35.685/139.753`, opened in
  a new tab

### Requirement: Point on the base map

When the base map exists, the panel SHALL draw it in Web Mercator, let it be panned and
zoomed, take the coarse scale when zoomed out, the fine one when zoomed in and detailed tiles over
it when zoomed in further, and set the point where it is clicked. Without a base map the panel SHALL
say so and offer its fetch.

#### Scenario: Click near the palace

- **WHEN** the base map is zoomed to Tokyo and clicked at a place
- **THEN** the point fields hold that place's latitude and longitude, within the size of
  one screen pixel at that zoom

#### Scenario: Click on a street corner

- **WHEN** the map shows streets at 5 km across and a crossing is clicked
- **THEN** the link that opens the point on openstreetmap.org shows the same crossing under its mark

#### Scenario: No base map

- **WHEN** the panel is opened before the base map is fetched
- **THEN** it says that no base map exists and offers a run of `fetch-basemap`

### Requirement: Point from an open map

While a map is shown under the bake server, a button SHALL open the panel with the camera's
target as the point, in degrees through the inverse of the file's system. The inverse SHALL
agree with the bake's within 1 mm at the corners of Tokyo's box.

#### Scenario: New area here

- **WHEN** Tokyo's joined file is shown with the camera aimed at a point, and the button is
  pressed
- **THEN** the address is `?bake=1&anchor=<longitude>,<latitude>` of that point, and the
  panel shows it

### Requirement: Outline of the area

The panel SHALL make the outline as a rectangle around the point with a width and height in
metres (10 000 × 10 000 by default), as a box of four numbers, or as a polygon pasted as
GeoJSON or clicked point by point on the base map, with the point as its anchor. A polygon
without an anchor SHALL be refused in point mode, as the area checks refuse it.

#### Scenario: Default rectangle

- **WHEN** a point is set and nothing else is changed
- **THEN** the area is the rectangle of 10 000 × 10 000 m around it

#### Scenario: GeoJSON polygon pasted

- **WHEN** a GeoJSON polygon with four corners is pasted
- **THEN** the area is that polygon, its anchor the point, and its outline is drawn on the
  base map

### Requirement: Area drawn before it is saved

The panel SHALL draw on the base map the area's outline, its tiles and its fetch region as
the check of the server gives them, and the boxes of the other areas, and SHALL draw them
again whenever the point, the outline or a tile setting changes.

#### Scenario: Larger tiles

- **WHEN** `bake.tiles.size_m` is changed from 1000 to 2000 for a 10 × 10 km area in point
  mode
- **THEN** the drawing shows 36 tiles instead of 100 (the outline, 5 km to each side of the
  anchor, meets six tiles of 2 km counted from the anchor across and six down), as the
  server's check gives them, and a wider fetch region

### Requirement: Area saved

The panel SHALL save an area under a key and a name into a writable area folder, refusing a
key the server refuses. An area of a folder that is not writable SHALL be shown read only,
with a way to copy it as a new area.

#### Scenario: Test area copied

- **WHEN** Tokyo of `areas/` is chosen and copied as `tokyo-wide` into
  `data/areas-extra/`
- **THEN** `data/areas-extra/tokyo-wide.toml` holds Tokyo's outline under the new name, and
  `areas/tokyo.toml` is unchanged

### Requirement: Every setting in the form

The form SHALL hold every key of the three settings files and every option of the five
commands that the description gives, grouped by file and table, each with its unit, bounds,
choices and help, with a control for its kind: a list of names as boxes to tick, a table of
numbers by name with rows to add and remove, the providers as TOML text.

#### Scenario: Class heights

- **WHEN** a row `tower = 60` is added to `bake.buildings.class_height_m`
- **THEN** the run's `bake.toml` holds `tower = 60.0` in `[buildings.class_height_m]` beside
  the shipped classes

### Requirement: Changes marked and reset

A value that differs from the shipped file, or from the chosen preset, SHALL be marked;
each value, each table and the whole form SHALL be resettable to the shipped values with
the preset's changes.

#### Scenario: Margin changed and reset

- **WHEN** `bake.tiles.margin_m` is changed to 6000 and then reset
- **THEN** the field is marked while it holds 6000, and after the reset holds 3000 unmarked

### Requirement: Keys left out

A key the file may leave out SHALL show whether it is left out, and leaving it out SHALL be
a choice of its own; for a class list, leaving it out SHALL be shown as every class.

#### Scenario: Every road class

- **WHEN** "every class" is chosen for the road classes
- **THEN** the run's changes hold `unset = ["bake.segments.road_classes"]`, not a list

### Requirement: Refusals on the fields

A refusal of the server that names paths SHALL be shown, worded by the page, on the field of each path it names,
and the rules between settings SHALL be shown beside the fields they tie.

#### Scenario: Margin below twice the reach

- **WHEN** `bake.tiles.margin_m` is set to 2000 and the run is checked
- **THEN** the message is shown on `margin_m` and on `reach_m`, and the run cannot start

### Requirement: Presets in the panel

The panel SHALL list the presets, apply one to the form, save the form's changes as a preset
under a name, and remove one; the form SHALL show the shipped values, then the preset's
changes, then its own.

#### Scenario: Preset applied and changed

- **WHEN** the preset `grid` is chosen and `bake.tiles.chunk` is changed to 4
- **THEN** `mode` shows `grid` marked as the preset's, `chunk` shows 4 marked as the
  form's own, and saving as `grid-small` writes both

### Requirement: Check before a run

The panel SHALL check a run before it can be started and show per area its tiles, chunks
and size warning, whether the fetches cover it, and which outputs it would replace. A run
that replaces an output SHALL start only after that has been confirmed.

#### Scenario: Fetch to be forced

- **WHEN** a check says that the newest fetch does not cover the area
- **THEN** the panel says so beside the fetch step and offers `force` for it

#### Scenario: Set replaced

- **WHEN** a check says that `data/baked/tokyo/` would be replaced
- **THEN** the start stays off until the replacement is confirmed

### Requirement: Run followed

The panel SHALL choose the steps (all five by default) and the output folder, start the run,
show each step's state and seconds and the log, updated at least once a second, and stop
the run after a confirmation.

#### Scenario: Run stopped

- **WHEN** a running run's stop is confirmed
- **THEN** the panel shows the run as stopped and names the step it was in

### Requirement: Outputs opened

When a run has ended, the panel SHALL give a viewer link for every output it wrote: a set,
a joined file, a grid strip, with the terrain when the output has terrain.

#### Scenario: Joined Kamikōchi with terrain

- **WHEN** a run of Kamikōchi with the steps `bake`, `bake-terrain` and `join` has ended
- **THEN** the panel links `?file=` with Kamikōchi's joined file and `terrain=1`, which
  draws it

### Requirement: Earlier runs

The panel SHALL list the runs the server knows, newest first, with area, preset, state and
time, and show any run's commands, steps and log.

#### Scenario: Commands of a run

- **WHEN** an earlier run is opened
- **THEN** its commands are shown as the record holds them, ready to copy

### Requirement: Recommended terrain spacing beside its field

After a check, the panel SHALL show beside `terrain.grid.cell_m`, per area of the run, the
recommended spacing with its source and resolution, and a control that sets the field to
it; an area without a terrain fetch SHALL be shown as having none until its terrain is
fetched.

#### Scenario: Recommendation taken

- **WHEN** Boston is checked and its recommendation of 1 m is taken
- **THEN** `terrain.grid.cell_m` holds 1, marked as changed from the shipped 5, and the run's
  `terrain.toml` holds `cell_m = 1.0`

#### Scenario: Two areas

- **WHEN** a run of Boston and Bangkok is checked
- **THEN** the field shows 1 m for Boston and 40 m for Bangkok, each with its own control

### Requirement: Spacing finer than the data marked

The panel SHALL mark `terrain.grid.cell_m` when it is finer than the recommendation of an
area of the run, naming the area and the source, and SHALL keep the run startable.

#### Scenario: Shipped spacing over Bangkok

- **WHEN** Bangkok is checked with `cell_m` 5 m
- **THEN** the field is marked as finer than Bangkok's data (`glo30`, 30 m), and the start
  is not held back by it

### Requirement: Terrain fetch to be forced for the spacing

When the check says that an area's terrain fetch is too coarse for the spacing, the panel
SHALL say so beside the `fetch-terrain` step and offer `force` for it.

#### Scenario: Finer spacing after a fetch

- **WHEN** Boston, fetched with `cell_m` 5 m, is checked with `cell_m` 1 m
- **THEN** the panel says beside the terrain fetch step that zoom 16 is needed and offers
  `force`

### Requirement: Zoom set by hand shown

After a check, the panel SHALL show beside the terrain fetch step, per area that Mapterhorn
covers, the zoom the run would fetch at and, when it is set by hand and differs from the
rule's, the rule's zoom.

#### Scenario: Hand zoom coarser than the rule

- **WHEN** Boston is checked with `cell_m` 1 m and the providers' text gives `zoom = 15`
- **THEN** the panel shows zoom 15 set by hand beside the terrain fetch step and that the
  rule gives 16, and the run can start

### Requirement: Quick point bake
The panel SHALL put the map, selection summary and bake action ahead of advanced controls. After the user picks a valid new point, one press of the bake action SHALL check, name, save and queue the area with the shipped defaults or edited settings. It SHALL report invalid inputs and require confirmation before replacing outputs.

#### Scenario: Fresh selection
- **WHEN** a user clicks the map and immediately presses Bake without naming an area
- **THEN** one run appears with the selected anchor, default rectangle and default steps

#### Scenario: Custom settings
- **WHEN** the user changes dimensions or steps before baking
- **THEN** the submitted run uses those changes and remains accessible in history

### Requirement: Paint world tiles
When the native service offers world mode the panel SHALL show its grid at usable zoom, distinguish selected, queued, active and published tiles, and support clicking, painting, erasing and clearing. It SHALL let the user explicitly rebake published cells, track the run, and open results.

#### Scenario: Paint across cells
- **WHEN** a stroke goes across adjacent squares and back over one, then the user erases another
- **THEN** only the remaining distinct squares are submitted

#### Scenario: Follow a rebake
- **WHEN** a user selects a published square and confirms replacement
- **THEN** the map distinguishes the active bake from earlier output and shows published coverage again after reopening

### Requirement: World overview editing
The panel SHALL start world mode with the default land selection. It SHALL allow filling the whole Earth, clearing, restoring the preset, painting or erasing continuous regions with a resizable brush, and editing individual tiles at detail scale. Selection operations SHALL preserve the camera. The user SHALL be able to set the tile edge independently of the brush width.

#### Scenario: Overview stroke
- **WHEN** the operator clears and paints a broad area with the world in view
- **THEN** the stroke visibly selects that area at the same zoom and centre and is retained on zooming in

#### Scenario: Subtract a region
- **WHEN** the operator fills the whole Earth and uses the eraser
- **THEN** the erased region is visibly omitted and the rest stays selected

#### Scenario: Change physical size
- **WHEN** the operator changes tile size
- **THEN** the indicated grid and bake request use the selected physical edge and the overview selection is retained

### Requirement: Interactive map redraw
The panel SHALL reuse unchanged base geography during selection updates, keep the map and selection aligned during pan and zoom, and restore the correct full-detail view after navigation. An older result SHALL NOT move the camera or replace a newer settled view.

#### Scenario: Paint without rebuilding geography
- **WHEN** the user drags a brush across a loaded map at a fixed scale
- **THEN** the stroke appears continuously without replaying the underlying geographic paths

#### Scenario: Navigate while detail is loading
- **WHEN** the user zooms and pans again before the fine map is ready
- **THEN** input continues to update the camera and the map settles at the last chosen position and scale

### Requirement: Map detail follows the zoom

Below 1 000 km across, measured at the centre of the view, the panel's map SHALL draw roads, railways,
water, parks and woods, borders and place names from detailed tiles, chosen for the width of the view, down
to the narrowest view the map allows. Minor streets and buildings SHALL be drawn once the tiles for the
view hold them. From 1 000 km across on the map SHALL draw the base map alone and ask for no tile.

#### Scenario: From the world to the streets

- **WHEN** the panel is opened without a point and the wheel alone zooms to Tokyo, to 500, 200, 60, 20 and
  5 km across
- **THEN** motorways are drawn at each of these widths, districts are named at 20 km, and minor streets and
  buildings are drawn at 5 km

#### Scenario: Wide view

- **WHEN** the map is moved and zoomed at 1 000 km across or wider
- **THEN** no request leaves this machine

### Requirement: Detail does not depend on a point

What the map draws of the geography SHALL depend on the view and the size of the picture alone, not on how
the view was reached, on a chosen point or on the mode of the panel.

#### Scenario: Click on a detailed map

- **WHEN** the map has settled at 5 km across without a point and is then clicked
- **THEN** the click asks for no tile, and the geography under the area's outline, squares and point is the
  same as before it

#### Scenario: Same view, reached otherwise

- **WHEN** a view is reached by the wheel, by the zoom buttons, by a drag, by "Zoom to selection" or with
  **World grid** switched on
- **THEN** the same tiles are drawn once it has settled

### Requirement: Detail comes while zooming

While the view keeps changing, the geography SHALL be drawn anew for the view of that moment, again and
again, without waiting for a pause: at least every 500 ms as long as a drawing itself takes less, measured
by the count of finished drawings in the page's state during 3 s of steady wheel turning. What has not
arrived yet SHALL be covered by what the map has: the picture before, or the base map. The map SHALL NOT go
blank, and the view SHALL answer the wheel and the drag at once throughout.

#### Scenario: Steady wheel

- **WHEN** the wheel is turned without a pause for 3 s towards Tokyo from 1 000 km across
- **THEN** at least five drawings are finished before the wheel stops

#### Scenario: Slow network

- **WHEN** the tiles of a view take several seconds
- **THEN** the base map stands in their place meanwhile, and each tile that arrives is drawn without waiting
  for the last one

#### Scenario: View left before its tiles arrived

- **WHEN** the view moves on while tiles are on their way
- **THEN** requests for tiles no longer needed are given up, and none of them changes the settled picture

### Requirement: Map without the detail

When the detail cannot be read, the map SHALL keep working on the base map: move, zoom, choose a point and
start a run, as if there were no detail, without a message. It SHALL ask again when the view changes, at
most every 10 s, until the detail is there. A single missing or damaged tile SHALL leave in
its square what the map has, a wider tile or else the base map, and SHALL NOT disturb the others.

#### Scenario: No network

- **WHEN** the panel is used without a network connection and zoomed to 20 km across
- **THEN** the base map is drawn, the line at the bottom reads as it does without any detail, no error or
  message is shown, and a click still sets the point

#### Scenario: Network back

- **WHEN** the connection returns and the view is moved
- **THEN** the detail is drawn without the page being loaded again

### Requirement: Service of the detail in the settings

`detail_tiles` in `viewer/settings.json` SHALL name the service by the link of its TileJSON; as shipped, and
without the key or the file, it is OpenFreeMap's. An empty text SHALL turn the detail off. Any other value
that is no `http` or `https` link SHALL give an error naming the file and the key.

#### Scenario: Detail turned off

- **WHEN** `viewer/settings.json` holds `"detail_tiles": ""` and the map is zoomed to 5 km across
- **THEN** the base map is drawn alone, and no request leaves this machine

#### Scenario: Wrong value

- **WHEN** `detail_tiles` is `5`
- **THEN** the panel shows an error naming `viewer/settings.json` and `detail_tiles`

### Requirement: What the service is told

The page SHALL send the service nothing but the numbers of the squares asked for and what a browser sends
with any request to another site, without cookies.

#### Scenario: Point chosen on a detailed map

- **WHEN** a point is chosen, its area checked and a run started while detailed tiles are drawn
- **THEN** no request to the service holds the point, the area or its name

### Requirement: Credit of the 2D map

The line at the bottom of the panel's map SHALL hold the width across, the source and the hint for the
mouse, and nothing else. The source SHALL be Natural Earth, or while detailed tiles are drawn, in its place,
the credit their service gives in its TileJSON, with its links. Of that credit only text and `http` and
`https` links SHALL reach the page.

#### Scenario: Detail drawn

- **WHEN** detailed tiles of the shipped service are drawn
- **THEN** the line names OpenFreeMap, OpenMapTiles and OpenStreetMap, each with its link, which a browser
  opens in a new tab

#### Scenario: Base map alone

- **WHEN** the view is wider than 1 000 km
- **THEN** the line names Natural Earth alone

### Requirement: Size warning in the language of the page

The panel SHALL word the size warning, and the warning that a joined file leaves out the extras, in the language of
the page, with the figures the server gives.

#### Scenario: Warning in Dutch

- **WHEN** an area is checked in the Dutch panel
- **THEN** its tiles, chunks, memory, time and distortion stand there in Dutch, with the numbers of the line that
  `terrabake bake` prints for the same area and settings

### Requirement: World grid beside a grid of another edge

Where no output folder is named and the grid in the default folder was baked with another tile edge, the world grid
SHALL take a folder of its own edge, show it as the output folder, and be painted and baked there. A grid the
server refuses SHALL be told with its reason in the language of the page.

#### Scenario: Painting beside a grid of 1 km

- **WHEN** `data/baked/grid` holds tiles of 1 km, the world grid has the edge of 4 km, and the left button is drawn
  over the map at 40 km across with Paint
- **THEN** the squares under the brush are selected, and the output folder shown is `data/baked/world-4000m`

#### Scenario: Folder named by hand

- **WHEN** `data/baked` is typed as the output folder there
- **THEN** the panel says that the grid was baked with another edge, naming the file
