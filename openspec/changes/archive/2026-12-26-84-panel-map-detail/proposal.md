# Proposal

## Why

The 2D map of the bake panel (`?bake=1`) is there to find a place and choose what to bake. Its last
finer level comes at 2 000 km across. Whoever zooms on sees the same outlines, only larger: at 20 km
over Tokyo the map is one name and a piece of the bay, at 5 km an empty sheet. No street, river bank or
district tells whether the point is in the right place.

Two things are wrong, both seen in the running panel:

- **There is nothing finer to draw.** The map knows Natural Earth at 1:50 million and 1:10 million. At
  200, 60, 20 and 5 km across it draws the same files and asks for none.
- **While the wheel turns the picture is not drawn anew.** In 3 s of steady turning towards Tokyo the
  geography was drawn once, and 331 of 361 frames showed an older picture, stretched. The finer picture
  comes only when the hand rests, for example to click, so it seems to be the click that brings it. A
  click itself loads no geography: it sends the check of the area and draws its outline and squares.

## What Changes

- Zoomed in below 1 000 km across, the panel's map shows roads, railways, water, parks and woods, borders
  and place names, and near the ground streets and buildings. The narrower the view, the more of them.
- The detail follows the view alone: the wheel, the zoom buttons, a drag, "Zoom to selection" and an
  address bring it alike, with or without a point, in **Point** and in **World grid**.
- It comes while the wheel is still turning, not only after it stops. What is there stays on the screen
  until the finer picture replaces it; the map is never blank.
- The detail is read from OpenFreeMap, a free public service of vector tiles made from OpenStreetMap,
  without a key. The page asks it for the squares in view, and the browser keeps them.
- **The service can tell which places are looked at**, which no service could before. It is asked for
  nothing above 1 000 km across, and `detail_tiles` in `viewer/settings.json` names another service or,
  empty, turns the detail off.
- Without the network the map works as it does today, on Natural Earth, and says nothing about it.
- The line at the bottom gets nothing new. Where it names Natural Earth today it names the source of the
  detail while detail is drawn, as the service and its data require.

Out of scope: the 3D map and its levels of detail; the bake, the fetch and every file format; the server
and its API; names of streets, house numbers, shops and other points on the 2D map; satellite pictures;
downloading the detail of a region for use without the network; a search for places by name; other colours
for the map as it is now.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bake-panel`: the map's detail follows the zoom down to streets and buildings and comes while zooming;
  where it is read from, how that is set and credited, and what happens without it.

## Impact

- `viewer/`: `basemap.js` (which source for which width, the drawing, the labels), `map-layer.js`,
  `map-raster.js` and `map-worker.js` (tiles beside the files, drawing during a zoom), `panel.js` and
  `panel.css` (the line at the bottom), `settings.json` with `folders.js` and `shell.js` that read it, three new
  modules (`vector-tile.js`, `map-tiles.js`, `tile-service.js`), a new tool that takes the pictures, and their tests.
- `tools/package-desktop.ps1` names the panel's modules it checks for.
- Documents: `docs/viewer-panel.md`, `docs/viewer.md`, `docs/bake-server.md`, `docs/testing.md`.
- No new dependency, no change of a version, no Rust code, no change of a baked file.
- Network: a view takes 35 KB to 3.9 MB the first time, less than 1.3 MB in 30 of 35 views measured over
  the five test areas.
