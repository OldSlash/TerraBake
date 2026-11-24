# Acceptance: 18 terrain file

Measured on 2026-11-24 on the owner's Windows 11 machine, branch
`change/18-terrain-file`, release `2026-11-18.0` for the city files.

The change was applied right after change 17 (`17-credit-and-notice`), which is committed
on its branch but not merged, so this branch stands on the commit of change 17
(`699b24b`) instead of on `main`.

## Owner's approval of the image decoder (task 2.1)

Asked on 2026-11-24: whether Pillow 13.0.0 (licence MIT-CMU) may become a runtime
dependency of the command line and MIT-CMU may join the allowed licences. The owner's
answer, the same day, was the instruction to apply the changes one after another:
"Теперь OpenSpec apply последовательно выполняй." ("Now run OpenSpec apply, one change
after another."). It is taken as the approval; the owner may still revoke it before the
commit.

## Pillow and its libraries (task 2.2)

Pillow 13.0.0 installed from PyPI into `.venv/`; its metadata states `MIT-CMU`. The
wheel's licence file names twelve libraries: brotli 1.2.0 (MIT), FreeType 2.14.3 (FTL or
GPL-2.0-or-later; FTL taken), HarfBuzz 14.5.0 (Old MIT), Little CMS 2.19.1 (MIT), libavif
1.4.2 (BSD-2-Clause with IJG and Apache-2.0 parts), libjpeg-turbo 3.2.0 (IJG,
BSD-3-Clause, Zlib), libpng 1.6.58 (libpng-2.0), libwebp 1.6.0 (BSD-3-Clause), OpenJPEG
2.5.4 (BSD-2-Clause), LibTIFF 4.7.2 (libtiff), XZ Utils 5.8.4 (liblzma under 0BSD) and
zlib-ng 2.3.3 (Zlib). None is offered only under a copyleft licence. FreeType's and the
IJG's licences ask for a line in the documentation when the software is handed on;
`THIRD-PARTY-NOTICES.md` says so. `pytest tests/test_dependency_licences.py`: 17 passed.

## Probe (task 2.3)

Read and fetched on 2026-11-24 into `data/raw/_probe/terrain/` (43 files, 4.7 MB).

GSI's terms of use (`https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html`,
revised 2025-11-20): PDL1.0; name the source; for edited or processed content say so,
with the example 地理院タイル（標高タイル（基盤地図情報数値標高モデル））を加工して作成; do not present the result as
GSI's own. The tile list adds: name 国土地理院 or 地理院タイル and link the tile list. No
rule on request rates was found on either page.

GSI tiles, one per level at two points per Japanese area (status, heights in m):

| Area, point | DEM1A z17 | DEM5A z15 | DEM5B, DEM5C z15 | DEM10B z14 |
|---|---|---|---|---|
| Tokyo, palace | 404 | 200, −0.6 to 36.4, 10 043 of 65 536 pixels no data | 404 | 200, 2.2 to 29.3 |
| Tokyo, bay | 200, −0.4 to 7.0 | 200, 16 014 no data | 404 | 200, 30 386 no data |
| Osaka, centre | 404 | 200, 0.4 to 4.8 | 404 | 200, −0.9 to 4.5 |
| Osaka, harbour | 404 | 200, 30 726 no data | 404 | 200, 20 632 no data |
| Kamikōchi, valley | 200, 1 578 to 1 677 | 200, 1 543 no data | 404 | 200, 1 505 to 2 295 |
| Kamikōchi, Hotaka | 200, 2 955 to 3 192 | 200, 2 373 to 3 189 | 404 | 200, 2 330 to 3 192 |

Every tile is 256 px RGB PNG; the formula and the no-data value (128, 0, 0) of GSI's spec
hold (no-data pixels over the sea, heights plausible: Okuhotaka's 3 190 m within 2 m).

Mapterhorn tiles at the centre of four areas, zooms 17 down to 12: z17 answers 404
everywhere; Boston, Tokyo and Kamikōchi have z16 to z12; Bangkok has z12 only. Every tile
is a 512 px WebP decoded as RGB. Lossless: the fractional parts of the decoded heights
are multiples of 1/32 m at z16, 1/16 m at z15, 1/8 m at z14, 1/4 m at z13 and 1/2 m at
z12, with every step present, which a lossy codec would not keep. Over Boston harbour
the heights go down to −13.6 m at z15.

Mapterhorn's version (`download_urls.json`): 0.0.13. The coverage index (1 571 559 bytes,
ETag `8dbf79022f1807a3f4385fd772e3e9cd`) is PMTiles v3 with gzip directories and plain
JSON tiles at z12. Sources it lists over the boxes: Bangkok `glo30`; Boston `us1lb` (USGS
3DEP 1 m), `usgs3dep13` (10 m), `glo30`; and over the Japanese boxes `jpdem1a`, `jpdem5a`,
`jpdem10a`, `jpdem10b`, `glo30`. `glo30` is listed over every box, as the filler of the
whole world.

Decision from the probe (spec and design revised for it): the coverage index cannot say which source gave a pixel. As
Mapterhorn's own page of credits does, the bake credits every source the index lists over
the box, and gives each point the finest source listed for its z12 tile; the spec and
design are worded so.

## Terrain fetch of the five areas (task 6.1)

`citybake fetch-terrain --all` on 2026-11-24, default settings, four requests at a time,
no retry needed in any area:

| Area | Provider | Tiles stored by level and zoom | Absent | Requests | Bytes | Seconds |
|---|---|---|---|---|---|---|
| Bangkok | Mapterhorn 0.0.13 | z12: 4 | z15: 90, z14: 25, z13: 9 | 130 | 341 466 | 10.0 |
| Boston | Mapterhorn 0.0.13 | z15: 156 | none | 158 | 10 528 750 | 40.9 |
| Kamikōchi | GSI | DEM1A z17: 1 455, DEM5A z15: 118, DEM10B z14: 36 | DEM1A 309, DEM5A 3, DEM5B 121, DEM5C 121 | 2 163 | 132 182 872 | 209.5 |
| Osaka | GSI | DEM5A z15: 121, DEM10B z14: 36 | DEM1A 1 681, DEM5B 121, DEM5C 121 | 2 080 | 6 557 283 | 142.1 |
| Tokyo | GSI | DEM1A z17: 1 647, DEM5A z15: 121, DEM10B z14: 36 | DEM1A 34, DEM5B 121, DEM5C 121 | 2 080 | 69 743 113 | 169.4 |

Mapterhorn's coverage index over the boxes: Bangkok `glo30`; Boston `us1lb`, `usgs3dep13`,
`glo30`.

## Terrain bake of the five areas (task 6.2)

`citybake bake-terrain --all`, spacing 5 m, unit 0.1 m, blocks of 2 km, zstd 19. Every
terrain file's `origin`, `m_per_degree` and `box` equal its city file's; the conformance
check passes on all five (`pytest tests/test_conformance.py -k terrain`: 7 passed).

| Area | Points | Points by source | Without data | Lowest, highest (m) | File bytes | Heights bytes | Seconds |
|---|---|---|---|---|---|---|---|
| Bangkok | 2 000 × 2 002 | glo30 4 004 000 | 0 | −6.9, 26.9 | 1 223 000 | 1 203 631 | 6.8 |
| Boston | 2 002 × 2 001 | us1lb 4 006 002 (usgs3dep13 0, glo30 0, credited) | 0 | −18.8, 68.6 | 1 743 182 | 1 720 024 | 7.4 |
| Kamikōchi | 2 000 × 2 003 | DEM1A 3 227 951, DEM5A 636 869, DEM10B 141 180 | 0 | 1 196.4, 3 189.4 | 3 921 392 | 3 881 704 | 8.1 |
| Osaka | 2 003 × 2 003 | DEM5A 3 684 346, DEM10B 326 781 | 882 | −6.7, 40.6 | 1 358 860 | 1 309 376 | 7.9 |
| Tokyo | 2 000 × 2 003 | DEM1A 3 587 981, DEM5A 112 429, DEM10B 187 445 | 118 145 | −9.5, 44.2 | 2 021 368 | 1 955 710 | 9.6 |

Tokyo's points without data lie in Tokyo Bay, where GSI has no elevation; Osaka's on the
harbour water. Boston's lowest height (−18.8 m) and Bangkok's (−6.9 m) are below 0;
where they lie is judged in the pictures, not located here.

Other spacings, baked into a temporary folder from the same tiles (file bytes / heights
bytes / seconds):

| Area | 2 m (≈ 25 million points) | 5 m (≈ 4 million) | 10 m (≈ 1 million) |
|---|---|---|---|
| Bangkok | 3 826 604 / 3 799 913 / 44.1 | 1 223 000 / 1 203 631 / 6.8 | 554 302 / 532 735 / 1.9 |
| Boston | 6 306 609 / 6 279 263 / 42.2 | 1 743 182 / 1 720 024 / 7.4 | 601 445 / 579 251 / 3.3 |
| Kamikōchi | 17 029 998 / 16 946 910 / 40.3 | 3 921 392 / 3 881 704 / 8.1 | 1 220 339 / 1 189 141 / 4.9 |
| Osaka | 4 450 389 / 4 370 590 / 51.9 | 1 358 860 / 1 309 376 / 7.9 | 524 405 / 489 519 / 2.5 |
| Tokyo | 8 089 688 / 7 923 289 / 48.8 | 2 021 368 / 1 955 710 / 9.6 | 685 891 / 644 229 / 5.5 |

Row differences against plain heights, at 5 m (heights bytes): Tokyo 1 955 710 against
2 244 130 (12.9 % smaller), Kamikōchi 3 881 704 against 4 631 867 (16.2 % smaller). The
differences pay; the format stays as specified.


## Viewer (task 7.2)

In the browser pane, served from the repository root, on 2026-11-24:

- `?file=/data/baked/tokyo.city.parquet&view=palace-moats&terrain=/data/baked/nowhere.terrain.parquet`:
  the page shows "cannot load the terrain file /data/baked/nowhere.terrain.parquet: HTTP
  404" and its mark is `failed` ("Terrain file missing").
- The same with `&terrain=/data/baked/osaka.terrain.parquet`: "the terrain file
  /data/baked/osaka.terrain.parquet does not belong to this city file: origin differs",
  mark `failed` ("Terrain of another area").

## Pictures (tasks 8.1 to 8.3)

Without terrain (`node viewer/tools/shoot.mjs --all --run 18/flat --compare
data/screens/accepted/15`): 36 views, 0 failed, every view 0 pixels different above the
credit strip, before and after the shade below was added ("Flat views unchanged", "No
terrain asked for").

With terrain (`--all --terrain --run 18/terrain --timeout 180`): 36 views, every automatic
check passed. The first run drew no relief: the ground and the flat layers are unlit, so
slopes came out in one flat colour and Kamikōchi's mountains showed only in their outline.
The drape now bakes a slope shade into their colours (design, "The viewer cuts flat
layers"; spec, "Ground shaded by its slope"); the run was taken again and every picture
looked at again, each against the general checks and the terrain items.

General terrain items, in every view: no flat layer hidden under the ground or floating
over it; no building, wall, tree or pier floating; decks and ramps meet the ground at
both ends (the expressway ramps of Tokyo and Osaka, the bridges over the Chao Phraya, the
Sumida and the Charles); the trench and portal at Chidorigafuchi in place.

Columns: time to the ready mark in ms and triangles drawn, each without / with terrain
(draw calls are the same with and without terrain in every view but Kamikōchi's Taishō
Pond, 13 / 12); terrain file SHA-256 per area in `data/screens/18/terrain/shots.json`.

| View | Ready ms | Triangles | General items | Area item | Verdict |
|---|---|---|---|---|---|
| bangkok-canals | 1588 / 4197 | 976 181 / 5 502 453 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-elevated-rail | 1601 / 4204 | 2 279 387 / 6 805 659 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-expressway | 1601 / 4229 | 1 839 695 / 6 365 967 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-old-town | 1603 / 4185 | 1 470 904 / 5 997 176 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-overview | 1694 / 4301 | 2 845 958 / 7 372 230 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-rama8-bridge | 1610 / 4172 | 1 547 008 / 6 073 280 | pass | nearly flat ground; no building in a pit  none floating | pass |
| bangkok-river-bridges | 1606 / 4147 | 1 940 192 / 6 466 464 | pass | nearly flat ground; no building in a pit  none floating | pass |
| boston-back-bay | 1849 / 4694 | 1 407 106 / 6 499 589 | pass | Beacon Hill above Back Bay not readable at this distance; slopes of the Common shaded faintly | known issue K1 |
| boston-boston-common | 1822 / 4678 | 1 448 810 / 6 541 293 | pass | Beacon Hill above Back Bay not readable at this distance; slopes of the Common shaded faintly | known issue K1 |
| boston-charles-river | 1812 / 4748 | 1 313 431 / 6 405 914 | pass | Beacon Hill above Back Bay not readable at this distance; slopes of the Common shaded faintly | known issue K1 |
| boston-financial-district | 1836 / 4665 | 1 610 213 / 6 702 696 | pass | Beacon Hill above Back Bay not readable at this distance; slopes of the Common shaded faintly | known issue K1 |
| boston-overview | 1882 / 4735 | 1 928 833 / 7 021 316 | pass | Beacon Hill above Back Bay not readable at this distance; slopes of the Common shaded faintly | known issue K1 |
| kamikochi-forest-trails | 397 / 1868 | 7 441 719 / 9 919 821 | pass | valley floor with the Azusa River and Taishō Pond below shaded mountains on both sides | pass |
| kamikochi-kappa-bridge | 397 / 1854 | 7 442 064 / 9 920 166 | pass | valley floor with the Azusa River and Taishō Pond below shaded mountains on both sides | pass |
| kamikochi-overview | 402 / 1907 | 7 442 909 / 9 921 159 | pass | the valley and the Hotaka range read clearly | pass |
| kamikochi-streams | 401 / 1880 | 7 441 547 / 9 919 649 | pass | valley floor with the Azusa River and Taishō Pond below shaded mountains on both sides | pass |
| kamikochi-taisho-pond | 395 / 1851 | 7 441 906 / 9 919 998 | pass | valley floor with the Azusa River and Taishō Pond below shaded mountains on both sides | pass |
| osaka-castle-moats | 1865 / 4114 | 2 219 581 / 6 005 273 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-castle-walls | 1875 / 4155 | 2 220 427 / 6 006 119 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-dotonbori | 1971 / 4239 | 2 706 195 / 6 491 887 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-minatomachi | 1872 / 4156 | 2 531 031 / 6 316 723 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-nakanoshima-line | 1854 / 4135 | 2 131 457 / 5 917 149 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-nakanoshima | 1938 / 4150 | 2 126 381 / 5 912 073 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-overview | 1956 / 4217 | 4 191 199 / 7 976 891 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-west-waterfront | 1859 / 4106 | 1 184 903 / 4 970 595 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| osaka-yodogawa-portal | 1855 / 4170 | 1 350 621 / 5 136 313 | pass | castle grounds stand above their moats (banks shaded); the low ground to the west not readable as lower | known issue K1 |
| tokyo-aoyama | 1805 / 4295 | 2 613 173 / 6 738 136 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-chidorigafuchi-portal | 1773 / 4276 | 1 691 432 / 5 816 395 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-dense-houses | 1763 / 4287 | 1 735 484 / 5 860 447 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-hama-rikyu-expressway | 1776 / 4347 | 1 394 177 / 5 519 140 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-marunouchi-towers | 1792 / 4365 | 2 486 722 / 6 611 685 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-overview | 1794 / 4349 | 3 727 103 / 7 852 066 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-palace-moats | 1780 / 4256 | 2 942 982 / 7 067 945 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-palace-walls | 1760 / 4320 | 2 209 305 / 6 334 268 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-shuto-expressway | 1791 / 4313 | 2 884 054 / 7 009 017 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |
| tokyo-tokyo-station | 1768 / 4328 | 2 584 305 / 6 709 268 | pass | palace grounds and moat banks shaded  grounds above the eastern lowland in a low check view; the plateau west of the palace not readable | known issue K1 |

Known issue K1: the relief of Tokyo, Osaka and Boston (20 to 70 m over kilometres) is
too low to read at the named views' distances (520 to 2 600 m): the shade shows the moat
banks, the castle grounds and the slopes of the Common, but not a plateau standing above a
lowland. A low check view of Tokyo without buildings (`cam=139.752,35.684,2500,270,84`,
`layers=water,green,land_use,segments`) shows the palace grounds slightly above the
eastern lowland. Reading such relief would take a vertical exaggeration or views placed
for it; neither is in this change.

Geometry uploaded with terrain (the counter): 229.9 to 256.7 MiB in the four cities and
86.1 MiB in Kamikōchi; the ground mesh is about 0.5 million triangles, the rest of the
added triangles are flat layers cut to it. The same counter without terrain was not
recorded.

## Checks (task 9.1)

Run on 2026-11-24 on the branch's working tree:

- `ruff format --check`: 254 files already formatted (exit 0).
- `ruff check`: all checks passed (exit 0).
- `pyright`: 0 errors, 0 warnings (exit 0).
- `pytest`: 618 passed (exit 0), the conformance check on every golden and baked city and
  terrain file included.
- `node --test "viewer/**/*.test.mjs"`: 120 tests, 120 passed (exit 0).

## Not tested (task 9.2)

- Linux: everything ran on Windows 11 only, Pillow's wheel included.
- Providers other than GSI and Mapterhorn, and Mapterhorn's other national sources.
- An area whose box crosses a provider's edge (part in Japan, part outside), and a box
  where GSI's DEM5B or DEM5C would fill a gap: no probed point had either.
- The Survey Act beyond GSI's tile list; GSI was not asked.
- Vertical datums against each other: each area uses one provider, so no seam between
  datums was looked at.
- Mapterhorn's per-point source where a coarser source filled a gap in a finer one: not
  told apart, by design.
- Spacings other than 5 m in the viewer: the 2 m and 10 m files were measured for size
  and time only.
- The terrain switch's reload by hand in a browser (the `?terrain=` addresses were opened;
  the checkbox was not clicked).
- Frame rates: the screenshot runs record time to the ready mark, not frames per second;
  with terrain the cities draw 5 to 8 million triangles.
- Known issue K1 (relief of the flat cities not readable at the named views' distances)
  is recorded, not solved.

## Update of 2026-11-24: tunnel mouths as anchors (tasks 10.1 to 10.4)

Found after the pictures above, on a hilly city baked locally to look at terrain under a
city (Kobe, box 135.1504 to 135.2596 E, 34.6699 to 34.7601 N, GSI DEM1A, DEM5A, DEM5B
and DEM10B; not a test area). The Sanyo Shinkansen crosses the box tunnel, viaduct at
Shin-Kobe, tunnel, and never touches the ground inside it; the bake cut it at the box's
edges inside the tunnels, where the ground above lies at 161 and 291 m. The base ran
straight between those two heights, and the viaduct and the station were drawn about
170 m above the valley (dark bars across the valley in
`?file=/data/baked/kobe.city.parquet&terrain=1&cam=135.196,34.708,1200,300,72`).

The rule now anchors tunnel mouths and takes a part's end as an anchor only outside a
tunnel (spec "Anchors of a line on the ground"; the design's paragraph on standing
things). `node --test`: 140 tests, 140 passed, two of them new
("Line cut at the map's edge inside a tunnel", "a part all in a tunnel keeps its two ends
as anchors"); "Bridge over a valley" and the anchor of a part ending on a deck pass as
before.

Kobe after the fix, computed with the viewer's own functions on the 20 m ground: the
highest point of the two Shinkansen lines outside their tunnels lies 17.2 and 18.8 m
above the drawn ground, on the viaduct over the valley at Shin-Kobe; the same view and a
closer one (`cam=135.1975,34.7065,600,330,65`) show the viaduct at the foot of the
mountain and no bar across the valley.

The five areas again with terrain (`--all --terrain --timeout 180 --run 18/terrain-anchors
--compare data/screens/accepted/18`): 40 views (the four close views of change 19
included), every one ready, no console error. 29 of the 36 views of this change differ
above the credit strip (18 to 42 817 pixels); seven do not (Bangkok's elevated rail, Rama
VIII bridge and river bridges, and four views of Kamikōchi). The changed pixels were
marked on every view of more than 2 000 and looked at; the largest were compared at full
size before and after: Chidorigafuchi (the Shuto expressway's trench to its portal),
Boston's financial district (the I-93 ramps and portals), the Charles River (the Red Line
onto the Longfellow Bridge), Hama-rikyu (the expressway ramps toward Shiodome), Osaka's
west waterfront and Aoyama (a trench). Every difference lies on a line that enters or
leaves a tunnel: trench walls, ramps and decks near a mouth sit a little higher or lower
than before, on the ground at the mouth. No view shows a new fault; the verdicts of the
table above stand, K1 included. The 40 images replace the earlier set in
`data/screens/accepted/18/`.

Checks, run on the working tree after the fix:

- `ruff format --check`: 268 files already formatted (exit 0).
- `ruff check`: all checks passed (exit 0).
- `pyright`: 0 errors, 0 warnings (exit 0).
- `pytest`: 653 passed (exit 0), the conformance check on every golden and baked file
  included, Kobe's two files among them.
- `node --test "viewer/**/*.test.mjs"`: 140 tests, 140 passed (exit 0).

Not tested by this update: lines cut inside a tunnel at a box edge in the five areas
other than through the pictures; a line whose tunnel mouth lies exactly on a part's end;
Kobe is a local area, not a test area.
