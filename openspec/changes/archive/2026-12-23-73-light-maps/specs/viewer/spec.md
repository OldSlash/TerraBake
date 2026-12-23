# viewer

## ADDED Requirements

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
Once a map is shown the other looks SHALL be made ready behind it, unless the map is drawn light or
is too large.

#### Scenario: Another look

- **WHEN** the other looks of a shown map are ready and one is chosen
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
fewer triangles: a coarser ground, small houses left out where they would be hardly a pixel, and one
look held at a time. `?light=0` SHALL switch this off.

#### Scenario: Telephone

- **WHEN** a map is opened on a telephone
- **THEN** it is drawn light, and a change of the look frees the look before

### Requirement: Memory let go

The page SHALL keep no copy of buffers and textures that are on the graphics card, but for what a
switch reads again. A lost graphics context SHALL load the map again at the same camera, and a page
that is left SHALL free its memory.

#### Scenario: Graphics context lost

- **WHEN** the browser takes the graphics context away and gives it back
- **THEN** the map is loaded again and seen from the same place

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

## MODIFIED Requirements

### Requirement: Points where the ground bends

With terrain, a level ribbon's line SHALL get as few points along each edge of the line as keep the
terrain file's surface and the drawn ground, looked at every 5 m at most, within 0.1 m of the
straight line between two neighbouring points (0.3 m where the map is drawn light), and no points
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

### Requirement: Entries of the folder list

The list SHALL show a card for each area: a city file (a name ending in `.city.parquet`) or a tile
set, sorted by name, a city file and a set of the same name on one card that opens the file and
carries a link to the set. A card SHALL show the name, the size in MiB with one decimal when the
server gives it, and a picture of the map, drawn by the viewer itself, one map after another, and
kept in the browser until the file changes. The parent folder (none at the server's root) and each
subfolder that is not a tile set SHALL be offered apart from the cards. Names starting with a dot and
every other file SHALL be left out.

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

### Requirement: Terrain link of a tile set

In the folder list, a tile set whose `set.json` has a terrain part SHALL open with terrain; a set
without one SHALL open flat.

#### Scenario: Set with terrain listed

- **WHEN** the listed folder holds the set `kamikochi` with terrain tiles and the set
  `osaka` without
- **THEN** the link to the set `kamikochi` asks for terrain and that of `osaka` does not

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

### Requirement: On-demand tunnel overlay

The viewer SHALL put hidden tunnel ribbons on the graphics card only when the overlay is first enabled on a map. It SHALL use the current road and rail filters, reuse the geometry for later toggles and honour the URL on initial and replacement maps.

#### Scenario: First reveal

- **WHEN** a user hides a road class and then enables tunnels
- **THEN** only enabled classes are visible and restoring the class restores its tunnel ribbons

#### Scenario: Requested at load

- **WHEN** tunnels are enabled by the link or the loaded tile window changes with tunnels enabled
- **THEN** the first displayed frame of the new map includes the enabled tunnels
