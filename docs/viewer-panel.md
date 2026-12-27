# The viewer: the bake panel

The page mode `?bake=1` that drives the bake server (see [bake-server.md](bake-server.md)).

## Quick bake

Pick a point and press **Bake area**. The panel checks the current selection,
generates a new key and a coordinate label, saves the outline to a writable
area folder, then queues the selected steps. A new point starts with a
10 × 10 km rectangle, the shipped settings and all five steps. The field above
finds a town by its name and sets the point there. Existing
unchanged areas reuse their key. Edits get a fresh key unless saved manually.
Confirm replacement when the check finds existing output. Expand the rows
below the main action to enter coordinates, change dimensions, choose steps
or use the full settings form. **Maps** at the top opens the list of maps.

## World grid

With the [native service](native.md#interactive-world-api), switch to
**World grid**. The initial **Land preset** selects land outside Antarctica,
Iran and Syria using the [offline land rule](world.md#offline-panel-preset).
Shared border and coastal cells are kept. **All Earth** includes oceans and
both poles. **Clear** empties the selection without touching baked data.
**Undo** restores up to twelve previous edits.

Use **Paint** and **Erase** to brush the overview at its current scale.
**Brush** sets the diameter in screen pixels. Each 0.25° cell touched by
the selection contributes the tiles meeting it. The area in km² estimates
geographic coverage before individual tile overrides. Move with right-drag
or **Pan**. Use the wheel or zoom buttons to see the exact grid and toggle
one square with **Tile**. The size selector sets the tile edge in kilometres
(1, 2, 4, 8, 12, 16 or 20). Changing it keeps the overview selection and
asks for confirmation before clearing edits made to individual squares.
The default edge is 4 km. Each additional size gets a separate grid.

Blue plus signs show selections, purple dots indicate waiting tiles,
orange marks the running bake and green ticks indicate published tiles.
A circular arrow marks a selected replacement. An exclamation mark flags
a damaged file. Confirm replacement to rebake. A regional job uses one
queue entry and colours the active and completed bands on the overview.
It skips matching files by default. Use **Rebake matching tiles too** to
replace them. Reopen a stopped job in **Run history** to recover its
selection and size, check the bake settings and start it again. The result
links position the 3D camera on a finished tile. World jobs publish city
tiles. Use **Point** for the five-step city and terrain workflow.

## Panel behaviour

- The bake panel (`?bake=1`), a page mode of its own like the folder list, drawn only when
  `GET /api/info` of the page's own server answers as `terrabake serve` does; under another
  server `?bake=1` shows a message naming `terrabake serve`, and with `?still=1` nothing of
  it is drawn. Under the bake server the folder list shows "Bake a new area" and a shown map
  the button "New area here" in its top-right corner, beside the button of the languages
  ([viewer.md](viewer.md#the-page)), which opens the panel with the camera's target as the point:
  the target in the file's metres goes back to degrees through `projection.js`'s inverse.
  Neither is drawn with `?still=1` or under another server, so screenshots do not change.
  The panel's address is `?bake=1` with `&area=<folder>/<key>` (an area chosen),
  `&anchor=<longitude>,<latitude>` (a point not yet saved) and `&run=<run>` (a run shown);
  `params.js` reads and writes them (`panelSearch`), the browser's back button and a reload
  reopen the same panel. The page's part is `panel.js` (plain DOM, no framework), the logic
  pure modules tested under Node:
  - `world.js` projects pointer positions into a longitude strip, interpolates
    brush strokes, draws the cells returned by the service and overlays job state.
  - `point.js`: a point typed into two fields (latitude −90 to 90, longitude −180 to 180,
    each field refusing its own wrong value) or pasted: a pair latitude first as map sites
    copy it, with or without `°` and hemisphere letters, degrees with minutes and seconds,
    links of openstreetmap.org (`#map=` or `mlat` and `mlon`) and Google Maps (`@`, `q=`,
    `ll=`), `geo:`. A bare pair whose first number cannot be a latitude is refused, never
    swapped; letters on both numbers decide which is which in any order. The point is shown
    back with hemisphere letters (`35.68500° N, 139.75300° E`) and a link that opens it on
    openstreetmap.org in a new tab; the point itself is sent to no other site. The area file
    takes it as `anchor = [longitude, latitude]`.
  - `towns.js`: the field that finds a town by its name, in Point and in World grid, and its list of
    suggestions. The server searches ([bake-server.md](bake-server.md#towns)); the page asks 120 ms after the
    last letter, from the second letter on or the first sign of Chinese, Japanese or Korean, and drops an
    answer to an older text (`Search`). A line shows the name the source puts first, the region and the
    country, named by the browser in the language of the page (`Intl.DisplayNames`), and the position too
    where two lines would read the same (`told`). After a comma the beginning of a country's name, in English
    or in that language, limits the towns to it (`asked`). The field is a combobox: the focus stays in it, the
    arrows mark a line (`aria-activedescendant`), Enter takes it, or the first where none is marked, Escape
    closes the list. A choice sets the point as a typed one does; in World grid and for an area that is read
    only the map alone goes there, some 30 km of it. Without a list the field is off and offers a run of
    `fetch-towns`. The last line names GeoNames and CC BY 4.0 with their links.
  - `area.js`: the area of the panel and its file: a rectangle around the point (10 000 ×
    10 000 m by default), a box, or a polygon pasted as GeoJSON or clicked point by point,
    the point its anchor; an area of a read-only folder (`areas/`) is shown read only and
    copied as a new area under a writable folder (`data/areas-extra/`), its file as it was
    with the new name while nothing else changed. Also the viewer links of a run's outputs
    (a set's `set.json`, a joined file, a strip of the grid's `set.json`; `&terrain=1` where the run or an earlier
    bake wrote its terrain), the step a stopped or failed run ended in, and its commands.
  - `form.js`: the settings form as a model of three layers per path: the shipped value
    (given in the file, or left out), the preset's change, the form's own change; the value
    shown is the last one present. From it come the marks (the preset's, the form's own),
    the resets (a value, a table, the whole form, back to the shipped value with the
    preset's change), the run's request (the preset's name and the own changes and `unset`
    paths against it; an untouched form asks for no change), and the preset to save (the
    preset's changes with the own ones on top). A table of numbers by name changes row by
    row (`bake.buildings.class_height_m.tower`), so rows nobody changed stay as the layer
    below has them; "every class" is the class list left out. Every field comes from the
    server's description, so no setting is named in the viewer's code; its line of help is the
    page's own text for the path (`help.<path>` in `words/`), the server's where there is none. The
    providers are edited as the TOML text of `terrain.toml` (a reader and writer of that subset). A
    refusal of the server is a code with values, worded by the page (`refusalText`,
    `refusal.<code>`); it goes on the field of each path it names, a row's on its table, and
    each rule is shown beside the fields it ties. The Node tests run on
    `testdata/viewer/settings.json`, the server's answer for the shipped files, which a
    test of the native panel keeps equal to it (`native/panel/config.rs`).
  - `basemap.js`: the base map (see [bake-server.md](bake-server.md#base-map)) on a 2D
    canvas in Web Mercator, drawn from Natural Earth's GeoJSON that the command line
    fetched once (`terrabake fetch-basemap`): it needs no network and no map service,
    GeoJSON needs no reader, and the 3D scene stays as it is. Every feature is projected
    once when loaded (`prepareKind`), each polygon or line part with its box; the files of
    1:50 million while the view is 2 000 km across or wider, those of 1:10 million below it,
    loaded the first time they are needed (`FINE_BELOW_M`). The renderer culls by
    bounding boxes (`cull`). Other operations include the
    point under a click (`pointAt`); places labelled by rank and then population
    (`keptLabels`), more of them the narrower the view (`rankLimit`: scale rank 1 above
    15 000 km across, up to rank 10 at 300 km or less), a label left out where it would
    cover one kept already or leave the canvas. Drawn over it: the
    area's outline, its tiles' squares and its fetch region as the server's check gives
    them in degrees (asked 300 ms after the last change of the area or the settings, so the
    page never computes tiles), the boxes of the other areas, and the point. three.js is
    not used for it.
  - `map-tiles.js`: the detail. Below 1 000 km across (`DETAIL_BELOW_M`) vector tiles of
    OpenStreetMap data are drawn over the base map: roads, railways, water, woods and parks,
    borders, place names, and near the ground minor streets and houses. The view alone
    decides which: the largest zoom at which a tile is at least 512 pixels wide, 14 at most;
    a point, a click or the world grid changes nothing. A square whose tile is not there
    shows part of a wider tile, or the narrower ones in it, or the base map. A square with a
    tile is drawn whole on pixels of the screen, so that no seam shows and no second
    coast of the base map. Houses are filled 200 at a time (`AT_ONCE`): the 69 000 of a view of
    Tokyo take 2.5 s at once and 0.06 s so. Names are written in Latin letters where a tile
    has them, and those of the base map only where no tile is drawn.
  - `tile-service.js` asks the service for the tiles of the view with its margin, each
    once, and gives up those on their way that the view no longer takes. The page asks the
    service itself, without cookies, and tells it the numbers of the squares and, as any
    request does, the address of its own server; so **the service can tell which places are
    looked at**. The browser keeps the tiles as their headers say; 48 read ones are held, 9 to
    15 MB. The service is the TileJSON link `detail_tiles` of [`settings.json`](viewer.md), as
    shipped OpenFreeMap's; empty turns the detail off. It answers 200 without a byte for a
    tile it does not have, also when a whole edition is gone: when a view gets no tile at
    all, its TileJSON is asked for once more. Without the network there is only the base
    map, without a word about it; the next request is made after 10 s and a move of the map.
  - `vector-tile.js` reads the layers and attributes of a vector tile that are drawn. A
    tile cut off or pointing outside itself is refused as a whole.
  - The line at the bottom gives the width, the source and the use of the mouse. The
    source is Natural Earth, or while tiles are drawn the credit from the service's
    TileJSON, of which only text and web links reach the page. The desktop client opens no
    link to another site.
  - `map-layer.js` keeps an overview and a padded image for the current
    scale. The panel transforms those images into the live Mercator view
    during movement. Labels and hit testing stay at the current camera.
    While the view goes on changing, a new image is begun 150 ms after the
    one before it was begun, or when that is done (`BEAT_MS`): some 19 in 3 s from
    1 000 km to 5 km across. A finished image takes the place of the old one
    when it covers the view and the old one does not, or is as near or nearer
    in scale. One more follows the last change and each tile that arrives.
  - `map-worker.js` decodes, projects and draws geography off the input
    thread using `map-raster.js`. The same renderer works on a regular canvas
    without a worker. Inspect `window.viewerState.panel.basemap.engine` to see
    which path is active. The current view records completed raster counts,
    whether it is settled, its source and its tiles (wanted, there, failed,
    held, asked for since the start). Geometry counts include the image margin.
    `tools/shoot-panel.mjs` takes pictures of the map at given widths and
    checks it and the town field against their specs ([testing.md](testing.md)).
  - World selection is a separate layer. Grid drawing and brush sampling
    share the projected tile corners. As the brush moves, only the rectangle
    containing the changed tiles and their edges needs repainting.
  The panel holds the area (choose, point, outline, save or copy), the run (the steps, all
  five by default and in the server's order, the output folder, the check: tiles, chunks,
  the size warning, worded by the page from the figures of the check, whether the newest fetch and terrain fetch cover the area with `force`
  offered beside the step, and the outputs a run would replace, which must be confirmed
  before the start; then the run's steps with their state, seconds and exit code, its log
  from the offset of the last answer once a second, a stop after a confirmation, the step a
  stopped run ended in, its commands ready to copy and a viewer link per output), the
  settings form with the presets (apply one, save the form as one, remove one) and the
  options of the five commands, and the earlier runs newest first. Without a base map it
  says so and offers a run of `fetch-basemap`. The state of the panel is kept in
  `window.viewerState.panel` (area, check, run, request, base map view and its times) and
  the page is marked `panel` once drawn.
