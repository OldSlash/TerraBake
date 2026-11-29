# Design: 38 bake panel

## Context

See `proposal.md` for why. What exists once change 37 is applied, and in the viewer today:

- `citybake serve` serves the repository as `http.server` does and answers under `/api/`:
  the settings description with the shipped values, area files, presets, a check of a run
  (with the outline, the tiles' squares and the fetch region in degrees, for a file or an
  area given inline), runs with their state, log from an offset, outputs and stop.
- The viewer is ES modules without a build step (`viewer/`), with pure modules tested under
  Node and the page's part in `main.js`. It has two page modes: the folder list (no
  `?file=`) and a map. `params.js` parses the address; `projection.js` holds the forward
  transverse Mercator on JavaScript's `Math`, used for `?cam=` only, tested within 1 mm of
  the bake's. `?still=1` hides everything that changes between shots.
- Natural Earth publishes its vector map as GeoJSON in its GitHub repository, tagged by
  version. Read on 2026-11-27 at the tag `v5.1.2`: `LICENSE.md` puts everything in the
  public domain and says no credit is needed; the files give `CRS84` (longitude, latitude);
  `ne_10m_populated_places_simple` holds `name`, `scalerank` and `pop_max` per place; the
  sizes the repository lists are 4.96 MB for the five files at 1:50 million and 29.7 MB at
  1:10 million (land 10.2, rivers 7.3, lakes 5.0, places 4.9, borders 2.3).

## Goals / Non-Goals

**Goals:** a point that cannot be swapped silently; every setting reachable without a TOML
file; a run started, followed, stopped and opened from the page; the viewer unchanged in
screenshots and under `http.server`.

**Non-Goals:** a precise map to place an area to the metre (the point fields and the check
link are for that); drawing a planned area in 3D; a second server or framework.

## Decisions

1. **Natural Earth's GeoJSON at a pinned tag, fetched by the command line.** The address
   template, version and file list are in a shipped `basemap.toml`, so another source or
   version is a setting. GeoJSON is read by the page with `JSON.parse` and by the fetch's
   checks with Python's `json`, so no reader is added. Read to decide: the repository's
   listing and licence above. Alternatives: Natural Earth's zipped shapefiles, which need a
   shapefile reader (a new dependency or our own); map tiles from a network service, which
   send every place looked at to that service and need its credit on the screen; the files
   in git, which the project's rule against committed map data forbids.

2. **Two scales.** The 1:50 million files while the view is wider than 2 000 km, the
   1:10 million files below it; the finer files are loaded the first time they are needed.
   Five files of 4.96 MB draw the world at once; the fine files add detail where a city is
   picked. The load time of the fine files is measured in the tasks; the 2 000 km threshold
   is a starting value.

3. **The base map on a 2D canvas in Web Mercator.** Projection, scale choice, culling by
   feature boxes and the hit test of a click are pure functions in a module of their own;
   every feature is projected once into Mercator units when loaded. Places are labelled by
   `scalerank` and population, a label left out where it would cover one already drawn.
   three.js is not used for it: the 3D scene stays as it is, and the canvas needs no GPU
   state.

4. **The panel is a page mode of its own**, `?bake=1`, as the folder list is, not an overlay
   on the 3D map. A map page only gains the "New area here" button, and every map is drawn
   by the same code as before. The DOM part is a module of its own; plain DOM, no framework,
   since the viewer has no build step and installs no package.

5. **The form is a model of three layers.** Per path: the shipped value (given or left out),
   the preset's change, the form's own change; the value shown is the last one present.
   From the model come the marks, the resets, the run's request (the preset's name, and the
   own changes and `unset` paths against the preset) and the preset to save (the preset's
   changes with the own ones on top). The model is a pure module tested under Node; the
   server's description gives every field, so no setting is named in the viewer's code.

6. **The point parser refuses rather than guesses.** A bare pair is latitude first, as map
   sites copy it; a first number outside −90 to 90 is refused with a message, never swapped.
   Hemisphere letters on both numbers decide which is which in any order. Links are read by
   their known parts only. Every point is shown back with hemisphere letters and a link to
   openstreetmap.org, opened by the user in a new tab; the page itself sends nothing there.

7. **The inverse projection in `projection.js`.** The camera's target in the file's metres
   back to degrees for "New area here", on JavaScript's `Math` beside the forward one, tested
   within 1 mm of the bake's inverse at the corners of Tokyo's box with fixed numbers, as the
   forward one is. Nothing of a file is converted with it.

8. **The drawing comes from the server.** The outline, tiles and fetch region are drawn
   from the check's answer in degrees, asked 300 ms after the last change of the point, the
   outline or a tile setting, so the page never computes tiles itself and cannot draw other
   tiles than the bake would bake.

9. **Polling.** The run's state and log are asked once a second while the run is on the
   screen, from the offset of the last answer.

10. **The base map fetch is the command line's.** `citybake_cli` gains `fetch-basemap` with
    the retries and User-Agent of the terrain fetch, a partial folder and a manifest; the
    runner of change 37 takes a run of this single step without an area. The page asks
    `/api/basemap` where the newest complete base map lies.

## Risks / Trade-offs

- [The fine files take long to parse in the browser] → measured in the tasks on this
  machine; they load only when the view is narrower than the threshold, and the threshold is
  a constant of the base map module that the measurement may move.
- [Natural Earth's borders are its authors' view] → the base map is for finding a place
  only; it is never baked, never in a city file, never in a screenshot of a map.
- [The repository's raw files move or go away] → the address template is in
  `basemap.toml`; the manifest records the SHA-256 of every file fetched.
- [Over a hundred fields] → grouped by file and table, tables folded, changed values marked
  and listed at the top of the form.
- [A click on the 1:10 million map is off by hundreds of metres] → the click sets the
  fields; the fields, the shown point and the check link are what a precise point is set
  and checked with.
