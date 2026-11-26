## MODIFIED Requirements

### Requirement: Terrain only on request

The viewer SHALL draw terrain only with `?terrain=1`, which loads the terrain file next
to the city file (`<area>.terrain.parquet` for `<area>.city.parquet`), with
`?terrain=<path>`, or after the terrain switch is turned on. Without any of these it
SHALL draw exactly as before. With a tile set, any `?terrain` SHALL be refused with an
error naming `terrain` and saying that a tile set is drawn without terrain, the page SHALL
mark itself failed, and the terrain switch SHALL not be offered.

#### Scenario: No terrain asked for

- **WHEN** a view of Tokyo is shot without `?terrain`
- **THEN** its image equals the accepted image of the same view pixel for pixel above the
  credit strip

#### Scenario: Terrain file missing

- **WHEN** `?terrain=1` is given and no terrain file lies next to the city file
- **THEN** the page shows an error naming the missing file and marks itself failed

#### Scenario: Terrain asked for on a tile set

- **WHEN** `?file=../data/baked/tokyo/index.json&terrain=1` is opened
- **THEN** the page shows an error naming `terrain` and saying that a tile set is drawn
  without terrain, and is marked failed

### Requirement: Entries of the folder list

The list SHALL hold a link up to the parent folder (none at the server's root), then
each subfolder that is not a tile set, then each map: every city file (a name ending in
`.city.parquet`) and every tile set, sorted by name, a city file before a set of the same
name. A city file SHALL show its name without `.city.parquet` and its size in MiB with
one decimal, when the server gives the size. Names starting with a dot and every other
file SHALL be left out.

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

#### Scenario: Set beside its joined file

- **WHEN** the listed folder holds `tokyo.city.parquet`, the set folder `tokyo/` with its
  `index.json`, and the folder `grid/` without one
- **THEN** the list shows the folder `grid/`, then the map `tokyo` and after it the tile
  set `tokyo`, and no folder `tokyo/`

### Requirement: Back from a map to the list

While a map is shown, a button in the top-left corner and the Escape key SHALL open the
list of the folder the map's link points into: the `?file=` link cut after its last `/`,
in the form it was given, or `./` when it has no `/`. For a tile set it SHALL be the
folder that holds the set's folder. For a dropped file it SHALL be the default folder.
The list SHALL be opened without any of the map's view options.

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

#### Scenario: Back from a tile set

- **WHEN** Tokyo's set is shown from `?file=../data/baked/tokyo/index.json&markings=1` and
  the button is pressed
- **THEN** the address holds only `?dir=` with `../data/baked/`, and the list of that
  folder is shown

## ADDED Requirements

### Requirement: Loading a tile set

`?file=` naming a file called `index.json` SHALL open the tile set that index describes, a
point set or one grid strip: the viewer reads the index, then every tile it loads from the
link the index gives for it, taken relative to the index's link, with its own reader, and
shows any error on the page and in the console naming the index or the tile. An index
dropped onto the page SHALL be refused with an error saying that a set is opened by its
link.

#### Scenario: Tokyo's set opened

- **WHEN** `?file=../data/baked/tokyo/index.json` is opened with Tokyo's 1 000 m set baked
- **THEN** its 100 tiles are read from `../data/baked/tokyo/tiles/`, drawn, and the page is
  marked ready

#### Scenario: Tile missing

- **WHEN** the server answers one tile of a set with 404
- **THEN** the page shows an error naming that tile and the status 404, and is marked
  failed

#### Scenario: Index without city tiles

- **WHEN** an index without a city part is opened
- **THEN** the page shows an error saying that the set has no city tiles and naming
  `citybake bake`, and is marked failed

#### Scenario: Dropped index

- **WHEN** an `index.json` is dropped onto the folder list
- **THEN** the page shows an error saying that a tile set is opened by its link, and is
  marked failed

### Requirement: Tiles checked against the index

Each tile the viewer loads SHALL have the bytes and the SHA-256 the index gives for it, a
`tile` object whose mode, strip, edge, i and j are the index's for it, and the index's
`system` and `unit_m`. On any difference the page SHALL show an error naming the tile and
the field, draw nothing, and mark itself failed.

#### Scenario: Tile changed after the bake

- **WHEN** one byte of a tile of Tokyo's set is changed after the bake
- **THEN** the page shows an error naming that tile and `sha256`, and is marked failed

#### Scenario: Tile of another set

- **WHEN** a tile of Tokyo's set is replaced by the tile of the same i and j from Osaka's
  set, and its entry in the index by Osaka's
- **THEN** the page shows an error naming that tile and `system`, and is marked failed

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

Buildings SHALL be drawn in one mesh per square of 2 000 m counted from the system's
origin, holding the buildings whose bounding-box centre, half the sum of their extremes
rounded down in units, lies in it, for a set and for any file alike. A building SHALL be
drawn whole and once, from the one tile that holds it, also where it reaches into another
tile.

#### Scenario: Building past its tile

- **WHEN** a building of tile (0, 0) reaches 120 m into tile (1, 0) and both are loaded
- **THEN** it is drawn whole, once, with no wall or roof cut at the border

#### Scenario: Same building meshes

- **WHEN** the buildings of Tokyo's set and of its joined file are built
- **THEN** both give the same meshes with the same vertices in the same order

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
  trees are equal feature by feature, as `tests/test_viewer_sets.py` checks for every set
  in `data/baked/`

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
index's `system`, then by the scene translation. A point set SHALL take the named views of
the area its folder is named after; `?view=` on a strip SHALL give an error naming `cam`.
Without `?cam=` and an overview, the camera SHALL aim at the centre of the loaded tiles,
from 1.4 times their diagonal.

#### Scenario: Named view on a set

- **WHEN** `?view=palace-moats` is given for Tokyo's set and for Tokyo's joined file
- **THEN** both cameras stand at the same scene position and look at the same target

#### Scenario: View on a strip

- **WHEN** `?view=overview` is given for a strip folder's index
- **THEN** the page shows an error naming `cam`, and is marked failed

### Requirement: Credit of a tile set

Wherever the viewer shows or records the credit of a set, it SHALL build it from the
attribution lines of the loaded tiles: their first credit (Overture with its release)
once, then every other credit once, in an order that keeps the order of every loaded
tile's line, credits that no line orders in the order the index lists their tiles. It SHALL
be built again when other tiles are loaded.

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

For a set the page's state SHALL hold the index's link and its SHA-256 as the loaded
file's, and the i and j of every loaded tile; wherever the loaded file's SHA-256 is shown,
the index's SHA-256 and the number of loaded tiles SHALL be shown.

#### Scenario: State of Tokyo's set

- **WHEN** Tokyo's set has been loaded
- **THEN** the page's state holds the link `../data/baked/tokyo/index.json`, the SHA-256
  of that file and 100 tiles from (−5, −5) to (4, 4)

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

A subfolder of the listed folder whose own listing holds an `index.json` with a city part
SHALL be listed as a map named after the subfolder, marked as a tile set, with its number
of tiles and the sum of their bytes in MiB with one decimal, and SHALL link to `?file=`
with the index's link. A subfolder whose index cannot be read SHALL be listed as a folder.

#### Scenario: Tokyo's set listed

- **WHEN** `../data/baked/` is listed with Tokyo's set baked
- **THEN** the row of the tile set `tokyo` shows 100 tiles and their size, and links to
  `?file=../data/baked/tokyo/index.json`

#### Scenario: Strips listed

- **WHEN** `../data/baked/grid/` is listed and holds the strip folders `139/` and `140/`
  with their indexes
- **THEN** the list shows the tile sets `139` and `140`
