# Tasks

## 1. Branch and the zoom that draws

- [x] 1.1 Create `change/84-panel-map-detail` from `main`; check that `git log -1` shows the tip of `main`
  and `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 `map-layer.js`: draw at a beat during a steady zoom instead of after it, and keep a finished
  picture that fits the present view better than the one before (design, decision 6). Verify with tests in
  `viewer/map-layer.test.mjs` with a made-up clock and engine: steady changes for 3 s finish at least five
  drawings, the last view is always drawn, one drawing runs at a time, an older picture never replaces a
  better one, and selection updates still draw no geography.

## 2. The tiles

- [x] 2.1 `viewer/vector-tile.js`: read a vector tile's wanted layers, attributes, points, lines and rings.
  Verify with `viewer/vector-tile.test.mjs` on tiles the test itself encodes: each kind of geometry, holes,
  negative steps, text of more than 127 bytes, a layer passed over, an empty tile, and tiles cut off or
  pointing outside themselves, which are refused.
- [x] 2.2 `basemap.js`: the tiles of a view with its margin (`DETAIL_BELOW_M`, the zoom of decision 4). Verify
  with tests at both sides of 1 000 km, at the narrowest view, at 180° of longitude and at the northern edge
  of the map.
- [x] 2.3 Fetch the TileJSON and the tiles from the page, give up those no longer needed, hand the bytes to
  the worker and keep the read tiles used last. Verify with tests against a made-up service: a late tile, a
  missing one, a damaged one, no network and its return, at most one attempt in 10 s, an edition that is
  gone. Measure the worker's memory after 20 views of Tokyo and Bangkok between 20 and 2.5 km and write it
  into `acceptance.md` with the count of tiles kept.
- [x] 2.4 `detail_tiles` in `viewer/settings.json`, read beside `default_dir`. Verify with tests: the shipped
  link, no key, no file, an empty text, `5`, and a text that is no link.

## 3. The picture

- [x] 3.1 Draw the tiles over the base map in the order of decision 4, square by square, in the worker and
  without one. Verify with tests on a recording canvas that a square with its tile shows none of the base map
  and a square without it shows the base map.
- [x] 3.2 Names from the tiles through the present choice of labels, each place once. Verify with tests that
  no two overlap and that a place named by both sources is written once.
- [x] 3.3 The line at the bottom: the credit from the TileJSON as text and links in the place of "Natural
  Earth" while tiles are drawn, nothing else new. Verify with tests that a script, an image and a `javascript:` link in a
  credit do not reach the page.
- [x] 3.4 Keep in the page's state the source drawn, the tiles asked for, drawn and failed, the count of
  finished drawings and whether the view has settled. Verify that task 4.1 reads them.
- [x] 3.5 Bring `docs/viewer-panel.md` (the sources by width, the beat, the modules, what the service is
  sent), `docs/viewer.md` (`detail_tiles`) and `docs/bake-server.md` (the base map is the part without a
  service) up to date, and name the new module in the check of `tools/package-desktop.ps1`. Verify that no
  document still says that no map service sees the places looked at.

## 4. In the browser

- [x] 4.1 A tool `viewer/tools/shoot-panel.mjs` beside the other picture tools: opens the panel under the bake
  server, zooms with real wheel events alone to given widths over a place, waits until the view has settled,
  and takes a picture with the page's state and its requests at each. Verify that it runs on the five test
  areas at 1 500, 500, 200, 60, 20, 5 and 2.5 km.
- [x] 4.2 Take these pictures at a pixel ratio of 1 and of 1.5, and at 20 and 5 km over Tokyo also with an area
  chosen and with the world grid switched on. Open every one and write a row for each into `acceptance.md`:
  the place can be recognised, more is shown than one step wider, no seam between squares, names readable,
  the area and the grid still the strongest things on the map.
- [x] 4.3 Check the scenarios of the spec with the same tool: a click at 5 km asks for no tile and leaves the
  geography as it was; no request leaves the machine at 1 000 km across or wider or with the detail off; the
  requests to the service hold numbers of squares alone, without a point, an area or cookies; 3 s of steady
  wheel give at least five drawings; without the network, and with its return, the map does what the spec
  says. Write the numbers into `acceptance.md` beside those of today: one drawing, and 331 of 361 frames
  stretched.
- [x] 4.4 Open the panel in the desktop client, zoom to 5 km over Tokyo and click. Verify that the detail is
  drawn there and that the click sets the point and asks for no tile.
  Note: the client refuses every new window, so the credit's links do nothing there.

## 5. Verification

- [x] 5.1 Run once, when the code is final, the checks `AGENTS.md` names for `viewer/`; they exit 0. No Rust
  check is due unless Rust code was touched.
- [x] 5.2 List in `acceptance.md` what was not tested: at least other browsers than the one the tools start, a
  telephone, a slow connection other than the made-up one, another service in the settings, and Linux.
