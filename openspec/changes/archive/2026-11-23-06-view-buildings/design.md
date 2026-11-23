# Design

## Context

See proposal.md for why. Change 04 left `viewer/reader.js`, its Node dump tool and
`fzstd` in `viewer/vendor/`; change 05 left baked building layers for five areas. Node
24.14 is on the machine; so is Microsoft Edge, as on every Windows 11 installation. The
viewer is minimal by the owner's decision and is thrown away when a game comes; it must
not grow beyond loading, showing and moving.

## Goals / Non-Goals

**Goals:**
- A page that draws the building layer correctly and fast enough to move around Tokyo.
- Screenshots that a program can take, the same twice, so that pictures can be compared
  across changes.
- Written, repeatable rules for judging a picture.

**Non-Goals:**
- Styling, labels, picking, search, levels of detail, streaming.
- Running in browsers other than current Chromium-based ones and Firefox.

## Decisions

### three.js 0.187 copied, not installed

`three.module.js` and `examples/jsm/controls/MapControls.js` from the npm package
`three@0.187.0`, with its licence and a `source.json`, into `viewer/vendor/three/`. An
import map in `index.html` points `three` at the copy. No bundler. Read on npm on
2026-11-23: version 0.187.0, MIT.

### Meshes built in the page

For each block: walls as quads per ring edge from lower height to height; roofs as flat
polygons triangulated with three.js's built-in earcut (`ShapeUtils.triangulateShape`),
holes included. One indexed `BufferGeometry` per block, no normals; the material shades
each face flat from screen-space derivatives. Coordinates stay in the file's local grid
(x east, y north, converted to metres; three.js y up), so precision is fine for 10 km.

### Colours

Default: one neutral colour for buildings, lighter for higher roofs. `?colour=height-source`
uses four distinct colours, one per height source, with a legend; this is what makes the
fallback heights visible in a screenshot.

### Controls

`MapControls` for pan, zoom and tilt. Keys W, A, S, D move on the ground plane, Q and E
move down and up; the speed is proportional to the camera's height. No pointer lock.

### Addressable state and the ready mark

URL parameters as in the spec. `?cam=lon,lat,distance,heading,tilt`. The ready mark is
`document.documentElement.dataset.state`, `loading` → `ready` or `failed`, plus
`window.viewerState` with the error message and the counters, set after the first
`requestAnimationFrame` that rendered the built meshes.

### Named views from the data

For each landmark of the area checklists, a DuckDB query over the fetched raw files finds
the feature by its primary name and gives its Overture id and the centre of its bounding
box. `views.json` records name, id, target, distance, heading and tilt. Landmarks
(proposed; a missing one is replaced by the nearest named feature of the same kind and
the replacement is recorded):
- Bangkok: Memorial Bridge, Phra Pok Klao Bridge, Rama VIII Bridge, the elevated rail on
  Sukhumvit Road, an expressway interchange, Khlong Saen Saep, Rattanakosin's old town.
- Tokyo: the Imperial Palace moats, Tokyo Station, the Shuto expressway near Nihonbashi,
  Marunouchi, a dense residential district inside the box.
- Osaka: Nakanoshima, Osaka Castle, Dotonbori, the western waterfront in the box.
- Kamikōchi: Kappa Bridge, Taisho Pond, a trail through forest, a mountain stream.
- Boston: the Financial District, Boston Common with the Public Garden, the Charles River
  with a bridge, Back Bay.

### The screenshot tool

`viewer/tools/shoot.mjs`, Node only, no packages. It finds the browser from `--browser`,
the `CITYMAP_BROWSER` variable, or known install paths of Edge and Chrome; starts it with
`--headless=new`, a temporary profile and a remote-debugging port; talks to it over the
DevTools protocol with Node's built-in `WebSocket` and `fetch`; sets the viewport with
`Emulation.setDeviceMetricsOverride`; navigates; polls the ready mark; takes
`Page.captureScreenshot`. Console errors come from `Runtime.consoleAPICalled` and
`Runtime.exceptionThrown`. If WebGL is unavailable without a window, it retries with the
software renderer (`--use-angle=swiftshader --enable-unsafe-swiftshader`) and records
which renderer was used; screenshots are compared only between runs with the same
renderer.

### Image checks without a library

A small PNG decoder (zlib from Node, the five row filters, 8-bit RGBA, no interlace — what
the browser writes) gives pixels. Blank: fewer than 64 distinct colours or one colour over
95 %. Credit strip: the bottom 40 pixels have more than 1 % non-background pixels.
Repeat: two shots, reload in between, compared pixel by pixel. Regression: pixel diff
count against an accepted image.
Alternative: Pillow or Playwright, rejected: Pillow's licence (HPND) is not on the allowed
list, and Playwright downloads browsers.

### Where screenshots go

`data/screens/<change>-<run>/`, kept out of git, with `shots.json`. The record in the
change folder names each file and its SHA-256.

## Risks / Trade-offs

- [Headless WebGL behaves differently from a window] → the renderer is recorded; if
  pictures differ from a windowed browser, the reviewer also opens the view in a normal
  browser window and notes it.
- [Tokyo is too heavy to draw smoothly] → counters show it; the first answer is fewer
  draw calls by merging blocks, then loading part of the map.
- [Landmark names differ in the data] → the query searches common names and aliases; a
  replacement is recorded with its reason.
- [The reviewer misses a fault] → every view gets a verdict per check, and regression
  images catch later changes to accepted pictures.
