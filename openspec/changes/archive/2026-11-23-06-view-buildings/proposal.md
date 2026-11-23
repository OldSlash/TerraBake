# Proposal: 06 view buildings

## Why

Numbers and dumps show that a city file is consistent, not that the city looks right.
Faults such as floating buildings, filled courtyards, a shifted origin or flickering
surfaces are found only by looking. The project needs a minimal viewer that reads the
city file itself, and a repeatable way to look: fixed views of known landmarks,
screenshots taken by a program, and written rules for judging them. From this change on
every change that changes the picture is accepted by eye as well as by tests.

## What Changes

- The viewer in `viewer/`: one static page with three.js 0.187, copied into
  `viewer/vendor/three/` with its licence. It reads the city file with `reader.js`,
  builds the building meshes itself, and lets the user pan, zoom, tilt and fly with mouse
  and keyboard. Nothing else.
- On screen: the credit line and "Data: ODbL" with its link, the SHA-256 of the loaded
  file, frame rate, draw calls, triangles and uploaded geometry bytes; read errors shown
  on the page.
- Addressable state for checks without a person: `?file=`, `?view=` (a named view),
  `?cam=` (explicit camera), `?layers=` and `?colour=height-source`, and a ready mark set
  once the file is read and the first frame drawn.
- `viewer/views.json`: named views of every area, each centred on a landmark found by its
  name in the fetched data.
- `viewer/tools/shoot.mjs`: the screenshot tool. It drives an installed Chromium-based
  browser without a window, takes a PNG of every named view, runs three automatic image
  checks and records console errors and counters. No JavaScript package is installed.
- The visual acceptance rules as a capability: the general checks every view must pass,
  the items per area, how screenshots are compared, and how results are recorded.
- The first visual acceptance: all named views of the five areas, buildings only.

Out of scope: roads, water and green areas in the picture (changes 07 to 09); anything a
viewer would need beyond checking the result (picking, search, styles, levels of detail).

## Capabilities

### New Capabilities

- `viewer`: the minimal page that reads and draws a city file, its controls, what it
  shows on screen, and its addressable state.
- `visual-acceptance`: how a change is checked by eye: named views, the screenshot tool,
  the automatic image checks, the general checks, the items per area and the record.

### Modified Capabilities

- `project-checks`: the screenshot tool's own tests join the viewer tests (introduced by
  change 01, extended by change 04).

## Impact

- New code: `viewer/index.html`, `viewer/main.js`, `viewer/views.json`,
  `viewer/tools/shoot.mjs`, `viewer/vendor/three/`.
- New local output, kept out of git: `data/screens/`.
- Uses the browser already on the machine (Edge or Chrome); nothing is installed.
- Problems solved: no way to see a baked city; no repeatable, recorded way to judge one.
