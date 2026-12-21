# Proposal

## Why

Before the owner merges `feature/python-to-rust` into `main` and hands an interim release on,
its three packages (the baker, the reader and the desktop client) must be staged from one
tree and checked as a user receives them. The changes that removed Python and GEOS left this
undone; their lists of what was not tested name:

- `58-remove-python`: the reader's own tests, the reader's and the desktop packages, the
  managed C# programs (`native/tests/*.cs`) after the program was renamed, and the documents'
  commands on fetched data.
- `60-rust-geometry`: the world planner choosing cells by boxes, by countries and by the
  default rule (the GeoJSON reading, the land and mask cells, the bare-land overlay) since
  GEOS left; the inspection of Bangkok, Boston, Osaka and Tokyo; the views with terrain, with
  markings, in the height-source colouring and on the tile sets; the comparison with earlier
  accepted images; a baker package staged before the last code fix, with the Node tests run on
  the build folder instead.

No check has yet shown that a staged package, not the build folder, bakes the test areas to
the accepted bytes.

## What Changes

- The three packages are staged from one tree, after `61-desktop-client-build`,
  `62-release-notices-and-docs` and `63-rust-parquet-writer`, into `releases/` as three ZIP
  archives with their SHA-256 in a file beside them; every library a packaged file loads is
  checked to be in its package or part of Windows.
- The suites that run a package run on the staged copies: the Node tests of the native
  program, the four managed C# programs, the reader alone in a folder of its own, and the
  desktop client's hidden check, a window opened by hand and one bake through it.
- The staged baker bakes the five test areas in both tile modes, with terrain, and its files
  are compared with the accepted bakes of `63-rust-parquet-writer`; the grid strips' seams are
  checked.
- The four inspections and the world plans made before GEOS left are made again by the staged
  program and compared.
- The six corner views are shot on the tile sets with terrain and looked at, since the
  geometry changed how pieces merge at tile borders; the other views and modes are not shot.
- `docs/interim-release.md` names the three archives, what each holds and where to start.

Out of scope: any change to the baker, the reader, the viewer or the client (a fault found
stops this change and gets a change of its own); merging into `main`, a tag and handing the
archives on, which the owner orders; a world run (plans only); a new fetch of the test areas
(their fetches are reused); signing the executables; a built Unity player; Linux, postponed
by the project's rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `project-checks`: a release's packages are staged from one tree and checked on the staged
  copies, on synthetic and on real data, before they are handed on.

## Impact

- `docs/interim-release.md`.
- `releases/` (ignored by git) holds the three archives and their digests; the checks' outputs
  go to `data/64/`; `data/baked/` is not overwritten unless the comparison shows a difference
  the owner accepts.
