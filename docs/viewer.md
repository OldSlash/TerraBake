# The viewer

A separate part in `viewer/` that imports nothing from the crates, has no build step and no
package installation, and runs from any static web server (`terrabake serve` at the
repository root, or any server without `/api/`): it is static files with vendored libraries and an import map
(`index.html` maps `three` to `vendor/three/three.module.js`), no bundler, so nothing is
installed or built. Libraries are copied into `viewer/vendor/` with their licence and a
`source.json` (name, version, source, integrity, changes): hyparquet 1.33.1 (Parquet),
fzstd 0.1.1 (zstd) and three.js 0.187.0 (drawing, with its `MapControls` and its
`GLTFLoader`), all MIT.

What is drawn (meshes, terrain, markings, the drawing order) is in
[viewer-drawing.md](viewer-drawing.md); the bake panel (`?bake=1`) is in
[viewer-panel.md](viewer-panel.md).

## Reader and tile sets

- `reader.js`: the viewer's own reader, an ES module that runs unchanged in a browser
  and under Node, written from the format spec; `tools/dump.mjs` prints the canonical
  dump with it, and with `--merged` what the viewer draws from a file or a set's
  `set.json` (a strip of the grid with `--strip <k>`; its layers merged as below,
  coordinates from the system's origin). What the bake has corrected (the header's `data_enhancement`, shown as `viewerState.enhanced`) lies in the column
  `spans`: of the roads as kinds of their own (`CORRECTED`), of the buildings and the trees, which have that column in such a file alone, as told at `correctedListError`
  ([what is drawn of them](viewer-drawing.md#roads-and-rail)). A file without them, of version 0 or 1, reads as one whose data stand; of a joined
  one or of a set of tiles (`data_enhancement` of its `set.json`) the page says so and names the command that enhances it (`showHint` of `main.js`, `#hint`), until it is closed; never with `?still=1`, nor of a single tile.
- `tiles.js`: tile sets, pure functions tested under Node.
  - Opening a set: `?file=…/set.json` opens a point set, with `&strip=<k>` one strip of the
    grid (whose one `set.json` serves every strip); a dropped `set.json` is refused, since
    the tiles are fetched from beside it. `set.json` holds the mode, the tile edge and unit,
    the point set's `system` and whether it has a city and a terrain part (`readSet`): one
    without a city part fails naming `terrabake bake`, and `?terrain=1` on one without a
    terrain part fails naming `terrabake bake-terrain`. The tiles
    are the `<i>_<j>.city.parquet` files of the tile folder, `tiles/` beside a point set's
    `set.json` and the strip's folder beside the grid's, as the folder's listing names
    them (`discoverTiles`), sorted by j then i; no other file of the folder is read to find
    them. A missing selected file is an error. A folder without any tiles
    fails naming `terrabake bake`. Each tile loaded is checked by its own header (`tileProblem`): its
    `tile` object (mode, edge, i and j from its file name, the strip from its folder), its
    `unit_m` and its `system`, which is the point set's from `set.json` and, for a strip,
    that of the first tile read, so all loaded tiles share one; any difference fails the
    page naming the tile and the field (`tileError`). A damaged tile fails at its row
    groups' CRC-32. There is no per-tile hash.
  - The window (`loadedWhole`, `chooseTiles`, `windowMoved`): a set whose tiles span no
    more than `?window=` metres (10 000 by default, `DEFAULT_WINDOW_M`; drawn light 6 000, `LIGHT_WINDOW_M`) east to west and
    south to north is loaded whole; a larger one is loaded around the camera's target (the
    tiles whose centres lie within half the window of it, at most 121 tiles of 1 km), and
    loaded again when the target has moved more than a quarter of the window: tiles held
    are kept, the new ones fetched, the layers merged and the meshes built anew, the camera
    moved by the change of origin, and the old picture removed only then. A set of which a part is loaded opens over the
    middle of what is loaded, not at its area's overview.
  - The bytes of the tiles (`letGo`, `refill` of `SetSource`): they leave the page once all looks are worked out, as a joined map's do. A
    switch that needs them reads them again and compares them (`markOf`); one baked anew meanwhile opens the set anew. A set wider than
    its window leaves them with the browser instead, as Blobs, so that a move reads only the tiles it has not; a tile it reads must be
    of the same bake as the others (`bakeOf`: release, settings, tool, version, enhancement), else the set is opened anew. A strip of the grid
    may hold tiles of several bakes, so there none is refused; and a tool that was changed without another version is not noticed by a move.
  - The scene origin (`sceneOrigin`, `fileOrigin`): a tile corner, (N·⌊(i₀ + i₁ + 1) / 2⌋,
    N·⌊(j₀ + j₁ + 1) / 2⌋) in units over the loaded tiles (over a joined file's tiles of
    its `extent_m`; a tile file's own tile; else the system's origin), taken off every
    vertex while the integers are merged, so the GPU never sees a strip's millions of
    metres and a point two tiles share takes the same position bit for bit; no mesh has a
    transform of its own.
  - The merge (`mergeLayers`, `joinPieces`, `mergeSpans`, `compareFeatures`): the loaded
    tiles' layers are merged into one layer per name in the reader's form, so a set takes
    the draw calls of one file. The pieces of one `line_key` are joined in order of
    `piece_start_dm` as the join of the bake joins them (a point the cut added dropped, a
    vertex on the border kept once, spans of one vertex at a joint dropped and equal spans
    merged, heights kept, parts rebuilt at their own ends; pieces of equal distance in the
    order that continues the row), with each part's cut codes at its first and last
    vertex. Every layer is put in one order of its features' content (vertices, parts,
    kind, columns), single files too, so that a set loaded whole and its joined file give
    the same buffers. The road graph's columns (`node_vertex`, `node`) are left out: the
    viewer draws nothing from them, and their node numbers are per file. Polygons stay in
    their pieces, which meet at shared border points.
  - The credit (`setCredit`): built from the loaded tiles' attribution lines (Overture
    once, then every other credit once in an order that keeps every line's order, credits
    no line orders following the tiles by j, then i) and kept with the link of `set.json`,
    its SHA-256 and the loaded tiles' i and j in `window.viewerState`.
  - Drawing a set as its joined file: at a cut end left after joining (its neighbouring
    piece not loaded) nothing is drawn as an end: no portal unless a span of that vertex
    alone says a tunnel begins there, no wall end face. Buildings are ordered by the
    2 000 m square of the system's origin that holds their box centre (`featuresBySquare`
    in `mesh.js`) and combined into one indexed mesh. Template trees are counted
    on the grid from the system's origin whatever the scene origin. They are
    placed in the order of their cells. Dashes are counted along the
    centre line from the line's first vertex, from its `piece_start_dm` when it begins at a
    cut end, every line beside it taking its dash ends at the same places.

## The page

- `index.html` and `main.js`: the page.
  - The folder list: without `?file=` it lists a folder of city files (`folders.js`): the
    folder link of `?dir=`, or `default_dir` of `settings.json`, shown in a field where
    another link can be typed (Enter sets `?dir=` to it as typed). The link is relative to
    the page or a full link to any server that lists the folder and lets other sites read
    it (`Access-Control-Allow-Origin`; a refusal and an unreachable server give the same
    error). The list holds an up link, the subfolders, and every map with its size (one
    `HEAD` request each) and a "with terrain" link when its terrain file lies beside it;
    every entry is a link to the page's own address for it (`?dir=…`, `?file=…`,
    `&terrain=1`), so the browser's back button and new tabs work. The list also reads each
    subfolder's `set.json`: a readable one of a point set with a city part is listed as a
    tile set, after a city file of the same name, linking to `?file=` with its link, and
    leads back to the folder that holds the set's folder; one that cannot be read leaves
    the subfolder listed as a folder. In a folder that holds the grid's `set.json`, every
    strip folder (a whole number as its name) is listed as a tile set linking with
    `&strip=`, and leads back to that folder. A set has a "with terrain" link when its
    `set.json` has a terrain part (a strip: and its folder holds terrain tiles). The page
    is marked `list` once the list is drawn. A GLB (`<area>.glb`) is a link on the card of the
    city file beside it, or has a card of its own.
  - Files of this computer (`files.js`): **Open a file…** on the list, or dropped onto the page wherever
    it stands: a city file, with its terrain file when the two come together, or a GLB. Beside a map
    other files are passed over; two maps, a terrain file alone or none is told, and the page stays as it is. On the
    list the map opens there. A map that is open is left for it: the files are laid into the browser's own
    store and the page is loaded anew, so that all it held goes. The address tells the look and `&terrain=1`,
    which without `?file=` means the terrain file that came with it (`OWN_TERRAIN` of `params.js`); loaded again, the
    page shows the list.
  - A map: the page loads the file named by `?file=` or dropped onto it, reads it with
    `reader.js`, and shows any read error on the page and in the console. It refuses a file
    without `system` and `extent_m`, draws a ground plane over the area's extent and the
    layers (see [viewer-drawing.md](viewer-drawing.md)). For a set the ground plane covers
    the rectangle of whole tiles holding the loaded tiles; `?cam=` and named views go
    through the set's `system`, less the scene origin; a point set takes the views of the
    area its folder is named after, and `?view=` on a strip is refused naming `cam`. With
    `?terrain=1` a set is drawn on its terrain tiles (see `drape.js`); `?terrain=<path>` is
    refused for a set.
  - A GLB: `?file=` names one, the list has it, or it is chosen or dropped. A GLB of the project's export
    ([glb.md](glb.md)) holds the city file and the terrain file it was made from, before all shapes, and the map is
    drawn from those: in the three looks, on its terrain (`&terrain=0` leaves it out), with everything a map has.
    `source.js` reads no more of the file than that (`readWithin`): it asks a server for the first megabyte and
    then for what is still missing, and leaves the rest where a server gives no parts.
  - The shapes of a GLB, as other programs see them (`glb.js`): `&shapes=1`, and by itself for a GLB without the
    files it was made from. Only then are `glb.js` and the loader of three.js in `vendor/three/` fetched. A GLB of
    the export is known by its `asset.extras.terrabake`. It is drawn in the plain look, or, where the file names a look (`style`), in the
    materials and textures of the file under a light of that look, without shadows, and offers no other: with the
    named views of its area and `?cam=`, with a switch for each layer it holds, and with `?layers=`, `?hide=` and
    `?trees=`. Its ground is one surface, so a layer of the ground that is switched off is painted as bare ground
    and not taken away. **All looks →** opens the map itself with the camera where it stands. A GLB of another
    origin is drawn as it is, seen from outside its box, without views and switches. One that is cut off or damaged
    fails the page with a message.
  - Back to the list: while a map is shown, the button "← Maps" in the top-left corner
    (the counters move to its right, on a narrow window under it) and the Escape key load the list of the folder the
    `?file=` link points into, in the link's form, or the page without parameters for a
    dropped file; no view option is carried. With `?still=1` the button is not drawn and
    nothing moves, so screenshots do not change.
  - The camera: a three.js perspective camera with a 45° field of view, moved with the
    mouse (`MapControls`: pan, zoom and tilt, the tilt stopped 0.02 rad above the horizon)
    and flown with W, A, S, D (forward, left, back, right) and Q, E (down, up). Without
    `?cam=` and without an overview view of the area it aims at the centre of the ground plane
    from 1.4 times its diagonal, heading 315° and tilted 45°. The near plane is a thousandth of the
    camera's distance to its target (at least 1 m) and the far plane lies where the fog is whole,
    or without fog twenty times that distance away (at least 50 km), set every frame.
  - The flight by keys (`Flight` in `smooth.js`, `keyboardFlight` in `main.js`): a second of it
    goes 0.9 (`FLIGHT_SHARE`) of the distance between the camera and the drawn ground in the
    middle of the picture (`Ground.distanceAlong`), and at least 80 m (`FLIGHT_SLOWEST_M`),
    however high the ground lies over the sea. Where the camera looks past the map, or stands
    under the ground, the distance is that to its target. Two keys at once go as fast as one,
    opposite keys stand still. The speed gathers and runs out within 0.31 s (a change of it by
    two thirds in 85 ms, as with the wheel), a turn back takes 0.37 s, and a change of direction
    bends. The distance is followed within about 0.3 s, and never so fast that the speed changes by
    more than a tenth from one frame to the next at 30 frames a second: a ridge under the view is
    no jolt. All goes by the time that has passed, a long frame in steps of a 120th of a second, so
    the way is the same at any frame rate. The run-out asks for its own frames, then none is drawn.
    A window that loses the keyboard, or is not seen any more, lets the keys go.
    The wheel (`Glide`) goes by the time from frame to frame as well, the drawing included.
  - No credit: the page draws no credit line, licence link or file hash, in any mode,
    because the viewer and its screenshots stay on this machine, where ODbL owes no notice;
    the credit is in every file's header and its notice, and the hash in
    `window.viewerState` and `shots.json`. The SHA-256 of the loaded city file is kept in
    `window.viewerState.sha256` for the tools.
  - The counters show the frame rate during motion, draw calls, triangles and
    the bytes of geometry uploaded. The viewer keeps the last frame on screen
    while idle. Camera movement, keyboard flight, visibility switches, new tiles,
    context restoration and resizing request another frame. The frame rate resets
    after a pause. See the [interaction measurements](reports/map-performance.md).
  - The viewer selects ranges within large meshes and instanced draws before
    rendering. `window.viewerState.trees` counts placed trees and
    `window.viewerState.treeInstances` counts submitted tree instances for the
    merged map. A group touching the edge may contain trees outside the view.
    A frame refreshing the shadow map also retains groups in the light's view.
    See the [rendering measurements](reports/viewer-visibility.md) and
    [Tokyo road and terrain comparison](reports/tokyo-roads-relief.md).
  - **Fog** is a slider from all the fog there may be, at its left end, to none. `?fog=<percent>` opens
    a map with so much of it: 100 (the default) as near as it comes, 50 twice as far off, 0 none
    (the default with `?asis=1`). It tells how many kilometres from the camera the fog is whole now;
    beyond that nothing is drawn. How near it comes is in [viewer-drawing.md](viewer-drawing.md#fog).
  - Warm sunlight and cool skylight follow the current view. **Shadows**
    (`?shadows=1`) adds a cached directional shadow map, off by default. Disabling
    it releases the render target. See the [Tokyo measurements](reports/tokyo-viewer-lighting.md).
  - **Fly over** starts an eight-second camera move. **Assemble tiles** is available
    on a flat set with several tiles loaded. It builds temporary meshes from the
    current window, moves them together over nine seconds and restores the merged
    map. This is a visual demonstration of the loaded tiles. It does not fetch or
    bake a tile during assembly. Navigation, Stop or Escape ends an active move.
    Another Escape returns to the list. Neither animation starts automatically.
    Still mode hides these controls.
    With `WEBGL_multi_draw`, compatible tile surfaces share submissions during
    assembly and instances share one draw per template. Other browsers draw
    the moving tile groups individually.
  - **Relief** (`?terrain=1&relief=1`) adds a sky gradient and colours mountains
    and vegetation by elevation and slope. It needs a terrain file. Snow and rock
    colours are illustrative. A single normal texture across the visible terrain
    smooths the slopes up to the tile edges. The viewer releases it and the sky
    texture when you turn Relief off. During Fly over the camera follows the
    terrain under the target and stays above the loaded ground.
  - **Water detail** (`?water=1`) adds view-dependent highlights on rivers,
    lakes and other water. The ripple pattern stays fixed to the map and needs
    no animation. Both visual effects default to off, independently of Shadows.
  - **Trees** is enabled by default on maps with vegetation. Turn it off
    (`?trees=0`) to skip placement and instanced drawing on forested maps.
    Existing trees are freed immediately. Turning the switch on builds them
    from the loaded polygons without reloading the tiles. The forest cover
    remains visible in both modes. See the [landscape measurements](reports/landscape-viewer.md).
  - `?tiles=1` draws the loaded tiles' borders (a joined file's tile grid over its
    extent), each shared border once (`borderLines`), as one line mesh over the flat layers
    without writing depth, 0.05 m above the plane, or with terrain 0.3 m above the ground
    in pieces of at most 20 m.

- `params.js`: the address of a view, parsed without browser APIs (`parseParams`).
  `?view=<name>` takes a named view of the file's area from `views.json`;
  `?cam=lon,lat,distance,heading,tilt` places the camera explicitly (target in degrees,
  distance in metres above 0, heading the direction the camera looks in degrees clockwise
  from north, tilt in degrees from straight down, 0 to 89); `view` and `cam` together are
  refused. `?layers=a,b` limits the layers drawn (`water` names both water layers, `green`
  the green areas); `?still=1` is the screenshot mode: it keeps changing numbers and the
  switches off the screen. An unknown view is an error that names the views that exist.
  `?dir=<folder link>` names the folder to list when no file is given. `?treestep=<metres>`
  sets the grid of the template trees (20 m by default); `treeGrid` turns it into the
  file's units and refuses a step that is not a whole number of them. `?terrainstep=`
  (20 m by default) must be a whole multiple of the terrain file's spacing
  (`checkTerrainStep`) and, on a set, divide the tile edge (`checkTileStep`). The other
  switches are `?colour=height-source`, `?hide=`, `?tunnels=1`, `?indoor=1`,
  `?markings=1`, `?window=` and `?asis=1`, which draws everything in its own size and colour
  however small it is in the picture: no road is widened, no small house left out.
  - The projection: the target of `?cam=` and of a named view is in degrees;
    `cameraPose` turns it into the map's metres with `projection.js` (`forwardOf`), a
    JavaScript copy of the bake's forward transverse Mercator on JavaScript's own `Math`
    (its tests hold it within 1 mm of the bake's projection at Tokyo's box corners); the
    inverse beside it (`inverseOf`), the bake's inverse series, turns the camera's target
    back into degrees for "New area here", held within 1 mm of the bake's inverse at the
    corners of Tokyo's box. Only a camera given in degrees is converted, and it reaches no
    file: no vertex of a file is converted, since a file holds coordinates ready to draw.
    `cameraPose` places the camera at the distance from the target along the heading and
    tilt; with terrain the target stands on the ground under it.

- `folders.js`: the folder list, pure functions tested under Node. A folder is read from
  the listing its server answers with (an HTML page with one link per entry, as
  `terrabake serve` and static file servers write it; `readListing`): the `href` of every `<a>`, decoded, counts when
  it names something directly inside the folder (no other `/`, no `?`, `#` or `:`, not
  starting with a dot); a trailing `/` makes a folder, `.city.parquet` a map, and
  `<name>.terrain.parquet` marks the map `<name>` as having terrain (a tile set whose
  `set.json` has a terrain part is marked the same way); a listed `set.json` and any
  terrain tile are noted for the set rows; everything else is left out, each name
  counts once, and folders and maps are sorted by name without regard to case. Links keep
  the folder link's form: a relative link (taken relative to the viewer page) gives
  relative links, a full one full links, so the viewer adds no host, port or path of its
  own. The parent (`parentLink`) drops the link's last segment, or adds `../` when it is
  `.` or `..`, and there is none at a server's root.
- `settings.json`: the viewer's settings, one JSON object. `default_dir` is the folder
  listed when neither `?file=` nor `?dir=` is given, `../data/baked/` as shipped (beside
  `viewer/`, where `terrabake bake` writes, under any host, port or path); a missing file
  or key means the same, a value that is not a non-empty string fails the page naming the
  file. `detail_tiles` is the link of the TileJSON of
  the vector tiles that the bake panel's 2D map takes its detail from
  ([viewer-panel.md](viewer-panel.md#panel-behaviour)), `https://tiles.openfreemap.org/planet` as
  shipped and without the key or the file; the tiles must be of the OpenMapTiles schema. An empty text
  turns the detail off, and with it every request of the panel to another site; any other value that is
  no `http` or `https` link fails the panel naming the file and the key.

- `language.js` and `words/`: the languages of the page.
  - Every text of the interface stands in `words/<code>.json` under a key, a value in braces (`{count}`), a text that
    depends on a number as an object by plural form (`one`, `few`, `many`, `other`, those that `Intl.PluralRules` has for
    the language). `words/languages.json` names the 25 languages in themselves, in the order they are offered. The modules
    hold keys: `say(key, values)` gives the text, `number` a number as the language writes it. English in this document
    is what `words/en.json` says.
  - The language of a page (`languageOf`): `?lang=<code>` in the address, else the one kept on this computer, else the
    first of the browser's languages that there is, else English. A code counts in any case of letters and by its first
    part (`de-AT` is `de`); `zh-Hant`, `zh-TW`, `zh-HK` and `zh-MO` are Traditional Chinese, any other `zh` Simplified.
    An unknown code gives English, never an error.
  - **A page that opens the viewer hands its language over with `&lang=`.** Then no button for the language is drawn and no
    kept choice is read or written; every link of the page carries `lang` on (`withLanguage`).
  - Without `lang` a globe stands in the bar of the list and of the bake panel and in the top-right corner of a map
    (`languageButton`), under it the browser's own list of the languages. `terrabake serve` and the desktop client keep the
    choice in `data/viewer.json` ([bake-server.md](bake-server.md)); under another server the browser's storage does. Over a map
    the words change and the map stays as it is; the list and the panel are loaded anew, the panel after a question when
    something in it is not saved or used yet.
  - `?still=1` is English unless `lang` is given, so that pictures are the same on every computer.
  - The head of `index.html` asks for the words beside the files of the map, and the map does not wait for them: the bake
    server answers one request after another. What is said before they are there keeps its key and is worded once they
    are (`worded`). Threads have no words; they hand their errors over the same way.
  - Errors: one a person can understand or mend is a text of its own (`Told`). A file that cannot be read says that it is
    damaged or no map, with the reader's reason in English under it; `window.viewerState.error` holds that reason alone.
  - To change a text, change it in every file of `words/`. To add a language, add its file and its line in
    `languages.json`. `language.test.mjs` fails, naming the language and the text, when one is missing, empty, has lost a
    value or lacks a plural form, when a module has words of its own, and when a setting of the bake
    (`testdata/viewer/settings.json`) or a refusal of the server (`testdata/viewer/refusals.json`) has no text. Whether the words
    fit is looked at by `tools/check-words.mjs` ([testing.md](testing.md#the-words-in-their-places)).

- The ready mark: `document.documentElement.dataset.state` (and `window.viewerState`)
  is `loading` until the file is read, the meshes are built and the first frame with
  them is drawn, then `ready`; on any error it is `failed`, with the message. The folder
  list sets it to `list` (and `window.viewerState.list` to the folder, its folders and
  its maps). `window.viewerState` also holds the counters, the WebGL renderer, the camera
  and the file's SHA-256. `window.viewerRig` gives the flight recorder
  ([testing.md](testing.md#flights)) the camera, the renderer and the function that draws a
  frame.
- `views.json`: the named views of every area, written by `terrabake-dev views` from the
  fetched data. Each area has an `overview` (aimed at the area's anchor from 1.25 times
  its diagonal, heading 315°, that is from the south-east, at a 45° tilt) and one view per
  landmark of its checklist. A landmark is found by its exact primary or English name
  among the candidates of its view, the match nearest to a reference point is taken, and
  the view records its name, type and Overture id. The camera target is the centre of the
  feature's bounding box when that centre lies inside the polygon, and otherwise the
  feature's point nearest to the reference point: a road or rail segment can run for
  kilometres, and its box centre can lie far from it (on Bangkok's elevated rail, 2.4 km
  from the line it belongs to).

## Screenshots and visual acceptance

`node viewer/tools/shoot.mjs` takes the pictures by which a change that alters what is
drawn is judged. It finds an installed Edge or Chrome (`--browser`, the environment
variable `TERRABAKE_BROWSER`, or the usual install paths), starts it without a window on a
temporary profile, and talks to it over the DevTools protocol with Node's own WebSocket
and fetch (`tools/cdp.mjs`); nothing is installed, so there is no browser-automation
package to install or licence-check. For each view it sets a viewport of 1600 × 1000 at
scale 1, opens the page with `?still=1`, waits for the ready mark (60 s by default,
`--timeout`), takes a PNG, and records console errors, the counters, the time to ready
and the WebGL renderer. If the page fails for lack of WebGL it starts the browser again
with the software renderer (SwiftShader). `tools/png.mjs` decodes the PNG itself with
Node's zlib and runs two checks: not blank (at least 64 colours and no colour on more
than 95 % of the pixels) and the same pixels after a reload. `--compare <folder>` also
counts the pixels that differ from accepted images of the same names over the whole
picture (nothing on it is left out, since the page draws no credit or hash); any
difference fails the view. `shots.json` records, per shot, the SHA-256 of the city file
the page read (from `window.viewerState`) and, with terrain, of the terrain file (on a
set, the terrain tiles loaded and their source keys): that, not text on the picture, ties
a picture to its file. Pictures go to `data/screens/<run>/` with a `shots.json`; the tool
exits with 1 when any view fails.

`--set` opens each view on the area's tile set (`set` in `viewer/views.json`) instead of
its joined file, under the same picture names, and records the link of its `set.json`, its
SHA-256 and the tiles loaded (with `--terrain`, the terrain tiles loaded); with `--compare` it leaves the counters box out (its rectangle read from the
page), since a set's polygon pieces take other numbers of triangles than its joined
file's polygons, and the draw calls are compared from `shots.json`. `--tiles` adds
`&tiles=1`.

`tools/compare-glb.mjs` holds a GLB to the city file it was made from: it takes a view from both
in the plain look at the same size and gives the share of the pixels that differ by more than 16 of
255 in a colour channel, without the box of the counters.

```powershell
node viewer/tools/compare-glb.mjs --glb data/glb/{area}.glb --terrain --area boston --view overview
node viewer/tools/compare-glb.mjs --glb data/glb/{area}.glb --terrain --all --asis --jobs 2
```

`{area}` stands for the area, `--terrain` for a GLB made with terrain (without it the city file is
drawn flat), `--layers` for some layers alone and `--trees` for a GLB with the template trees.
`--asis` opens both with `?asis=1` and so compares the two files. Without it the pictures are those
people see, and a view from afar differs in more than the limit: the viewer then widens thin roads
and leaves out small houses, which a file cannot. The two pictures of every view, one that shows where they differ, and a table go to
`data/screens/<run>/`; exit 1 when a view does not load or differs in more than `--limit` per cent
of the pixels (0.5 by default).

The views include one corner view per landmark that crosses a tile border
(`terrabake-dev views`: the landmark's crossings with the 1 km grid lines within 1.5 km of
a reference point, the one with most others within 250 m, aimed at the nearest tile corner
four of the area's tiles share, from 600 m at a tilt of 55°, heading 30°): Tokyo
`seam-expressway`, Boston `seam-river` and `seam-harbour`, Bangkok and Osaka `seam-river`,
Kamikōchi `seam-switchback`. Two terrain corner views aim at the tile corner nearest the
target of a named view, from 500 m at a tilt of 55°, heading 30°, so that four terrain
tiles meet in the middle of the frame: Kamikōchi `slope-corner` (from `slope-road`) and
Boston `hill-corner` (from `boston-common`).

The pictures are then looked at, each one, and judged against fifteen general checks
(something drawn, no text over the map besides the counters, the right file's hash in
the record, no flicker, no seams, buildings standing right, plausible heights, holes
open, clean box edges, layers lining up, continuous ribbons, drawing order, same picture
twice, landmark in place, no errors) and the items of its area. Each such change writes
`acceptance.md` in its change folder with one row per view. Pictures stay out of git;
accepted ones are kept in `data/screens/accepted/<change>/` and compared with when a later
change draws the same layers.
