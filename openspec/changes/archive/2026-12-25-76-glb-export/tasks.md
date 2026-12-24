# Tasks

## 1. Branch and frame

- [x] 1.1 Create `change/76-glb-export` from `main` after the renaming to TerraBake is merged; check
  that `git log -1` shows the tip of `main` and `git status` lists nothing but uncommitted OpenSpec
  changes.
- [x] 1.2 Make the crate `glb/` with its lock file, the GLB writer and the program `terrabake-glb`,
  writing the ground plane alone. Verify with a test that reads the file back by its byte layout, and
  that the Khronos validator, fetched into `.tools/`, reports no error.
- [x] 1.3 Let the viewer open a GLB by a module of its own that is loaded only then: the vendored
  loader with its record and licence, the kind told by the file's first bytes, the broken file
  refused. Verify with `node --test "viewer/**/*.test.mjs"`, a picture of the ground plane, and that a
  page with a city file requests neither the module nor the loader.
  Note: the picture is that of the finished export, not of the ground plane alone.

## 2. Buildings and ground, and the sizes

- [x] 2.1 Put both ways of decision 10 behind one function and run them on all outlines of the five
  test areas. Verify by tests that squares, courts, several holes, repeated points, outlines that
  touch themselves and outlines without area give the right area or are counted as failed.
- [x] 2.2 Buildings: walls, roofs with holes, their colours and their feet on the terrain. Verify by a
  test on the golden files that every corner is within 1 mm of the city file, and by pictures of one
  view per area with the other layers hidden in both.
- [x] 2.3 The one ground surface: terrain mesh, land use, green, water and water lines, ground ribbons
  of roads and rail, flat structures, cut in the viewer's order. Verify by a test on made-up overlaps
  that the areas of the pieces add up to the ground and none overlaps another, and by pictures.
- [x] 2.4 Finish the comparison of 2.1 on the pieces of the cut ground and in the pictures; write the
  table of decision 10 into `acceptance.md`, choose by its rule and take the loser out. Verify that
  the manifest names `earcut` only if it won.
- [x] 2.5 Export the five areas on terrain and flat in the two forms of the design and gzipped; write
  bytes, times and peak memory into `acceptance.md` beside the files they are made from. Report them
  and the result of 2.4 to the owner, and settle the default form before group 3.

## 3. The other layers

- [x] 3.1 Decks, ramps, parapets, piers, trenches with their openings and portals. Verify by pictures
  of the views that hold them (viaducts, bridges, trenches) from both files.
  Note: 17 views, flat and on terrain; two on terrain are over 0.5 %, Tokyo `chidorigafuchi-portal` and
  Boston `financial-district`, both for a road in a cut that the viewer paints over the bank in front of it.
- [x] 3.2 Walls, cliffs, power lines and towers, the mapped trees, and the template trees on request.
  Verify by pictures, and by a test that the template trees stand where the viewer's rule puts them.
- [x] 3.3 Node names, counts, system and origin, credits and licences; the notices beside the file.
  Verify by a test that the counts equal the city file's layers less the reported reasons, and that
  the copyright text equals the two credit lines.
- [x] 3.4 The test that holds the library's tables of widths, heights and colours to the viewer's.
  Verify by changing one colour once and seeing it fail.

## 4. The library

- [x] 4.1 The C interface with its header, cancellation and messages, and the C# wrapper. Verify with
  tests that start, cancel and release exports, hand in a terrain of another area, a cut-off file and
  an input whose result would exceed 4 GiB, and with a C# program that turns bytes into bytes with
  this library alone.
  Note: the refusal of 4 GiB is tested with the limit lowered to 1 000 bytes.
- [x] 4.2 Threads: verify by a test that one and eight threads give the same SHA-256.
- [x] 4.3 Stage the library, header, wrapper, program and notices as a package of its own; add its
  crates to the licence check. Verify that the package runs from a folder without the repository.

## 5. The viewer and the pictures

- [x] 5.1 Named views, camera and layer switches on a GLB; other looks not offered. Verify by tests of
  the parts that need no browser and by one picture per area.
- [x] 5.2 Let the screenshot tool take both files of an area and give the share of pixels that differ
  by more than 16. Verify with its tests on small pictures made in memory.
- [x] 5.3 Take every named view of the five areas from both files, on terrain and flat; open every
  picture, and write one row per view with its share into `acceptance.md`. Verify the limit of the
  spec.
  Note: the files are held to the limit as they are (`&asis=1` in both): 101 of 104 within 0.5 %, and 48 of
  the 52 on terrain once the viewer joins the roads (5.6). As people see them, where the viewer draws small
  things otherwise from afar, 69 of 104.
- [x] 5.4 Draw the GLB of the five areas on a page outside git with three.js's own loader and the
  file's own materials, nothing of the viewer; look at the overview and one near view of each. Verify
  that they are complete and show no stripes.

- [x] 5.5 GLBs in the folder list, on the card of their city file or with one of their own, and the way from
  a GLB to its city file. Verify with tests and in the browser.
- [x] 5.7 The files it was made from in the GLB, and the map drawn from them in every look, on the page and in the
  desktop client, which reads only the part it needs. Verify with tests and in the client's own window.
- [x] 5.8 Roads that meet: the viewer's joints in the export (`meets.rs`, `joints.rs`, `judge.rs`, `breaks.rs`,
  `road_room.rs`). Verify every decision and every cut against the viewer's modules on made-up towns and the five areas,
  flat and on terrain, and the pictures of the 52 views.
- [x] 5.6 Files of this computer chosen on the list or dropped onto the page, on the list and on an open map: a city
  file with its terrain, or a GLB (`files.js`). Verify with tests and in the browser, and the GLBs against the
  viewer that joins the roads.

## 6. Documents and verification

- [x] 6.1 Write `docs/glb.md` (what the file holds, its size, the options, the interface, the licence)
  and bring the documents the proposal names up to date. Verify that every command in it runs as
  written.
- [x] 6.2 Run once, when the code is final, the checks `AGENTS.md` names that cover what was touched,
  and the tests of `glb/` by its own manifest; all exit 0.
- [x] 6.3 List in `acceptance.md` what was not tested: at least every program and engine but three.js,
  tiles of the grid, areas above 10 x 10 km, and Linux (postponed by the project's rules).

## Workflow follow-up

- Report to the owner: the comparison of 2.4, the sizes of 2.5, the pictures of 5.3, and what the
  viewer gained in code and in bytes.
