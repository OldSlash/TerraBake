# The viewer: the bake panel

The page mode `?bake=1` that drives the bake server (see [bake-server.md](bake-server.md)).

## Quick bake

Pick a point and press **Bake area**. The panel checks the current selection,
generates a new key and a coordinate label, saves the outline to a writable
area folder, then queues the selected steps. A new point starts with a
10 × 10 km rectangle, the shipped settings and all five steps. Existing
unchanged areas reuse their key. Edits get a fresh key unless saved manually.
Confirm replacement when the check finds existing output. Expand the rows
below the main action to enter coordinates, change dimensions, choose steps
or use the full settings form. **View maps** opens the Three.js file list.

## World grid

With the [native service](native.md#interactive-world-api), switch to
**World grid**. Click the overview to zoom in, or start from a point already
chosen. Click a square to toggle it. Drag **Paint** to select tiles or
**Erase** to remove them from the selection. Pan with the right button or
the **Pan** tool. **Clear** affects only the selection.

Blue plus signs show selections, purple dots indicate waiting tiles,
orange marks the running bake and green ticks indicate published tiles.
A circular arrow marks a selected replacement. An exclamation mark flags
a damaged file. Confirm replacement to rebake. History reopens the job at
its selection and the result links position the camera on a finished tile.
World jobs fetch city data for the selected region and publish only the
selected tiles. The world settings supply the grid edge. Use Point for the
five-step city and terrain workflow.

## Panel behaviour

- The bake panel (`?bake=1`), a page mode of its own like the folder list, drawn only when
  `GET /api/info` of the page's own server answers as `citybake serve` does; under another
  server `?bake=1` shows a message naming `citybake serve`, and with `?still=1` nothing of
  it is drawn. Under the bake server the folder list shows "Bake an area…" and a shown map
  the button "New area here" in its bottom-left corner (clear of the back button, the
  counters and the switches), which opens the panel with the camera's target as the point:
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
    openstreetmap.org in a new tab; the page sends nothing to another site. The area file
    takes it as `anchor = [longitude, latitude]`.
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
    server's description, so no setting is named in the viewer's code; the providers are
    edited as the TOML text of `terrain.toml` (a reader and writer of that subset). A
    refusal of the server goes on the field of each path it names, a row's on its table, and
    each rule is shown beside the fields it ties. The Node tests run on
    `testdata/viewer/settings.json`, the server's answer for the shipped files, which a
    Python test keeps equal to it (`tests/viewer_fixture.py` writes it again).
  - `basemap.js`: the base map (see [bake-server.md](bake-server.md#base-map)) on a 2D
    canvas in Web Mercator, drawn from Natural Earth's GeoJSON that the command line
    fetched once (`citybake fetch-basemap`): no map service sees the places looked at,
    GeoJSON needs no reader, and the 3D scene stays as it is. Every feature is projected
    once when loaded (`prepareKind`), each polygon or line part with its box; the files of
    1:50 million while the view is 2 000 km across or wider, those of 1:10 million below it,
    loaded the first time they are needed (`FINE_BELOW_M`); culling by boxes (`cull`); the
    point under a click (`pointAt`); places labelled by rank and then population
    (`keptLabels`), more of them the narrower the view (`rankLimit`: scale rank 1 above
    15 000 km across, up to rank 10 at 300 km or less), a label left out where it would
    cover one kept already or leave the canvas. Drawn over it: the
    area's outline, its tiles' squares and its fetch region as the server's check gives
    them in degrees (asked 300 ms after the last change of the area or the settings, so the
    page never computes tiles), the boxes of the other areas, and the point. three.js is
    not used for it.
  The panel holds the area (choose, point, outline, save or copy), the run (the steps, all
  five by default and in the server's order, the output folder, the check: tiles, chunks,
  the size warning, whether the newest fetch and terrain fetch cover the area with `force`
  offered beside the step, and the outputs a run would replace, which must be confirmed
  before the start; then the run's steps with their state, seconds and exit code, its log
  from the offset of the last answer once a second, a stop after a confirmation, the step a
  stopped run ended in, its commands ready to copy and a viewer link per output), the
  settings form with the presets (apply one, save the form as one, remove one) and the
  options of the five commands, and the earlier runs newest first. Without a base map it
  says so and offers a run of `fetch-basemap`. The state of the panel is kept in
  `window.viewerState.panel` (area, check, run, request, base map view and its times) and
  the page is marked `panel` once drawn.
