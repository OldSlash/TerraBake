# Tasks

## 1. Base

- [x] 1.1 Create `change/108-glb-looks` from `change/107-editable-glb`, whose work the looks build on; from `main` when that is merged. Check `git log -1` and `git status`. Keep the state of the base's uncommitted files under `data/108-glb-looks/`, so that both changes can be told apart.
- [x] 1.2 Export the five areas in the present form, by default, `--small` and `--editable`, and keep the SHA-256 as the state before. Take the pictures of all named views of the five areas in the natural and the model look from the city files, as what the GLB is judged against.

## 2. Choice of the look

- [x] 2.1 Add the look to `Options`, the program, the C header with its flags, and the C# wrapper; refuse an unknown name and two looks at once; write the look into `asset.extras.terrabake` and the report.
- [x] 2.2 Let the writer hold texture coordinates, normals, textures, samplers and textured materials, for squares, separate objects and the small form. Test with the reader of the tests and the Khronos validator on golden files; the plain form keeps its bytes.
- [x] 2.3 Write `viewer/tools/glb-textures.mjs`, the textures in `glb/textures/` and the test that both agree.

## 3. Model look

- [x] 3.1 Carry over the palette for ground, land use, roads, decks, rail, water, walls and structures, compared with `model-paint.js` by a test.
- [x] 3.2 Houses: wall and roof colours, the ten cuts with their openings and ground floors, rims of the roofs; kind and colour of every house of the golden files as in the viewer.
- [x] 3.3 Tracks on the railways, shades of the terrain and rock, crowns of mapped trees and, with `--trees`, of forests.
- [x] 3.4 Look at every named view of Boston and Kamikōchi beside the viewer's model look; repair what differs in more than light, shadow and haze; then the other three areas.

## 4. Natural look

- [x] 4.1 Carry over the colours of roads, land use, faces and structures, compared with `natural.js` by a test.
- [x] 4.2 Houses: the seven types with their colours, fronts, ground floors, balconies, bases on slopes and roofs, as in the viewer for every house of the golden files.
- [x] 4.3 Lane lines, rails and sleepers, treads, slabs and parking bays, which end where they end in the viewer.
- [x] 4.4 Ground with grass, rock, loose rock and snow, woods, green, shores and water.
- [x] 4.5 Conifers and broadleaf trees with foliage, mapped ones and, with `--trees`, those of forests.
- [x] 4.6 Look at every named view of Boston and Kamikōchi beside the viewer's natural look; repair what differs in more than light, shadow and haze; then the other three areas.

## 5. Viewer

- [x] 5.1 Draw the shapes of a GLB with a look in the materials of the file under the light of that look; layer switches and named views go on working. A GLB without a look is drawn as before.

## 6. Verification

- [x] 6.1 Plain exports of the five areas against the state before: the same bytes. One and eight threads give the same bytes in both looks.
- [x] 6.2 Khronos validator on both looks of the five areas, on one editable, one small and one `--trees` file of each look: no error.
- [x] 6.3 Load one tile of each look in three.js with nothing but its own loader and light; move one house and change its colour in the editable form without changing its neighbour. Name every program that was not tried.
- [x] 6.4 Measure bytes and percent added to the GLB and to the set of the area, time and peak memory, for each look on the five areas, grouped and editable; write them into `docs/glb.md`.
- [x] 6.5 Bring `docs/glb.md`, `docs/packages.md`, `docs/testing.md`, `docs/viewer.md` and `glb/README.md` to the new state, with what a file cannot hold. Write `acceptance.md` with a row for every view of both looks and everything untested.
- [x] 6.6 Run the checks for the touched code once on the final state.
