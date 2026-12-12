# Tasks

## 1. Branch and the files before

- [x] 1.1 Create `change/44-no-tile-index` from `main`; check that `git log -1` shows the
  tip of `main` and `git status` lists nothing but uncommitted OpenSpec changes.
- [x] 1.2 Before touching code, bake the point sets of the five test areas and Kobe with
  their terrain and the grid test strips, and move them to
  `data/baked-before/44-no-tile-index/`; verify that every set and strip is there.

## 2. City tiles without an index

- [x] 2.1 Write and check `set.json` in place of `index.json` in the city bake, point and
  grid: removed before a point set's files move and written after them, refused before any
  raw row when the tile edge or unit disagrees or when strips hold tiles without it; a grid
  bake from another release, settings or tool version replaces the tiles it bakes. Verify with the tile bake
  tests, changed to read the folder, and a new test that no `index.json` is written.
- [x] 2.2 Find tiles by their files in every other reader of the index (the seam and
  conformance checks of the tests among them); verify that no source or test file reads
  `index.json`, by a search.
- [x] 2.3 Write the grid's one `NOTICE.txt` from `set.json`, reading no tile; verify with
  tests that two bake orders give the same bytes and that a new dataset joins the notice.
- [x] 2.4 Update `docs/bake.md`, `docs/data-layout.md`, `docs/reports.md`,
  `docs/packages.md` and `DATA-LICENSE.md` for the city tiles; verify by a search that they
  describe no index.

## 3. Terrain tiles and the joins

- [x] 3.1 Give the terrain bake the terrain part of `set.json` and the grid's
  `terrain.NOTICE.txt`; verify with the terrain bake and terrain seam tests, among them a
  neighbour area baked later.
- [x] 3.2 Let both joins find tiles as the specs say (point: the folder; grid: the area's
  outline); verify with the join tests, a missing grid tile and a set without a city part
  refused.
- [x] 3.3 Update `docs/join.md` and `docs/terrain.md`; verify as in 2.4.

## 4. Viewer, runs and tools

- [x] 4.1 Open sets by `set.json` and strips with `&strip=`, take tile names from the folder
  listing, check tiles by their headers, and show sets in the folder list; verify with the
  Node tests, changed to match, and by opening one point set and one strip from
  `citybake serve` and from `http.server`.
- [x] 4.2 Move the run records, the panel's output links, `viewer/tools/dump.mjs`,
  `viewer/tools/shoot.mjs`, `viewer/views.json` and `tools/find_views.py` to `set.json`;
  verify that a run from the panel ends with a link that draws.
- [x] 4.3 Update `docs/viewer.md`, `docs/viewer-drawing.md` and `docs/bake-server.md`.

## 5. Compare and look

- [x] 5.1 Bake both tile modes again and compare each with
  `tools/compare_bakes.py`: only `index.json`, `set.json` and the notices may differ; every
  tile, side file, terrain tile and joined file has the same SHA-256. Record the result.
- [x] 5.2 Record the measured size of `set.json` and of each set folder of the five test
  areas, beside the figures of the proposal.
- [x] 5.3 Shoot every view on the sets, with and without terrain, compare with the shots of
  the files before, open every picture, and write one row per view in `acceptance.md`
  against the `visual-acceptance` spec, naming every view not taken.

## 6. Verification

- [x] 6.1 Run the five checks named in `AGENTS.md`; all exit 0.
- [x] 6.2 List in the change what was not tested.
