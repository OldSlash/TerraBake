# Proposal: 38 bake panel

## Why

Change 37 gives the bake a local server with an API, but nothing uses it yet: a new area is
still a TOML file written by hand, and the settings, presets and runs are reachable only by
a program. The viewer is where the result is looked at, so it is where a run should be
started, followed and opened.

Problems it solves:

1. **A point is typed into a file in the wrong order easily.** Area files hold
   `anchor = [longitude, latitude]`, while map sites copy "latitude, longitude". For Boston
   both `42.36, -71.06` and `-71.06, 42.36` are valid pairs, so no check catches the swap.
2. **There is nothing to pick a point on.** The viewer draws only what has been baked;
   outside the baked areas it has no map at all.
3. **Every setting means editing a TOML file**, and nothing shows which values differ from
   the shipped ones or which rule a refused value breaks.
4. **A run cannot be started, followed, stopped or opened from the page.**

## What Changes

1. **A coarse base map, fetched once.** `citybake fetch-basemap` downloads Natural Earth's
   vector map of the world (land, lakes, rivers, country borders, populated places, at two
   scales, about 35 MB as GeoJSON) at a pinned version into `data/basemap/`, with a manifest.
   Natural Earth is in the public domain. The map is never committed. The server can run the
   fetch too.
2. **A bake panel in the viewer**, shown only when the page is served by `citybake serve`:
   - **The area.** A point by latitude and longitude in two labelled fields, by pasting
     coordinates or a map link (decimal pairs in the order map sites copy them, degrees with
     minutes and seconds, links of openstreetmap.org and Google Maps, `geo:`), by a click
     on the base map, or from the camera's target of an open map ("new area here"). The
     outline as a rectangle around the point (10 × 10 km by default), a box, or a polygon
     (pasted as GeoJSON or clicked on the base map). The parsed point is shown back with a
     link that opens it on openstreetmap.org in a new tab. The area's outline, tiles and
     fetch region, and the other areas, are drawn on the base map.
   - **The settings.** A form built from the description of 37: every key of the three
     settings files and every option of the five commands, grouped as the files group
     them, with units and bounds, changed values marked, each resettable, keys that may be
     left out shown as such, and the checks' messages on the fields they name.
   - **Presets.** Choose one, save the current changes as one, remove one.
   - **The run.** The steps (all five by default), the output folder, a check that shows
     tiles, chunks, the size warning, whether the fetches cover the area and which outputs
     would be replaced, which must be confirmed. Then start, follow the steps and the log,
     stop, and open each output in the viewer. Earlier runs are listed with their records.
3. **Addresses.** The panel, an area, a point and a run each have an address
   (`?bake=1`, `&area=`, `&anchor=`, `&run=`), so back, reload and new tabs work.
4. **Screenshots stay as they are.** With `?still=1`, or when the page is served by
   `http.server`, nothing of the panel is drawn.

No format change; no bake setting changes.

## Capabilities

### New Capabilities

- `basemap`: the coarse base map: what is fetched, from where, at which version, where it
  is kept, and its manifest.
- `bake-panel`: the viewer's panel: when it is shown, the area and point input, the base
  map drawing, the settings form, presets, the check, the run and its record, and its
  addresses.

### Modified Capabilities

- `viewer`: the button that opens the panel on the folder list and the "new area here"
  button on a map, neither drawn in screenshots.

## Impact

- Code: new viewer modules for the panel, the point parser, the form model and the base map
  (pure functions tested under Node, and the page's part in `main.js` and `index.html`);
  `viewer/projection.js` gains the inverse projection; `src/citybake_cli/` gains the
  base map fetch, its settings and its run step; a shipped `basemap.toml`; tests.
- Depends on change 37 being applied first.
- Dependencies: none added.
- Files: city and terrain files unchanged; `data/basemap/` written by the new command.
- Docs: `docs/ARCHITECTURE.md`.
- The branch: `change/38-bake-panel` from `lean-bake` after change 37 is merged, merged back
  into it.

## Out of scope

- Base map tiles from a network service, and any map finer than Natural Earth's.
- Drawing the area or the tiles of a planned run on the 3D map.
- Editing a run while it runs, two runs at once, resuming a stopped run.
- Comparing runs, the cost table of a format change, the five checks and the screenshot
  tools: a later change.
- A layout for phones.
- The Linux check, which stays postponed.
