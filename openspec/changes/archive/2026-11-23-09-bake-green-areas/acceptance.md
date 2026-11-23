# Acceptance: 09 bake green areas

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
NVIDIA GeForce RTX 5090 Laptop GPU, Python 3.14.4, Node 24.14), on the branch
`change/09-bake-green-areas`, made from `change/08-bake-water`, with Overture release
2026-11-18.0. Screenshots in Microsoft Edge 158.0.4370.33 without a window, 1600 × 1000
at scale 1, WebGL renderer ANGLE (NVIDIA GeForce RTX 5090 Laptop GPU, Direct3D 11).

Settings: forest from `land_cover` at its finer level (`min_zoom` 8), single trees off,
tree spacing 20 m, green tolerance 2.0 m.

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 157 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 387 passed, none skipped (with the tree rule compared against the viewer, the land cover credit on Kamikōchi, and the conformance check of the five baked files) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 65 passed |

## Green per area (task 6.2)

Green features read (park, grass and forest of the chosen source, land cover forest of
the coarser level, and single trees), polygons that went into the written features,
features written, dropped (coarser level / single tree / wrong geometry type / outside
the box), the area per kind after merging, forest over park or grass, rows of the three
types skipped as not green, and the trees the viewer draws over the whole box:

| Area | Read | Into written → written | Dropped | Park / grass / forest km² | Forest over lawn km² | Skipped | Trees drawn |
|---|---:|---|---|---|---:|---:|---:|
| Bangkok | 14 371 | 1 331 → 1 311 | 1 / 13 033 / 6 / 0 | 2.54 / 1.83 / 2.18 | 0.53 | 6 555 | 3 888 |
| Tokyo | 8 680 | 1 678 → 1 592 | 3 / 6 998 / 0 / 1 | 5.82 / 0.56 / 4.70 | 1.88 | 6 002 | 8 036 |
| Osaka | 8 489 | 1 990 → 1 975 | 2 / 6 496 / 0 / 1 | 5.24 / 0.59 / 1.18 | 0.80 | 5 039 | 2 096 |
| Kamikōchi | 27 | 25 → 28 | 2 / 0 / 0 / 0 | 0 / 0.17 / 88.01 | 0.06 | 793 | 218 205 |
| Boston | 15 731 | 2 920 → 2 873 | 1 / 12 808 / 1 / 1 | 5.56 / 2.48 / 7.74 | 1.70 | 4 207 | 12 107 |

Every report adds up (into written + dropped = read). No merge failed and no input
needed repair. Kamikōchi writes more features than went in: one land cover forest
polygon covering two pieces of the box was split. The ESA WorldCover credit is in the
attribution line and the notice of every area (all five have land cover forest). The
tree count is the viewer's (`window.viewerState.trees`), on the overview with every layer.
File sizes now: Bangkok 4 467 116, Tokyo 5 906 090, Osaka 6 653 507, Kamikōchi 241 422,
Boston 3 138 756 bytes; bakes 0.3 to 13.2 s.

## Conformance and regression (tasks 5.1, 5.2)

The conformance check passed for the six golden files and the five baked files. The new
golden file `green.city.parquet` holds a forest with a clearing, a park, a grass area,
two mapped trees and the tree spacing; both readers print its dump. The viewer and the
Python implementation of the tree rule give the same positions and sizes for 100 × 100
cells and the same trees in the golden forest; the clearing has none.

Regression above the credit strip: with `--layers buildings` against change 06, with
`buildings,segments` against 07 and with `buildings,segments,water` against 08, 0 pixels
differ in every one of the 28 views. Below it 6 379 to 41 976 pixels differ: the hash
and the credit line, which now carries ESA WorldCover.

## Visual review (tasks 5.3, 5.4)

All 28 views with every layer (`data/screens/09/all/`) passed the automatic checks with
no console error; time to ready 378 to 1 816 ms. Four views with the main green items
were looked at full size (and the Kamikōchi trails view at full size while building the
trees); the other 24 on contact sheets at half size. No view failed. The accepted
pictures are in `data/screens/accepted/09/`.

| Area | View | Layers | Failed checks | Area items | Verdict | Screenshot (name, SHA-256 prefix) | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | Lumphini Park green: met | pass | `bangkok-overview.png` fd09a45ba0fa18e0… | Lumphini and Benjakitti parks green in the centre; the river seamless. Looked at half size. |
| bangkok | river-bridges | all | none | river bridges (07, 08): met | pass | `bangkok-river-bridges.png` f9b7778544207e8e… | Small green areas along the banks. Looked at half size. |
| bangkok | rama8-bridge | all | none | one deck (07): met | pass | `bangkok-rama8-bridge.png` 577728ab2c7fb0e9… | A riverside park green under the bridge end. Looked at half size. |
| bangkok | elevated-rail | all | none | rail above the road (07): met | pass | `bangkok-elevated-rail.png` 96e995cb441f2697… | Few green areas among the towers. Looked at half size. |
| bangkok | expressway | all | none | stacked lanes not in frame (07) | known issue (owner) | `bangkok-expressway.png` 3d8da12859b87122… | Benjakitti Park green with its lake and islands; trees in its wooded part. Looked at half size. |
| bangkok | canals | all | none | canal continuous (08): met | pass | `bangkok-canals.png` a279cbba0b3094f3… | A park green beside the canal. Looked at half size. |
| bangkok | old-town | all | none | low buildings (06): met | pass | `bangkok-old-town.png` f58f6034845b74ba… | Sanam Luang and the parks green. Looked at half size. |
| tokyo | overview | all | none | palace grounds green: met | pass | `tokyo-overview.png` ac5f940e5d90c280… | The palace and the parks green; the bay seamless. Looked at half size. |
| tokyo | palace-moats | all | none | grounds and gardens green inside the moats: met | pass | `tokyo-palace-moats.png` d85ddb7513a71397… | Forest over the palace grounds with trees, the outer garden lawns green, islands and ponds open; no tree on water, paths or buildings. Looked at full size. |
| tokyo | tokyo-station | all | none | underground lines hidden (07): met | pass | `tokyo-tokyo-station.png` e71516195a20da71… | The palace forest with trees at the top. Looked at half size. |
| tokyo | shuto-expressway | all | none | expressway (07): met | pass | `tokyo-shuto-expressway.png` e5fdadc70e621375… | Small parks green. Looked at half size. |
| tokyo | marunouchi-towers | all | none | towers (06): met | pass | `tokyo-marunouchi-towers.png` 6a5d349910b9a00e… | The outer garden lawns and the palace forest beyond the towers. Looked at half size. |
| tokyo | dense-houses | all | none | small houses apart (06): met | pass | `tokyo-dense-houses.png` f48835389754984d… | Small green strips along the river. Looked at half size. |
| osaka | overview | all | none | castle park green: met | pass | `osaka-overview.png` fa7991392184ba4d… | The castle park and the riverside parks green. Looked at half size. |
| osaka | nakanoshima | all | none | island and bridges (08): met | pass | `osaka-nakanoshima.png` 55e84df5587e7d55… | The park at the island's east end green. Looked at half size. |
| osaka | castle-moats | all | none | castle park green around the keep: met | pass | `osaka-castle-moats.png` 29d21c5f3c43daf0… | The park green, forest with trees around the keep grounds between the moats, the lawns light green; no tree in the moats. Looked at full size. |
| osaka | dotonbori | all | none | canal (08): met | pass | `osaka-dotonbori.png` 2ef76e0ef8877aa1… | Hardly any green in Namba, as in the data. Looked at half size. |
| osaka | west-waterfront | all | none | water edge (08): met | pass | `osaka-west-waterfront.png` 5ce814b5bf30bd6c… | Small parks green. Looked at half size. |
| kamikochi | overview | all | none | forest over most of the box: met | pass | `kamikochi-overview.png` a925f490def1bd98… | Forest over most of the box, the open high ground and the riverbed without trees. Looked at full size. |
| kamikochi | kappa-bridge | all | none | trees in forest only: met | pass | `kamikochi-kappa-bridge.png` 53a6a2c036cb0914… | Trees on both banks, none on the river, the roads or the hotels. Looked at half size. |
| kamikochi | taisho-pond | all | none | pond (08): met | pass | `kamikochi-taisho-pond.png` a9a040f1a7fc2e40… | Forest down to the pond and the road, no tree on them. Looked at half size. |
| kamikochi | forest-trails | all | none | trees on both sides of the trail, none on it: met | pass | `kamikochi-forest-trails.png` 977bc721d2bf1070… | The nature trail runs clear through the forest; streams clear too. Looked at half size. |
| kamikochi | streams | all | none | streams (08): met | pass | `kamikochi-streams.png` 831801ee898cd30b… | Forest on the slopes, the streams clear. Looked at half size. |
| boston | overview | all | none | Common green: met | pass | `boston-overview.png` 8ffe0e9195d69325… | The Common, the Public Garden, the Esplanade and the parks green. Looked at half size. |
| boston | financial-district | all | none | heights (06): met | pass | `boston-financial-district.png` 7416458263dad669… | The Greenway green along the expressway. Looked at half size. |
| boston | boston-common | all | none | Common and Public Garden green, pond as water: met | pass | `boston-boston-common.png` 1173792a6ac99cec… | Both green as lawns, the pond and the lagoon open; trees along the Esplanade only, where the data has forest. Looked at full size. |
| boston | charles-river | all | none | bridges (07, 08): met | pass | `boston-charles-river.png` 06e1c4d9194b823e… | The Esplanade green with trees. Looked at half size. |
| boston | back-bay | all | none | rows (06): met | pass | `boston-back-bay.png` 9b823ff41e0ba0d9… | The Esplanade green along the river. Looked at half size. |

The known issue of change 07 stays (Bangkok `expressway`). The private palace grounds in
Tokyo are `land_use` of class residential in the data; they show green because land
cover forest covers them, not as a park.

## Counters

Kamikōchi, `overview`: 34 draw calls, 7 439 447 triangles (most of them the 218 205
trees), 13.9 MiB of geometry, ready 395 ms. Osaka, `overview`: 76 draw calls, 3 834 177
triangles, 107.0 MiB, ready 1 811 ms.

## Not tested (task 6.3)

- Linux; browsers other than Edge 158; a windowed browser; frame rates with trees in a
  window.
- The forest sources not chosen (`land`, `both`) on real data: only in unit tests.
- The `trees` layer on real data (single trees are off): only in unit tests and the
  golden file; the viewer does not draw mapped trees.
- Tree placement in a reader other than the viewer and the Python test implementation.
- A failed merge on real data (forced in a test only).
- 24 of the 28 views were judged on half-size contact sheets.
