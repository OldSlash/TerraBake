# Acceptance: 08 bake water

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
NVIDIA GeForce RTX 5090 Laptop GPU, Python 3.14.4, Node 24.14), on the branch
`change/08-bake-water`, made from `change/07-bake-roads-and-rail`, with Overture release
2026-11-18.0. Screenshots in Microsoft Edge 158.0.4370.33 without a window, 1600 × 1000
at scale 1, WebGL renderer ANGLE (NVIDIA GeForce RTX 5090 Laptop GPU, Direct3D 11).

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 150 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 371 passed, none skipped (with the water report and conformance checks of the five baked areas) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 57 passed |

## Water per area (task 6.2)

Water features read (both layers read all of them), dropped by reason (label only /
point), polygons into and out of the merge, islands kept, water lines written, the
water area of the inputs, after clipping to the box, and after merging:

| Area | Read | Label / point | Polygons in → out | Islands | Lines | Area km²: inputs / clipped / merged | Merge s |
|---|---:|---|---|---:|---:|---|---:|
| Bangkok | 1 478 | 3 / 5 | 865 → 806 | 410 | 605 | 11.28 / 6.10 / 6.10 | 0.12 |
| Tokyo | 792 | 15 / 19 | 442 → 392 | 83 | 316 | 2 809.34 / 8.57 / 7.63 | 0.06 |
| Osaka | 658 | 4 / 6 | 551 → 464 (463 written) | 45 | 95 | 1 628.70 / 7.71 / 7.69 | 0.05 |
| Kamikōchi | 133 | 3 / 0 | 13 → 10 | 0 | 117 | 0.11 / 0.11 / 0.11 | 0.00 |
| Boston | 244 | 8 / 2 | 131 → 112 | 16 | 103 | 30.76 / 20.36 / 19.01 | 0.03 |

In every report each water layer adds up: polygons that went into the written polygons,
plus lines (in the other layer), labels, points and polygons outside the box, equal the
features read; for the line layer the same with polygons counted to the other layer.
Two polygons of Osaka lay outside the box. No merge failed and no input needed repair.
In Osaka one merged polygon was a sliver of no area left by clipping and is counted as
dropped after the merge. The merged area is never larger than the clipped area, and the
clipped area never larger than the box (the inputs' area is large where the sea polygon
reaches far beyond the box). Lines by kind: Bangkok 39 rivers, 1 stream, 518 canals,
40 drains, 7 ditches; Tokyo 133 / 95 / 56 / 12 / 20; Osaka 63 / 3 / 6 / 16 / 7;
Kamikōchi 15 / 102 / 0 / 0 / 0; Boston 62 / 22 / 10 / 2 / 4 and 3 other; no class
outside the table. File sizes now: Bangkok 3 645 032, Tokyo 4 872 507, Osaka 5 490 062,
Kamikōchi 202 247, Boston 2 535 698 bytes; bakes 0.3 to 16.6 s.

## Conformance and regression (tasks 5.1, 5.2)

The conformance check passed for the five golden files and the five baked files. The
new golden file `water.city.parquet` holds a moat with its island, a pond and one line
of every kind; both readers print its hand-written dump.

Regression above the credit strip: the 28 views with `--layers buildings` against the
accepted images of change 06, and with `--layers buildings,segments` against those of
change 07, differ in 0 pixels in every view. Below it 1 907 to 40 470 pixels differ: the
files' hashes (every file was baked again) and, against 06, the credit line.

## Visual review (tasks 5.3, 5.4)

All 28 views with every layer (`data/screens/08/all/`) passed the automatic checks with
no console error; time to ready 228 to 1 558 ms. Nine views that carry the water items
were looked at full size; the other nineteen on contact sheets at half size, and
Dotonbori again at full size. Checks judged: all fifteen; "no seams" for the first time
(water). No view failed. The accepted pictures are in `data/screens/accepted/08/`.

| Area | View | Layers | Failed checks | Area items | Verdict | Screenshot (name, SHA-256 prefix) | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | river seamless: met | pass | `bangkok-overview.png` c190bff91b01a03d… | The Chao Phraya one continuous surface through the box, no line or gap across it; canals and ponds in the centre. Looked at full size. |
| bangkok | river-bridges | all | none | river under its bridges: met | pass | `bangkok-river-bridges.png` 980eac044e9ee94e… | Both bridges cross above the water; canals on both banks. Looked at full size. |
| bangkok | rama8-bridge | all | none | one deck over the river: met | pass | `bangkok-rama8-bridge.png` 87789cbb75d910ab… | The river under the bridge, banks clean. Looked at half size. |
| bangkok | elevated-rail | all | none | rail above the road (07): met | pass | `bangkok-elevated-rail.png` a7539ba224fed419… | Small ponds between the towers. Looked at half size. |
| bangkok | expressway | all | none | stacked lanes: not in frame (07) | known issue (owner) | `bangkok-expressway.png` d868d036824a0af4… | The park lake with its many islands drawn with the islands open. Looked at half size. |
| bangkok | canals | all | none | Khlong Saen Saep continuous: met | pass | `bangkok-canals.png` 86f4fdc4cee216dd… | The canal runs as one continuous water surface (the data has it as polygons), under the road bridges. Looked at full size. |
| bangkok | old-town | all | none | low buildings (06): met | pass | `bangkok-old-town.png` 4866a464a6270460… | The river and the city canals around Rattanakosin. Looked at half size. |
| tokyo | overview | all | none | nothing outside the box: met | pass | `tokyo-overview.png` cc1d4efe14482b72… | Tokyo Bay, the Sumida and the moats; no seam in the bay. Looked at half size. |
| tokyo | palace-moats | all | none | moats with islands and inner edges open: met | pass | `tokyo-palace-moats.png` 6a2ad134c5670b22… | The moats ring the palace with their inner edges open; the inner ponds of the gardens open; roads cross the moats on raised decks. Looked at half size. |
| tokyo | tokyo-station | all | none | underground lines hidden (07): met | pass | `tokyo-tokyo-station.png` 47c3c397e9904e99… | The moat to the west at the top. Looked at half size. |
| tokyo | shuto-expressway | all | none | expressway raised and stacked (07): met | pass | `tokyo-shuto-expressway.png` e356d99e5e53fff5… | The river under the expressway. Looked at half size. |
| tokyo | marunouchi-towers | all | none | towers (06): met | pass | `tokyo-marunouchi-towers.png` d746a57f857b5208… | The palace moats at the top left. Looked at half size. |
| tokyo | dense-houses | all | none | small houses apart (06): met | pass | `tokyo-dense-houses.png` 0af2dfd3f37fed3d… | The Sumida and the canals around Tsukishima. Looked at half size. |
| osaka | overview | all | none | two rivers and the island: met | pass | `osaka-overview.png` f6f58275548e858c… | The Yodo and the rivers around Nakanoshima, the castle moats. Looked at half size. |
| osaka | nakanoshima | all | none | Nakanoshima an island between two rivers, bridges raised: met | pass | `osaka-nakanoshima.png` 20a521f10b34364f… | Both rivers continuous; bridges cross above them. Looked at full size. |
| osaka | castle-moats | all | none | moats around the keep grounds: met | pass | `osaka-castle-moats.png` 5df85ad44f04632f… | The inner and outer moats with the keep grounds as islands; the river to the north. Looked at full size. |
| osaka | dotonbori | all | none | canal with bridges: met, partly hidden | pass | `osaka-dotonbori.png` cbe892976adb52f2… | The canal runs across the middle under its road bridges; the buildings along it hide much of it at this tilt. Looked at full size. |
| osaka | west-waterfront | all | none | water edge clean: met | pass | `osaka-west-waterfront.png` 43f3922b4c622914… | The Aji and Shirinashi rivers toward the port, banks clean, no seams. Looked at half size. |
| kamikochi | overview | all | none | almost no buildings: met | pass | `kamikochi-overview.png` 6d3a32a1bf32dfc1… | The river and streams are lines of 3 to 12 m, too thin to see from 17 km. Looked at half size. |
| kamikochi | kappa-bridge | all | none | Azusa River as water, bridge over it: met | pass | `kamikochi-kappa-bridge.png` 35f8f351ccbd2ede… | The river a 12 m ribbon with the streams joining; Kappa Bridge crosses it. Looked at full size. |
| kamikochi | taisho-pond | all | none | Taisho Pond as a polygon: met | pass | `kamikochi-taisho-pond.png` d3e025e67e143afd… | The pond as one surface beside the road. Looked at half size. |
| kamikochi | forest-trails | all | none | trails as ribbons (07): met | pass | `kamikochi-forest-trails.png` 9af5318b22c99214… | A pond and the river along the trails. Looked at half size. |
| kamikochi | streams | all | none | streams as water lines: met | pass | `kamikochi-streams.png` 95b48ef0e76136b2… | The streams as thin blue ribbons down the valley. Looked at half size. |
| boston | overview | all | none | river, Common, towers: met | pass | `boston-overview.png` f663c15ee3174c9e… | The Charles, the harbour and the bay, one surface each, no seams. Looked at half size. |
| boston | financial-district | all | none | varied heights (06): met | pass | `boston-financial-district.png` d58d13cfdd254cdb… | The harbour channel at the bottom. Looked at half size. |
| boston | boston-common | all | none | pond in the Common: met | pass | `boston-boston-common.png` cf88eadfb6c9d4c7… | The Frog Pond and the Public Garden lagoon as water; the river at the top. Looked at full size. |
| boston | charles-river | all | none | Charles under its bridges: met | pass | `boston-charles-river.png` d1782e7cc40cbb99… | The river one surface; Longfellow Bridge crosses above it. Looked at full size. |
| boston | back-bay | all | none | rows with their gaps (06): met | pass | `boston-back-bay.png` 3b5d1c0d8cbe98f2… | The Charles along the top, Harvard Bridge over it. Looked at half size. |

The known issue of change 07 stays: Bangkok's `expressway` view has no stacked decks in
its frame.

## Counters of the heaviest area

Osaka, `overview`, every layer: 73 draw calls, 3 754 265 triangles, 111 719 781 bytes
(106.5 MiB) of geometry, ready 1 558 ms after navigation.

## Not tested (task 6.3)

- Linux; browsers other than Edge 158; a windowed browser.
- Tidal or seasonal water; intermittent water is drawn like any other.
- Water of areas other than the five: an ocean made of many tiles was tested only with
  a synthetic fixture (each box here holds one or two ocean polygons).
- A merge that fails on real data (forced in a test only) and inputs that need repair
  (none in this release).
- A river given both as a polygon and as a centre line: drawn in one colour, so the line
  disappears inside the polygon; not checked feature by feature.
- Nineteen of the 28 views were judged on half-size contact sheets, not full size.
