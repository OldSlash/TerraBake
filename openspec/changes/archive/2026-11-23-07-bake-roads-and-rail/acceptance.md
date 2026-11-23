# Acceptance: 07 bake roads and rail

Run on 2026-11-23 on the development machine (Windows 11, Intel Core Ultra 9 275HX,
NVIDIA GeForce RTX 5090 Laptop GPU, Python 3.14.4, Node 24.14), on the branch
`change/07-bake-roads-and-rail`, made from `change/06-view-buildings`, with Overture
release 2026-11-18.0. Screenshots in Microsoft Edge 158.0.4370.33 without a window,
1600 × 1000 at scale 1, WebGL renderer ANGLE (NVIDIA GeForce RTX 5090 Laptop GPU,
Direct3D 11) in every shot.

## Checks (task 6.1)

| Check | Exit code | Output |
|---|---|---|
| `ruff format --check` | 0 | 144 files already formatted |
| `ruff check` | 0 | All checks passed! |
| `pyright` | 0 | 0 errors, 0 warnings, 0 informations |
| `pytest` | 0 | 348 passed, none skipped (with the real-data placement check of the five areas and the conformance check of the five baked files) |
| `node --test "viewer/**/*.test.mjs"` | 0 | 52 passed |

## Segments per area (task 6.2)

Segments read, written, and dropped by reason (ferry route / outside the map box; no
segment was dropped for its class, its geometry type or for having no length after
rounding), spans by kind (bridge / tunnel / order / width), boundaries placed on an
existing vertex and inserted, spans dropped because clipping left them no length,
segments with several parts, and the bake:

| Area | Read | Written | Dropped | Spans | Boundaries on vertex / inserted | Spans clipped away | Several parts | File bytes | Bake s |
|---|---:|---:|---|---|---|---:|---:|---:|---:|
| Bangkok | 43 025 | 42 952 | 60 / 13 | 2 184 / 588 / 2 499 / 644 | 3 179 / 0 | 123 | 25 | 3 459 013 | 10.7 |
| Tokyo | 72 171 | 72 138 | 17 / 16 | 2 824 / 4 249 / 7 732 / 779 | 5 652 / 109 | 868 | 42 | 4 711 288 | 15.7 |
| Osaka | 67 242 | 67 229 | 7 / 6 | 2 588 / 817 / 3 364 / 787 | 4 008 / 8 | 417 | 14 | 5 347 543 | 16.5 |
| Kamikōchi | 386 | 381 | 4 / 1 | 49 / 3 / 48 / 0 | 88 / 0 | 8 | 3 | 130 072 | 0.2 |
| Boston | 54 997 | 54 954 | 35 / 8 | 1 266 / 751 / 2 155 / 14 785 | 2 933 / 0 | 161 | 24 | 2 423 621 | 9.0 |

In every report written plus dropped equals read. No rule was malformed or had no
length, no span was lost when a part went, no class lay outside the tables. Every
subclass came from the data's own `subclass`; the `is_link` fallback was never needed in
this release. The boundaries mostly fall on vertices: Overture's lines carry a vertex
where a rule starts or ends in most cases (inserted 117 of 15 977).

The bake of the segment layer takes 1.3 to 2.1 s per city area of the totals above
(Tokyo: spans 2.1 s, clip 1.9 s). Before edge lengths were taken from the ellipsoid's
radii, one geodesic inverse problem per edge made Tokyo's bake 33.7 s.

**Placement bound (task 2.2).** Every fifth segment with placed boundaries is checked in
the bake against the exact geodesic position (`geographiclib`), after rounding:

| Area | Boundaries checked | Largest distance m | 99th percentile m | Bound m |
|---|---:|---:|---:|---:|
| Bangkok | 601 | 0.071 | 0.067 | 0.2 |
| Tokyo | 774 | 0.071 | 0.067 | 0.2 |
| Osaka | 735 | 0.071 | 0.067 | 0.2 |
| Kamikōchi | 15 | 0.062 | 0.061 | 0.2 |
| Boston | 541 | 0.073 | 0.066 | 0.2 |

The largest distance is the rounding to the 0.1 m unit (at most 0.071 m on the
diagonal); the placement itself adds nothing visible. The real-data test checks 150
segments per area in the same way and passes.

## Conformance and regression (tasks 5.1, 5.2)

The conformance check passed for the four golden files and the five baked files: the
Python reader and the viewer's reader print the same dump. The new golden file
`segments.city.parquet` holds overlapping spans, a negative order, a width, a rail
bridge, a two-part segment, a span kind no reader knows and a segment without spans;
both readers print its hand-written dump, and both refuse the stored file with a span
past its feature's last vertex.

Regression: the 28 views shot with `--layers buildings` against the accepted images of
change 06 differ in 0 pixels above the credit strip in every view. Below it, 1 999 to
40 417 pixels differ per view: the file's hash (every file was baked again) and, in
Boston and Bangkok, the credit line, which now names TomTom (a source of segments).

## Visual review (tasks 5.3, 5.4)

All 28 views shot with every layer (`data/screens/07/all/`): every one passed the
automatic checks, no console error, time to ready 116 to 1 514 ms. Every picture was
looked at full size. Checks judged: something drawn, credit and licence, the right
file's hash, no flicker, buildings standing right, plausible heights, holes open, clean
box edges, layers lining up, continuous ribbons, drawing order, same picture twice,
landmark in place, no errors. Not applicable yet: no seams (no water or green).

Two failures were found and fixed before this table:

- Short bridges, Kappa Bridge and the footbridges of Kamikōchi's trails among them, were
  drawn as peaks: their ramps ran inside the bridge, so a 25 m bridge rose and fell
  within itself. Decks are now flat over the whole bridge and the lines that lead onto
  them carry the ramps (see the design's departures). Checked again at 120 m on Kappa
  Bridge and on every view.
- The regression first failed every view on the hash in the credit strip; the strip is
  now left out of the comparison and its difference stated above.

The accepted pictures are in `data/screens/accepted/07/` (28 images and `shots.json`).

| Area | View | Layers | Failed checks | Area items | Verdict | Screenshot (name, SHA-256 prefix) | Note |
|---|---|---|---|---|---|---|---|
| bangkok | overview | all | none | nothing outside the box: met | pass | `bangkok-overview.png` 83f6d8c5313c2da8… | Expressways and main roads over the dense city; the river is still an open band. |
| bangkok | river-bridges | all | none | river bridges raised as continuous decks: met | pass | `bangkok-river-bridges.png` a6006eb6ed188759… | Memorial Bridge and Phra Pok Klao Bridge cross the river side by side as tinted decks from bank to bank; the roads leading on rise to them. |
| bangkok | rama8-bridge | all | none | Rama VIII Bridge one continuous deck: met | pass | `bangkok-rama8-bridge.png` 3a7633f98e5ffecb… | One deck from bank to bank, no gap or step at its ends; the pylon and cables are not in the data as buildings. |
| bangkok | elevated-rail | all | none | elevated rail above Sukhumvit Road: met | pass | `bangkok-elevated-rail.png` 1c44952b3413ff14… | The BTS line runs raised above the road between the towers at Asok. |
| bangkok | expressway | all | none | stacked lanes: not shown in this frame | known issue (owner) | `bangkok-expressway.png` fe8d47df7e9f53a9… | The expressway is raised above the street beside it and its ramps join at the lower left, but the frame holds no point where one deck runs over another; the view would need to move to an interchange. |
| bangkok | canals | all | none | n/a (canal arrives with water) | pass | `bangkok-canals.png` b98bc62680c09ce5… | Roads and the raised expressway around the canal line; the canal is still an open gap. |
| bangkok | old-town | all | none | low buildings (06): met | pass | `bangkok-old-town.png` 46dd69f3333ef4c9… | Streets between the blocks of Rattanakosin, the ring road around Sanam Luang, the bridge over the river to the north raised. |
| tokyo | overview | all | none | nothing outside the box: met | pass | `tokyo-overview.png` 6e5171ac68f7f7c1… | The Shuto expressway network raised and the main roads across the box. |
| tokyo | palace-moats | all | none | n/a (moats and green arrive later) | pass | `tokyo-palace-moats.png` 594bca09512fd10a… | The ring of roads around the palace grounds and the paths inside them; the expressway along the north-west. |
| tokyo | tokyo-station | all | none | underground lines not drawn: met | pass | `tokyo-tokyo-station.png` a54d240e784d8f1e… | The surface tracks and platforms of the station; the lines in tunnels under it are not drawn. |
| tokyo | shuto-expressway | all | none | expressway raised and stacked: met | pass | `tokyo-shuto-expressway.png` 138870701491004e… | The Inner Circular Route raised with the junction where branches leave; it passes one building that stands over it in the data (explained: a passage). |
| tokyo | marunouchi-towers | all | none | towers (06): met | pass | `tokyo-marunouchi-towers.png` 563330b13dc14825… | Streets between the towers; the station tracks to the east. |
| tokyo | dense-houses | all | none | small houses kept apart (06): met | pass | `tokyo-dense-houses.png` f9591a42f7e6e408… | Lanes between the rows of small houses; a main road raised over the canal at the right. |
| osaka | overview | all | none | nothing outside the box: met | pass | `osaka-overview.png` 42cb09cedc95b43e… | The Hanshin expressway network raised; rivers still open bands. |
| osaka | nakanoshima | all | none | bridges to both banks raised: met | pass | `osaka-nakanoshima.png` 3017dfc7355ba8e3… | Roads cross to the island on raised decks; the expressway runs along the river. |
| osaka | castle-moats | all | none | n/a (moats arrive with water) | pass | `osaka-castle-moats.png` c2949cfcf746f168… | Paths of the castle park, the rail yard to the east, the expressway at the bottom. |
| osaka | dotonbori | all | none | bridges raised: met for the expressway; canal bridges small | pass | `osaka-dotonbori.png` b2deebb503b8bd28… | The expressway raised over the grid of Namba; the small bridges over the canal are short decks, hard to see at this distance. |
| osaka | west-waterfront | all | none | n/a (water arrives later) | pass | `osaka-west-waterfront.png` bd5dfa0471499800… | Expressway raised toward the port, rail curves, straight box edge at the far side. |
| kamikochi | overview | all | none | almost no buildings: met | pass | `kamikochi-overview.png` 4d0272c3098f70da… | Trails as hair-thin lines over the plane. |
| kamikochi | kappa-bridge | all | none | Kappa Bridge raised: met | pass | `kamikochi-kappa-bridge.png` 633177645f00f6a5… | Kappa Bridge is a short flat deck at one step; checked at 120 m too. Small footbridges on the trails are short decks. |
| kamikochi | taisho-pond | all | none | n/a (pond arrives with water) | pass | `kamikochi-taisho-pond.png` 516c46f3ce702430… | The road along the valley and the trails up the slopes. |
| kamikochi | forest-trails | all | none | trails as thin ribbons: met | pass | `kamikochi-forest-trails.png` 62c7509b4ae6f38d… | The nature trail and its branches as thin ribbons. |
| kamikochi | streams | all | none | n/a (streams arrive with water) | pass | `kamikochi-streams.png` 6143235a636f9b7f… | Trails along the valley floor. |
| boston | overview | all | none | nothing outside the box: met | pass | `boston-overview.png` 7d694087c2c308b4… | Interstates raised where they cross the river and the rail yards; the harbour open. |
| boston | financial-district | all | none | varied heights (06): met | pass | `boston-financial-district.png` b74a351b9d542f38… | Streets between the towers; the interchange of the expressway raised at the left. |
| boston | boston-common | all | none | n/a (green and pond arrive later) | pass | `boston-boston-common.png` ed6ba8037de6d611… | The paths of the Common and the Public Garden; Longfellow Bridge at the top. |
| boston | charles-river | all | none | Charles River bridges raised: met | pass | `boston-charles-river.png` f9456e16fdb15c4b… | Longfellow Bridge crosses the river as a raised deck with the rail between its lanes; its towers are buildings in the data. |
| boston | back-bay | all | none | rows with their gaps (06): met | pass | `boston-back-bay.png` bdb516fdd9539d73… | Streets and alleys between the rows; Harvard Bridge raised across the river at the top. |

Known issue for the owner: Bangkok's `expressway` view does not frame a place where one
deck runs over another, so "stacked expressway lanes" cannot be judged there; Tokyo's
`shuto-expressway` shows stacking at its junction. Moving the view to an interchange
changes `views.json` and the accepted images of change 06.

## Counters of the heaviest area

Osaka, `overview`, every layer: 71 draw calls, 3 748 568 triangles, 111 550 572 bytes
(106.4 MiB) of geometry, ready 1 511 ms after navigation. With buildings only (change
06) it was 35 draw calls and 98.5 MiB.

## Not tested (task 6.3)

- Linux; browsers other than Edge 158; a windowed browser (the class switches were seen
  in a headless shot, not clicked by hand).
- Connectors and the road graph (not baked); turn rules, names, one-way and access.
- Classes absent from the five areas: rail `narrow_gauge` (every road class of the
  table occurs); subclasses through the `is_link` fallback on real data
  (no segment needed it).
- Segments whose rules are malformed or have no length: none in this release; covered
  by unit tests only.
- Stacked decks of order 3 and more, and negative orders below a deck: drawn by the same
  rule, not seen on screen.
- Placement against the exact geodesic for every boundary: every fifth placed segment in
  the bake and 150 segments per area in the test.
