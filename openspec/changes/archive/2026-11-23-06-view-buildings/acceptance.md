# Acceptance: 06 view buildings

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
NVIDIA GeForce RTX 5090 Laptop GPU, Python 3.14.4, Node 24.14), on the branch
`change/06-view-buildings`, made from `change/05-bake-buildings`, with Overture release
2026-11-18.0. Browser: Microsoft Edge 158.0.4370.33 without a window (`--headless=new`),
viewport 1600 × 1000 at scale 1. WebGL renderer in every shot: ANGLE (NVIDIA GeForce RTX
5090 Laptop GPU, Direct3D 11); the software-renderer retry was not needed.

## Checks (task 8.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 138 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations (now also over `tools/`) |
| `pytest` | 0 | 289 passed, none skipped (with the views test and the conformance check of the five baked areas) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 39 passed (reader, mesh, parameters, PNG checks, screenshot tool) |

## Bake and conformance (task 6.1)

All five areas baked again with this branch: the files are byte-identical to change 05's
(Tokyo `e8a57c73…49353`, Osaka `99b17897…d2988`, Bangkok `687657b4…1b688`, Boston
`46dbc4e9…0094f`, Kamikōchi `9b26aaf7…f0481`). The conformance check passed for all
five: the Python reader and the viewer's reader print the same canonical dump.

## Page checks (tasks 2.2 to 4.3)

- Damaged file: the golden `full.city.parquet` with one byte of row group 1 flipped shows
  "row group 1 (layer buildings, block 1): checksum mismatch" on the page, the mark is
  `failed`, and no canvas is created.
- Hash: the SHA-256 shown for `testdata/golden/buildings.city.parquet` and for
  `data/baked/tokyo.city.parquet` equals `sha256sum` of the file.
- Height-source colouring on the golden buildings file: the five buildings show the five
  colours of the legend (picture looked at), and a Node test checks each colour.
- Courtyard: a Node test on the golden building with a hole gives 24 triangles (16 wall,
  8 roof), a roof area of exactly ring minus hole, no roof triangle inside the hole, and
  eight inner wall triangles.
- Flicker: Tokyo looked at from 10 km (tilt 70°) and from 100 m (tilt 65°): no stripes
  or speckles where the ground meets the buildings.
- Moving: driven with real input events through DevTools on Tokyo's
  `marunouchi-towers` view: W, S, A, D moved the camera forward, back, left and right
  over the map; E rose 454 m in half a second from 688 m and Q came back down; a left
  drag panned, the wheel zoomed in, a right drag tilted and turned. Not checked by hand
  in a window.
- Unknown view: `?view=nowhere` on Tokyo shows "view "nowhere" not found; views of
  tokyo: overview, palace-moats, tokyo-station, shuto-expressway, marunouchi-towers,
  dense-houses" and the mark is `failed`.
- Views: every landmark of the checklists was found by its first candidate name; none
  was replaced. Bangkok's `river-bridges` is centred on Memorial Bridge; Phra Pok Klao
  Bridge, beside it, was not searched separately and is in the same frame.
- Screenshot tool: one Tokyo view shot twice with a navigation in between gave identical
  pixels; `--compare` against the same run reported 0 differing pixels and against a
  copy with 25 pixels altered reported 25.

## Visual review (tasks 6.2 to 6.5)

Two runs of every named view of every area, buildings only: default colouring in
`data/screens/06/buildings/` and `?colour=height-source` in
`data/screens/06/height-source/`. 28 views each, all passed the automatic checks (not
blank, credit strip filled, identical after a reload), no console error in either
`shots.json`; time from navigation to the ready mark 110 to 1 332 ms.

Every picture of the default run was looked at full size; the height-source run was
looked at on contact sheets (three columns, scaled to a third) to judge the colours.
Judged general checks: something drawn, credit and licence legible, the right file's
hash, no flicker, buildings standing right, plausible heights, holes open, clean box
edges, same picture twice, landmark in place, no errors. Not applicable yet: no seams
(no water or green), layers lining up (no roads), continuous ribbons (none), drawing
order (one flat layer, the ground). Plausible heights: the tallest building in each file
matches the tallest known building of the area (Tokyo 325.2 m, Bangkok 318.0 m, Osaka
300.0 m, Boston 240.8 m), and no needle above it was seen. Landmark in place is judged on
the landmark itself where it is a building, and otherwise on the place around the frame
centre, since roads, rail, water and green are not drawn yet.

One failure was found and fixed before this table: the first run aimed Bangkok's
`elevated-rail` at the bounding-box centre of a 7 km rail segment, 2.4 km from
Sukhumvit Road, and showed the box's edge. The view finder now aims a line at its point
nearest to the reference point (see "Views" in the architecture); every view was shot
and looked at again after that.

The accepted default-colour pictures are copied to `data/screens/accepted/06/` (28
images and their `shots.json`) for the regression of later changes.

| Area | View | Layers | Failed checks | Area items | Verdict | Screenshots (name, SHA-256 prefix) | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | buildings | none | nothing outside the box | pass | `bangkok-overview.png` b405d713443dce7a…; `bangkok-overview-height-source.png` 9a9002f00a9be7c7… | The river curve shows as the open band through the box; the dense centre and the taller core to the south-east are visible. |
| bangkok | river-bridges | buildings | none | n/a (bridges arrive with roads) | pass | `bangkok-river-bridges.png` 6e9ec78690393518…; `bangkok-river-bridges-height-source.png` f9748dda79a8e333… | The river runs across the middle with both banks built up; a few small structures stand in the water (piers). Centred on Memorial Bridge; Phra Pok Klao Bridge runs beside it and is in the same frame. |
| bangkok | rama8-bridge | buildings | none | n/a (bridge arrives with roads) | pass | `bangkok-rama8-bridge.png` 933ddba4371a90cf…; `bangkok-rama8-bridge-height-source.png` efb6994ef45513ba… | The river runs diagonally through the middle; low dense blocks on both banks. |
| bangkok | elevated-rail | buildings | none | n/a (rail arrives with roads) | pass | `bangkok-elevated-rail.png` c6c40b37f5ee1231…; `bangkok-elevated-rail-height-source.png` 309578fc2df25b19… | Towers at the Asok junction around the open road corridor. Aimed again after review: the first run aimed at the box centre of a 7 km rail segment, 2.4 km off Sukhumvit Road. |
| bangkok | expressway | buildings | none | n/a (expressway arrives with roads) | pass | `bangkok-expressway.png` 8135ab331fec89c0…; `bangkok-expressway-height-source.png` f89b446406bdc122… | Towers to the north, low blocks and the open ground of the park and port area to the south. |
| bangkok | canals | buildings | none | n/a (canal arrives with water) | pass | `bangkok-canals.png` ed3add0e6be732f1…; `bangkok-canals-height-source.png` d8d3f1416bed3aea… | Large blocks and towers along the line of the canal, which is an open gap for now. |
| bangkok | old-town | buildings | none | low dense buildings; fallback heights coloured red: met | pass | `bangkok-old-town.png` 488929385707996e…; `bangkok-old-town-height-source.png` bd7cc511c8409e54… | Sanam Luang open in the middle, courtyards of the palace and ministry blocks open; most buildings red (fallback) in the height-source colouring. |
| tokyo | overview | buildings | none | nothing outside the box | pass | `tokyo-overview.png` 6884331268050677…; `tokyo-overview-height-source.png` fa1424625583910e… | The palace grounds show as the large open block in the middle; towers of Marunouchi east of it. |
| tokyo | palace-moats | buildings | none | n/a (moats and green arrive later) | pass | `tokyo-palace-moats.png` f5335b14ec6f1278…; `tokyo-palace-moats-height-source.png` c9e4ed3e859b4e45… | Palace grounds with sparse low buildings in the middle; Marunouchi towers to the east. |
| tokyo | tokyo-station | buildings | none | n/a (rail arrives with roads) | pass | `tokyo-tokyo-station.png` d0c78d50446aeb86…; `tokyo-tokyo-station-height-source.png` ae1154a3e58a5e0d… | The long station building and the platform roofs in the middle, towers on both sides. |
| tokyo | shuto-expressway | buildings | none | n/a (expressway arrives with roads) | pass | `tokyo-shuto-expressway.png` 475034299b4d3842…; `tokyo-shuto-expressway-height-source.png` d3e3ea3d6dbee24b… | Towers to the west, smaller blocks to the east, the open band of the river and the expressway corridor. |
| tokyo | marunouchi-towers | buildings | none | towers of varied height: met | pass | `tokyo-marunouchi-towers.png` ac3efa764e2a93ca…; `tokyo-marunouchi-towers-height-source.png` 34a6d43ec3b01afa… | Towers of varied heights around the station; measured heights (blue) in the height-source colouring. |
| tokyo | dense-houses | buildings | none | small houses kept apart: met | pass | `tokyo-dense-houses.png` 5171988294556cf9…; `tokyo-dense-houses-height-source.png` be8711196fd66abe… | Rows of small houses in Tsukishima, each house separate; one tower beside them. |
| osaka | overview | buildings | none | nothing outside the box | pass | `osaka-overview.png` b5ec37502995e095…; `osaka-overview-height-source.png` 3665208505cee311… | The Yodo river to the north and the rivers around Nakanoshima are open bands; the castle park open. |
| osaka | nakanoshima | buildings | none | n/a (rivers and bridges arrive later) | pass | `osaka-nakanoshima.png` ba0f425d39fc701d…; `osaka-nakanoshima-height-source.png` 86e24a4115e87b7d… | The island between the two rivers runs across the middle third with its towers. |
| osaka | castle-moats | buildings | none | n/a (moats arrive with water) | pass | `osaka-castle-moats.png` 9c855fcf6d4f2fca…; `osaka-castle-moats-height-source.png` d448e42334a3d58a… | The castle park open with the keep near the middle and the arena to the north. |
| osaka | dotonbori | buildings | none | n/a (canal arrives with water) | pass | `osaka-dotonbori.png` 80426d7a0a57a84f…; `osaka-dotonbori-height-source.png` f6668ae7a8e10c23… | Dense Namba blocks on a regular street grid; the canal is an open gap for now. |
| osaka | west-waterfront | buildings | none | n/a (water arrives later) | pass | `osaka-west-waterfront.png` 6ee0b62a27cd0284…; `osaka-west-waterfront-height-source.png` 7c7151f88d6bf84f… | Looking west to the box edge, which is straight and clean; the river runs away from the camera. |
| kamikochi | overview | buildings | none | almost no buildings: met | pass | `kamikochi-overview.png` 2d34bf99ce2f6299…; `kamikochi-overview-height-source.png` 4f75d77eb4759205… | A flat plane with a few tiny buildings in the valley (62 in the file). |
| kamikochi | kappa-bridge | buildings | none | n/a (bridge and river arrive later) | pass | `kamikochi-kappa-bridge.png` 28f7c1fa87505776…; `kamikochi-kappa-bridge-height-source.png` 3cbc9683515e8982… | The hotels on both banks of the river near the bridge. |
| kamikochi | taisho-pond | buildings | none | n/a (pond arrives with water) | pass | `kamikochi-taisho-pond.png` f2da9fb970440b2c…; `kamikochi-taisho-pond-height-source.png` 5a11b68c997a5a92… | One small group of buildings by the pond. |
| kamikochi | forest-trails | buildings | none | n/a (trails and forest arrive later) | pass | `kamikochi-forest-trails.png` c6c81105f9a497a1…; `kamikochi-forest-trails-height-source.png` 0972eedb2bc27cc8… | Two small building groups; the rest is the ground plane. |
| kamikochi | streams | buildings | none | n/a (streams arrive with water) | pass | `kamikochi-streams.png` b554b1a0ef190891…; `kamikochi-streams-height-source.png` 145f409493cf5b58… | Only the ground plane: the data has no building in this part of the valley, which is right for the place. |
| boston | overview | buildings | none | nothing outside the box | pass | `boston-overview.png` b110d651944fcb5f…; `boston-overview-height-source.png` 74d38b2267d96621… | The Charles River and the harbour as open areas, the Common open, the towers of the centre. |
| boston | financial-district | buildings | none | varied measured heights: met | pass | `boston-financial-district.png` c9eee856d86800d9…; `boston-financial-district-height-source.png` 53bf9d93829f87b4… | Towers of clearly varied heights; nearly all measured (blue) in the height-source colouring. |
| boston | boston-common | buildings | none | n/a (green and pond arrive later) | pass | `boston-boston-common.png` 202ef300dbda7686…; `boston-boston-common-height-source.png` 72f7ae0f34a940aa… | The Common open in the middle; Back Bay rows to the left, downtown towers to the right. |
| boston | charles-river | buildings | none | n/a (river and bridges arrive later) | pass | `boston-charles-river.png` cfc3fcd02bd59e49…; `boston-charles-river-height-source.png` e55ba4828b5f7711… | The river open; the four towers of Longfellow Bridge stand in it as buildings from the ground. |
| boston | back-bay | buildings | none | rows with their gaps: met | pass | `boston-back-bay.png` 6a304ff67a6dec9a…; `boston-back-bay-height-source.png` 8850770963845b4a… | Long rows of attached houses with the gaps between rows and open courtyards. |

## Counters of the heaviest area (task 8.2)

Osaka, `overview` (the whole box), default colouring, in the same headless Edge: 274 575
buildings, 35 draw calls, 3 522 392 triangles, 103 332 330 bytes (98.5 MiB) of geometry
uploaded, ready 1 317 ms after navigation. The frame rate showed 120 in every one-second
sample, which is the headless browser's frame cap, not a measured limit. Tokyo's
overview: 31 draw calls, 2 876 820 triangles, 80.4 MiB, ready in 1 078 ms.

## Not tested (task 8.3)

- Linux; any browser other than Edge 158 (Chrome, Firefox, Safari).
- A windowed browser for every view: all pictures are headless; pan, zoom, tilt and the
  flight keys were driven with synthetic input events, not by hand.
- Other screen sizes and pixel ratios than 1600 × 1000 at scale 1.
- The software-renderer retry of the screenshot tool (WebGL was always available).
- The frame rate in a window, and on a weaker GPU or an integrated one.
- Dropping a file onto the page (only `?file=` was used).
- The regression mode on a later change's real pictures (only on altered copies).
- The landmark test with data from another release.
