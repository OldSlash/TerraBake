# Acceptance: 15 bake land use

Applied on 2026-11-23 on the development machine (Windows 11, Python 3.14.4, Node 24.14,
Edge without a window for the screenshots, an NVIDIA GeForce RTX 5090 Laptop GPU).
Release 2026-11-18.0, the raw files of change 11.

## A. Checks

| Check | Result |
|---|---|
| `ruff format --check` | 208 files already formatted |
| `ruff check` | all checks passed |
| `pyright` | 0 errors, 0 warnings |
| `pytest` | 523 passed (the conformance check on all five baked files among them; the final run of the night, after the fixes to changes 12 to 14) |
| `node --test "viewer/**/*.test.mjs"` | 94 passed |

New tests: the land use layer on synthetic raw rows (`tests/test_land_use.py`, 36 tests:
every scenario of the `bake-land-use` delta, the whole kind table, open land from `land`,
a track given as a line, kinds not merged with each other, the tolerance from the
settings and a negative one refused); the golden file `land_use` (a park with forest, a
park inside school grounds, a pitch, a playground in the forest, a cemetery with a hole, a
parking lot and a polygon of kind 0) with its dump written by hand, read by both readers;
the drawing order, the groups, the cemetery's hole and the playground left without trees
(`viewer/landuse.test.mjs`).

## B. Bake figures

Per area: land use features read and written, left to the green layer, dropped (points,
lines, outside the box), failed merges, written per kind with its area after merging, and
the file bytes from change 14 to 15 (one bake each).

| Area | Read | Written | Left to green | Dropped | Failed merges | Per kind | File bytes |
|---|---:|---:|---:|---:|---:|---|---|
| bangkok | 6693 | 5024 | 1174 | 104 | 0 | other 1 (0.6679 km²); residential 322 (36.2565 km²); commercial 606 (9.8975 km²); industrial 63 (0.9599 km²); education 252 (4.1516 km²); medical 42 (1.3492 km²); religious 32 (0.2701 km²); cemetery 22 (0.2662 km²); sport 455 (1.1366 km²); playground 45 (0.032 km²); plaza 138 (0.3163 km²); parking 794 (1.2524 km²); construction 170 (1.5562 km²); garden 1886 (4.4261 km²); transport 11 (1.0233 km²); military 30 (3.1674 km²); entertainment 1 (0.0053 km²); agriculture 42 (0.1532 km²); shrub 70 (0.1627 km²); sand 14 (0.0298 km²); wetland 28 (0.0861 km²) | 3 943 375 → 4 190 502 (+6.3 %) |
| tokyo | 9736 | 8439 | 1622 | 568 | 0 | residential 188 (2.2706 km²); commercial 127 (1.6899 km²); industrial 16 (0.1812 km²); education 425 (4.8559 km²); medical 20 (0.3282 km²); religious 36 (0.1986 km²); cemetery 600 (1.2533 km²); sport 554 (1.2076 km²); playground 165 (0.1195 km²); plaza 360 (0.7907 km²); parking 4374 (1.5215 km²); construction 737 (0.9856 km²); garden 608 (1.199 km²); transport 19 (0.3197 km²); military 3 (0.3799 km²); entertainment 3 (0.1727 km²); agriculture 24 (0.0182 km²); shrub 172 (0.0613 km²); sand 5 (0.0054 km²); wetland 3 (0.0767 km²) | 5 186 631 → 5 475 269 (+5.6 %) |
| osaka | 11682 | 11086 | 1893 | 338 | 0 | residential 366 (1.8216 km²); commercial 300 (1.9944 km²); industrial 171 (1.5228 km²); education 401 (3.4539 km²); medical 38 (0.2953 km²); religious 54 (0.073 km²); cemetery 278 (0.2334 km²); sport 392 (1.3671 km²); playground 109 (0.0694 km²); plaza 141 (0.1901 km²); parking 7449 (2.8098 km²); construction 438 (0.6502 km²); garden 388 (0.2007 km²); transport 36 (0.5452 km²); entertainment 2 (0.1273 km²); agriculture 40 (0.0295 km²); shrub 475 (0.3618 km²); sand 7 (0.0173 km²); wetland 1 (0.0248 km²) | 5 776 258 → 6 096 069 (+5.5 %) |
| kamikochi | 64 | 34 | 0 | 1 | 0 | parking 1 (0.0006 km²); shrub 2 (13.715 km²); sand 30 (5.4338 km²); wetland 1 (0.0047 km²) | 248 665 → 291 905 (+17.4 %) |
| boston | 6066 | 5415 | 2829 | 219 | 0 | other 46 (2.1851 km²); residential 653 (12.0916 km²); commercial 188 (2.8958 km²); industrial 83 (4.9654 km²); education 207 (6.5338 km²); medical 18 (0.5211 km²); religious 24 (0.1322 km²); cemetery 20 (0.1259 km²); sport 520 (1.7879 km²); playground 325 (0.2117 km²); plaza 329 (0.4545 km²); parking 2025 (3.7756 km²); construction 128 (1.0811 km²); garden 570 (0.1855 km²); transport 32 (0.7481 km²); military 1 (0.0374 km²); agriculture 2 (0.004 km²); shrub 101 (0.0241 km²); sand 93 (0.2549 km²); wetland 50 (0.967 km²) | 2 839 118 → 3 094 367 (+9.0 %) |

The accounting adds up in every report. Kind 0 by subtype and class: bangkok: protected/nature_reserve 1, protected/species_management_area 1; tokyo: none; osaka: none; kamikochi: none; boston: protected/natural_monument 6, protected/nature_reserve 10, protected/protected 5, protected/protected_landscape_seascape 6.
Tokyo and Osaka write exactly the 8 439 and 11 086 polygons of the plan's emulation; the
files grow by 289 and 320 KB (the emulation gave 281.8 and 312.2 KB). The layer stores
245 581 bytes and 51 340 vertices in Tokyo, 272 579 bytes and 58 136 vertices in Osaka;
parking is most of Osaka's features (7 449 of 11 086).

Template trees that stood on a surface kind and are now left out (the rule alone, counted
with the viewer's own functions on the baked files): Bangkok 241, Tokyo 569, Osaka 138,
Kamikōchi 2, Boston 685.

## C. Visual review

Every view shot with all layers (`node viewer/tools/shoot.mjs --all --run 15/all --compare
data/screens/accepted/14`) and with every layer but land use (`--layers
buildings,segments,water,green,walls --run 15/no-land-use`): every automatic check passes.
Without land use each existing view differs from change 14 only by the trees that left
surface kinds (85 to 1 970 pixels; land use itself is not drawn). With land use each view
takes two draw calls more. Each image was looked at in contact sheets of four, the
`aoyama` and `west-waterfront` views at full size and the baseball ground in a crop. Land
use never covers water: water is drawn after it. Accepted images are in
`data/screens/accepted/15/`.

The overviews against change 14 (one run each):

| Area | Draw calls | Triangles | Ready ms |
|---|---|---|---|
| bangkok | 41 → 43 | 2 836 730 → 2 860 236 | 1606 → 1668 |
| tokyo | 41 → 43 | 3 725 299 → 3 746 803 | 1798 → 1746 |
| osaka | 45 → 47 | 4 167 047 → 4 198 729 | 1911 → 1922 |
| kamikochi | 25 → 27 | 7 441 525 → 7 443 201 | 405 → 401 |
| boston | 36 → 38 | 1 922 692 → 1 935 527 | 1861 → 1895 |

| Area | View | Layers | Failed checks | Regression | Verdict | Screenshot | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | 125431 px differ from 14 (land use); without land use 232 px (trees off surface kinds) | pass | `bangkok-overview.png` `4d8a945463bbd0bb…` |  |
| bangkok | river-bridges | all | none | 94139 px differ from 14 (land use); without land use 299 px (trees off surface kinds) | pass | `bangkok-river-bridges.png` `c41c378cd2644eaf…` |  |
| bangkok | rama8-bridge | all | none | 154795 px differ from 14 (land use); without land use 188 px (trees off surface kinds) | pass | `bangkok-rama8-bridge.png` `932e980bc98234da…` |  |
| bangkok | elevated-rail | all | none | 164661 px differ from 14 (land use); without land use 311 px (trees off surface kinds) | pass | `bangkok-elevated-rail.png` `2e615bb92c2ab43c…` |  |
| bangkok | expressway | all | none | 186125 px differ from 14 (land use); without land use 1161 px (trees off surface kinds) | pass | `bangkok-expressway.png` `f7eceba1fc2c7957…` | the park's playground and pitches in their colours, parking lots in theirs |
| bangkok | canals | all | none | 199464 px differ from 14 (land use); without land use 183 px (trees off surface kinds) | pass | `bangkok-canals.png` `91053c25754d4d21…` |  |
| bangkok | old-town | all | none | 208163 px differ from 14 (land use); without land use 236 px (trees off surface kinds) | pass | `bangkok-old-town.png` `d94fc3724e9f32fd…` |  |
| tokyo | overview | all | none | 43767 px differ from 14 (land use); without land use 326 px (trees off surface kinds) | pass | `tokyo-overview.png` `1fb3e6d7f2548a59…` |  |
| tokyo | palace-moats | all | none | 139658 px differ from 14 (land use); without land use 719 px (trees off surface kinds) | pass | `tokyo-palace-moats.png` `1ac6ffa2a3fc0737…` | the plaza in front of the palace in the plaza colour; the palace grounds stay green over the residential land use |
| tokyo | tokyo-station | all | none | 94909 px differ from 14 (land use); without land use 959 px (trees off surface kinds) | pass | `tokyo-tokyo-station.png` `9250a65d61a63f65…` |  |
| tokyo | shuto-expressway | all | none | 34440 px differ from 14 (land use); without land use 211 px (trees off surface kinds) | pass | `tokyo-shuto-expressway.png` `199443dd07ac3a5c…` |  |
| tokyo | marunouchi-towers | all | none | 101883 px differ from 14 (land use); without land use 1236 px (trees off surface kinds) | pass | `tokyo-marunouchi-towers.png` `2192d7d15ee83777…` |  |
| tokyo | chidorigafuchi-portal | all | none | 40376 px differ from 14 (land use); without land use 1056 px (trees off surface kinds) | pass | `tokyo-chidorigafuchi-portal.png` `6a80ea51b0c83456…` |  |
| tokyo | hama-rikyu-expressway | all | none | 107495 px differ from 14 (land use); without land use 1368 px (trees off surface kinds) | pass | `tokyo-hama-rikyu-expressway.png` `8378477678fd6a2a…` |  |
| tokyo | palace-walls | all | none | 28890 px differ from 14 (land use); without land use 1548 px (trees off surface kinds) | pass | `tokyo-palace-walls.png` `985ac5424ffdb509…` |  |
| tokyo | aoyama | all | none | new view; without land use n/a (new) | pass | `tokyo-aoyama.png` `a72b9e5b1f9e0bcc…` | the cemetery in the middle of the frame in its grey-green, apart from the parks (Meiji Jingu Gaien at the top), the pitches round the stadiums in the sport colour, the school grounds in theirs |
| tokyo | dense-houses | all | none | 14561 px differ from 14 (land use); without land use 234 px (trees off surface kinds) | pass | `tokyo-dense-houses.png` `dbdb918c761a8518…` |  |
| osaka | overview | all | none | 44620 px differ from 14 (land use); without land use 207 px (trees off surface kinds) | pass | `osaka-overview.png` `720080ffd77ac266…` |  |
| osaka | nakanoshima | all | none | 75822 px differ from 14 (land use); without land use 264 px (trees off surface kinds) | pass | `osaka-nakanoshima.png` `56c5209bfa2da12d…` |  |
| osaka | castle-moats | all | none | 167110 px differ from 14 (land use); without land use 1167 px (trees off surface kinds) | pass | `osaka-castle-moats.png` `077019d125d04677…` | the park's pitches and plazas in their colours |
| osaka | dotonbori | all | none | 42956 px differ from 14 (land use); without land use 232 px (trees off surface kinds) | pass | `osaka-dotonbori.png` `600d578322e7ee38…` |  |
| osaka | castle-walls | all | none | 80346 px differ from 14 (land use); without land use 1970 px (trees off surface kinds) | pass | `osaka-castle-walls.png` `93ed4aa7e0adfe51…` | the baseball ground in the park's north-east in the sport colour; no tree on it |
| osaka | minatomachi | all | none | 46003 px differ from 14 (land use); without land use 200 px (trees off surface kinds) | pass | `osaka-minatomachi.png` `e269484413c664ba…` |  |
| osaka | yodogawa-portal | all | none | 135282 px differ from 14 (land use); without land use 194 px (trees off surface kinds) | pass | `osaka-yodogawa-portal.png` `c0875276d976a411…` |  |
| osaka | nakanoshima-line | all | none | 61280 px differ from 14 (land use); without land use 178 px (trees off surface kinds) | pass | `osaka-nakanoshima-line.png` `37e999e25cad6ff0…` |  |
| osaka | west-waterfront | all | none | 84758 px differ from 14 (land use); without land use 211 px (trees off surface kinds) | pass | `osaka-west-waterfront.png` `bd4714a5d690d354…` | parking lots by the river in the parking colour; industrial and commercial land in the built colour, which lies close to the ground's |
| kamikochi | overview | all | none | 28464 px differ from 14 (land use); without land use 144 px (trees off surface kinds) | pass | `kamikochi-overview.png` `9b2c8235d4ca9cfd…` | bare rock in the sand colour on the peaks, shrub on the slopes |
| kamikochi | kappa-bridge | all | none | 337 px differ from 14 (land use); without land use 85 px (trees off surface kinds) | pass | `kamikochi-kappa-bridge.png` `155e79de0cd88b8b…` |  |
| kamikochi | taisho-pond | all | none | 757 px differ from 14 (land use); without land use 144 px (trees off surface kinds) | pass | `kamikochi-taisho-pond.png` `5215a3b43d032ac6…` |  |
| kamikochi | forest-trails | all | none | 20253 px differ from 14 (land use); without land use 119 px (trees off surface kinds) | pass | `kamikochi-forest-trails.png` `f27e675fe07b0443…` |  |
| kamikochi | streams | all | none | 26289 px differ from 14 (land use); without land use 154 px (trees off surface kinds) | pass | `kamikochi-streams.png` `06d6ff5265be4e3a…` |  |
| boston | overview | all | none | 74178 px differ from 14 (land use); without land use 342 px (trees off surface kinds) | pass | `boston-overview.png` `2e06e9c3330d7b3e…` |  |
| boston | financial-district | all | none | 47005 px differ from 14 (land use); without land use 517 px (trees off surface kinds) | pass | `boston-financial-district.png` `fef1019600713750…` |  |
| boston | boston-common | all | none | 54242 px differ from 14 (land use); without land use 964 px (trees off surface kinds) | pass | `boston-boston-common.png` `08b919bd4df8f870…` | the ball field on the Common in the sport colour |
| boston | charles-river | all | none | 109081 px differ from 14 (land use); without land use 1839 px (trees off surface kinds) | pass | `boston-charles-river.png` `66bb67d09c717a17…` |  |
| boston | back-bay | all | none | 43970 px differ from 14 (land use); without land use 832 px (trees off surface kinds) | pass | `boston-back-bay.png` `507ec24f34aedb43…` |  |

No colour or drawing order was changed from the pictures. Known issues, none failing a view:

- The flat colours show lighter on screen than their values (the renderer's colour
  output), so built land, the ground and some kinds lie close together; the built colour
  shared by residential, commercial and industrial is hard to tell from the ground in the
  wide views.
- Golf water hazards are golf land use and take the sport colour (Bangkok); the water
  layer is drawn over them where water is mapped as well.

## D. Not tested

- Linux.
- The land use subtypes absent from the five areas (campground, landfill outside Bangkok,
  resource extraction, winter sports, aquaculture) beyond the kind table's unit tests.
- Colours against a colour-blind reading.
- Bangkok, Kamikōchi and Boston judged only by the general checks.

## Notes

- Applied without a commit on the branch `change/15-bake-land-use`; the work of changes 11
  to 14 is in the working tree.
- The format version is unchanged: a new layer code; the owner decides whether to raise it.
