# Tasks

## 1. Branch

- [x] 1.1 After `26-tile-bake` is merged into `tile-map`, create the branch
  `change/27-tile-viewer` from the tip of `tile-map`; verify `git log -1` shows that merge
  and `git status` lists nothing changed besides the OpenSpec changes not yet committed.
- [x] 1.2 Read `openspec/specs/viewer`, `visual-acceptance`, `city-file-format`,
  `tile-grid`, `tile-bake` and `tile-join` as changes 23 to 26 left them, and reconcile
  this change's deltas with them: the MODIFIED "Terrain only on request", "Entries of the
  folder list" and "Back from a map to the list" copied again from the current text with
  all their scenarios; the names of change 24's `system`, `extent_m` and
  `viewer/projection.js`, of change 25's `tile` object, piece columns and cut codes, and of
  change 26's `index.json` fields, set and strip paths, `tile_grid` and join rule as
  applied; check the design against `28-terrain-tiles` as it then stands; verify
  `openspec validate 27-tile-viewer --strict --no-interactive` passes.

## 2. Opening a set

- [x] 2.1 Write `viewer/tiles.js` (pure functions, no browser API): read and check the
  fields of an index the viewer uses, resolve each tile's link against the index's link,
  choose the tiles (whole within `?window=`, otherwise those whose centres lie within half
  the window of a target), and the scene origin; verify with `node --test` in a new
  `viewer/tiles.test.mjs` "Test area loaded whole", "Smaller window", "Set and joined file
  share it", that a synthetic index of 100 × 100 tiles gives at most 121 tiles for any
  target, and "Moving east" on that index.
- [x] 2.2 In `viewer/params.js` take an `index.json` in `?file=` as a set, parse
  `?window=` and `?tiles=`, and refuse `?terrain` with a set; verify with `node --test` in
  `viewer/params.test.mjs` the defaults, the refusal of `?window=0`, `-5` and `abc`, and
  "Terrain asked for on a tile set".
- [x] 2.3 In `viewer/main.js` open a set: read the index, fetch the chosen tiles, check
  each against the index (bytes, SHA-256, the `tile` object, `system`, `unit_m`) and fail
  naming the tile and field, refuse a dropped index, and offer no terrain switch for a set;
  verify with `node --test` "Tile changed after the bake" and "Tile of another set" on the
  check function with synthetic tiles, and in a browser "Tokyo's set opened", "Tile
  missing" (a tile renamed in a copy of the set in a temporary folder), "Index without city
  tiles" and "Dropped index", with no console error on Tokyo's set.
- [x] 2.4 Describe `viewer/tiles.js` and opening a set in the viewer part of
  `docs/ARCHITECTURE.md`, and the address `?file=…/index.json` with `&window=` among the
  viewer's commands in `AGENTS.md`; verify the docs name only files in git.

## 3. One layer per name

- [x] 3.1 In `viewer/tiles.js` merge the loaded tiles' layers into one layer per name in
  the reader's form, coordinates less the scene origin, with the cut codes of every part's
  first and last vertex; join the pieces of each `line_key` by `piece_start_dm` and cut
  codes as the design says; verify with `node --test` "Road across three tiles", "Bridge
  starting on a border", "Water line of two parts", a line that leaves the loaded tiles
  and comes back (two rows of one key), a closed wall ring cut into two pieces, heights at
  a code-1 joint, and "Shared border point".
- [x] 3.2 Put every merged layer into one order of its features' content (land use by kind
  first); verify with `node --test` "Same features in another order" for every layer and
  "Footway meeting steps", and that the land use tests still pass.
- [x] 3.3 In `viewer/segments.js` and `viewer/walls.js` read the parts' cut codes: no
  portal at a cut end without a tunnel span of that vertex alone, no wall end face at a
  cut end; verify with `node --test` "Trench at the edge of the loaded tiles", "Tunnel
  beginning on the border", "Wall cut by a border" and "Ribbon across a border", and that
  the segment and wall tests of earlier changes still pass.
- [x] 3.4 In `viewer/markings.js` lay dashes along the line's own vertices from its first
  vertex, parts in order, starting at `piece_start_dm` for a line that begins at a cut,
  with every offset line taking its dash ends at the same fractions; verify with
  `node --test` "Dashes across a tile border", "Piece without its neighbour" and "Width
  change along a road", and that the marking tests still pass after their dash positions
  are updated where a stretch does not start at its line's first vertex.
- [x] 3.5 In `viewer/mesh.js` group buildings by the 2 000 m square of the system's origin
  that holds their box centre; verify with `node --test` "Building past its tile" and
  "Same building meshes" on a synthetic set and its joined form.
- [x] 3.6 In `viewer/green.js` count tree cells from the system's origin given the scene
  origin, build the clearances from the merged layers, and sort trees by cell; verify with
  `node --test` "Forest across a border", "Road of the neighbouring tile", "Building
  reaching into a forest", a candidate exactly on a border placed once, and that change
  23's pinned candidates hold with a scene origin other than (0, 0).
- [x] 3.7 In `viewer/drape.js` build a file's ground and look up its heights with the scene
  origin; verify with `node --test` "Terrain under a moved origin" and that the drape tests
  still pass.
- [x] 3.8 Add `--merged` to `viewer/tools/dump.mjs` (a set's index or a file, printed as
  the viewer draws it: pieces joined, every layer in its order) and write
  `tests/test_viewer_sets.py` (marked `realdata`, skipped without baked sets) comparing,
  for every set in `data/baked/` with its joined file, the segment, water line and wall
  layers, buildings, road points and trees; verify "Same lines as the joined file" on all
  six sets and that the test fails on a copy of a set with one cut point moved.
- [x] 3.9 Describe the merge, the join of pieces, cut ends, dashes, the order of drawing,
  the building squares and trees across tiles in the viewer part of
  `docs/ARCHITECTURE.md`, with their decisions in its table; verify the docs name only
  files in git.

## 4. Drawing a set

- [x] 4.1 In `viewer/main.js` build every mesh from the merged layers, cover the loaded
  tiles with the ground plane, convert the camera through the index's `system` less the
  scene origin, take named views from the set folder's name, refuse `?view=` on a strip,
  and aim the default camera at the centre of the loaded tiles; verify with `node --test`
  "Named view on a set" and "View on a strip" on the camera function, and in a browser
  "Ground of Tokyo's set" and "Draw calls of a set" against Tokyo's joined file.
- [x] 4.2 Load a larger set in windows: choose the tiles around the target, fetch the
  missing ones, rebuild the merged layers and meshes with the new scene origin, move the
  camera by the change of origin, keep the old meshes until the new ones are drawn, drop
  the tiles outside, and give the window in `window.viewerState.tiles`; verify with
  `node --test` the choice of tiles for a moving target on the synthetic index of task
  2.1, and in a browser on the 100 × 100 km Bangkok set that panning 20 km east loads new
  tiles without a console error (figures in task 7.5).
- [x] 4.3 Build the credit of a set from the loaded tiles' attribution lines and show it
  with the index's SHA-256 and the number of tiles in the strip; give the index, its
  SHA-256 and the tiles in the page's state; verify with `node --test` "Two datasets" and
  "Credit after moving" on the credit function, and in a browser "State of Tokyo's set".
- [x] 4.4 Draw `?tiles=1` as one line mesh of the loaded tiles' borders (for a joined file,
  its tile grid over `extent_m`) after the markings; verify with `node --test` the lines
  of a synthetic set of 3 × 2 tiles (each shared border once), and in a browser "Borders of
  Tokyo's set" and "File without a tile grid".
- [x] 4.5 Describe drawing a set, windows, the credit and identity of a set and `?tiles=1`
  in the viewer part of `docs/ARCHITECTURE.md` and the address options in `AGENTS.md`;
  verify the docs name only files in git.

## 5. Folder list

- [x] 5.1 In `viewer/folders.js` and `viewer/main.js` read each subfolder's listing, list a
  subfolder with an `index.json` holding a city part as a tile set with its tiles and
  bytes, after a city file of the same name, and lead back from a set to the folder that
  holds it; verify with `node --test` in `viewer/folders.test.mjs` "Set beside its joined
  file", "Tokyo's set listed", "Strips listed", "Back from a tile set" and the folder list
  tests of change 22, and in a browser that `viewer/index.html` lists `../data/baked/` with
  the six sets and their joined files and opens Tokyo's set from its row.
- [x] 5.2 Describe sets in the folder list in the viewer part of `docs/ARCHITECTURE.md`;
  verify the docs name only files in git.

## 6. Screenshots and views

- [x] 6.1 Add `--set` and `--tiles` to `viewer/tools/shoot.mjs`: the area's `set` from
  `views.json`, the same picture names, `&tiles=1`, the index's link, SHA-256 and tiles
  loaded in `shots.json`, and with `--set` the counters box left out of `--compare` (its
  rectangle read from the page); verify with `node --test` in
  `viewer/tools/shoot.test.mjs` the plan and addresses of "Views of the sets" without a
  browser, and in `viewer/tools/png.test.mjs` a count of differing pixels that leaves out
  two rectangles.
- [x] 6.2 Add the corner views `seam-expressway` (Tokyo), `seam-river` and `seam-harbour`
  (Boston), `seam-river` (Bangkok, Osaka) and `seam-switchback` (Kamikōchi) to
  `tools/find_views.py` by the rule of the design, and each area's `set`; run it; verify
  "Corner views exist" in `tests/test_views.py`, "Landmark across a border" there marked
  `realdata`, and that `pytest tests/test_views.py` passes.
- [x] 6.3 Compute with the same corner function the corners nearest Omote-Rokko, Shin-Kobe
  and Kitano for Kobe (a local area) and write their `?cam=` addresses into this change's
  `acceptance.md`; verify each lies within 0.1 m of a corner of Kobe's 1 000 m tiles.
- [x] 6.4 Describe `--set`, `--tiles`, the comparison without the counters box and the
  corner views in the screenshots part of `docs/ARCHITECTURE.md`, and the commands and the
  `--compare` note in `AGENTS.md`; verify the docs name only files in git.

## 7. Pictures

- [x] 7.1 Serve the repository and shoot every view of the joined files: plain
  (`--all --run 27/joined`), with markings (`--markings --run 27/joined-markings`), in the
  height-source colouring (`--colour height-source --run 27/joined-height-source`) and with
  terrain (`--terrain --run 27/joined-terrain`), each with `--compare` against change 26's
  accepted images of the same kind (`data/screens/accepted/26/`, as its task 9.2 left
  them); open every picture, look at every view that differs, and record each difference
  and its cause (ties drawn in one order, dashes along the line) in `acceptance.md`.
- [x] 7.2 Shoot every view of the sets the same four ways but terrain, with `--set` and
  `--compare` against the runs of task 7.1 (`--set --run 27/set --compare
  data/screens/27/joined` and likewise); verify "Every view of a test area" and "Draw
  calls of a set" for every view; on any difference find the cause, fix it, and shoot
  again.
- [x] 7.3 Record per area in `acceptance.md` the set's tiles and bytes against the joined
  file, and per view the differing pixels, tiles loaded, draw calls, triangles, geometry
  bytes and time to the ready mark of the set and of the joined file; verify "Record
  complete".
- [x] 7.4 Shoot every view of the sets with `--set --tiles --run 27/set-tiles`; open every
  picture, the corner views at full size, and judge them against the general checks, the
  area's items and the seam items; verify one row per view in `acceptance.md`.
- [x] 7.5 Open the 100 × 100 km Bangkok set in a browser you can drive at the addresses of
  Bangkok's `overview` and `river-bridges` and at a place 30 km from the anchor; record per
  address the tiles held, draw calls, triangles, geometry bytes, the frame rate of the
  counters without `?still=1` with the camera still, and the time to load a new window when
  panned 20 km east; verify "Bangkok 100 × 100 km", "Moving east" and "Credit after
  moving", and judge the pictures against the seam items.
- [x] 7.6 Open Kobe's set and its joined file at the addresses of task 6.3, with and
  without `&tiles=1`; judge them against the seam items and compare the two by eye; record
  the addresses and verdicts in `acceptance.md` ("Local areas by address").
- [x] 7.7 Change nothing but what the pictures ask for, shoot again until every view passes
  or is a recorded known issue, and copy the accepted images of the joined files (plain,
  markings, height-source, terrain) to `data/screens/accepted/27/`; verify one image per
  view and kind.

## 8. Verification

- [x] 8.1 Run `ruff format --check`, `ruff check`, `pyright`, `pytest` and
  `node --test "viewer/**/*.test.mjs"`; verify all five exit 0 and record the results in
  `acceptance.md`.
- [x] 8.2 Check the picture yourself as `AGENTS.md` asks, on the final code: serve the
  repository, run `node viewer/tools/shoot.mjs --all` and `--all --set`, open every PNG and
  judge it against the general checks, the `visual-acceptance` items of its area and the
  seam items; verify `acceptance.md` has one row per view and names every view that could
  not be taken.
- [x] 8.3 List in `acceptance.md` what was not tested (at least: grid strips on real data,
  which no bake of change 26 leaves in `data/baked/`; sets of 500 m and 2 km tiles in the
  viewer; windows other than 10 km on real data; frame rates on other machines and other
  browsers than the one used; sets read from another server; a set copied under another
  folder name; T-junctions along borders, unless the data showed one; Linux; terrain under
  a set, which is change 28's; Kobe and the 100 km Bangkok set looked at by address only;
  Rust).

## Workflow follow-up

- The owner looks at the screenshots and the comparison of sets with joined files before
  the commit.
- When the owner says so: one commit on the branch with the code, the docs and this change
  archived, then `git merge --no-ff --log change/27-tile-viewer` into `tile-map`, not
  `main`.
