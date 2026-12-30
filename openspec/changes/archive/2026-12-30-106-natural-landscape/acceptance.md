# Acceptance

Compared with the state before the change (the viewer with even deck widths, the same baked files). Measured on one machine under Windows, no telephone.

## 1. The comparison

- 1.1 All work was done on one branch, `experiment/105-106` from `main` at `34c82ae`.
- 1.2 23 places with a photograph each from Wikimedia Commons under an open licence (CC0, CC BY, CC BY-SA). The page `data/106-natural-landscape/before-after.html`
  (not in git) holds author, licence and address beside every photograph, two to four visible facts a place and how far each drawing has them. Six places were kept for the end,
  none in a test area but Boston: Ala-Kol lake, the Karakol valley, the pass above it, Positano, the Danube in Budapest, the Boston University Bridge. That is a quarter and not
  a third, and they were chosen after the first pictures of the others. The pass got greener and so worse by the first form of the rules; the general rule of the height was changed for it, so it
  no longer counts as untouched. Fewer than three facts are given for some places, where the photograph shows no more of what the map can have.
- 1.3 Pictures before any change with the same cameras, size and files; the measurements are in section 5.

## 2. The parts

| Part | State | Why |
|---|---|---|
| Rock by the slope with a limit of its own under woods (43 and 50 degrees) | kept | half of the wooded slopes of Kamikochi were bare rock; the photographs show woods up to 2 400 m |
| Loose rock from the ground above it, once a map, one byte a point | kept | the cirque of Karasawa has its fans; worked out in 60 ms for 251 001 points |
| Larger pattern of rock across the smaller, both bent, a third one from afar | kept | no hatching runs on over a face. Bent more it looked like folded cloth, and was taken back |
| Stones on every slope high above the trees | kept, changed | the first form left them green, see the pass above Ala-Kol |
| Greens of meadow and wood less blue, the far wood darker | kept | the far slopes were emerald beside the dark trees near by |
| Haze before the fog, a fifth | kept | a third washed out the mountain in front |
| Stands of one kind, heights by groups, thin rims | kept | |
| Conifers by height and slope | kept | |
| Clearings, 5 % of a wood | kept, changed | the first ones, pale green and more of them, stood out over the whole valley; the photograph from Mount Yake shows one |
| Gravel as wide as the open bank of a mountain river | kept | |
| City water darker, a narrow margin, less sky along the line of sight, least on a moat | kept | |
| Darker shade of a bridge on water, finer ripples | kept | |
| Soft shade where walls and single trees meet the ground | was there | it now ends at the shore; under the trees of a wood nothing was added |
| What stands on the bank mirrored in the water | dropped, code removed | from above not to be told from the sky's tint at four waterfronts, from low a ragged dark patch; eight more reads a pixel |
| No reflection at all | dropped | a flat dark surface |

## 3. The places

Fifteen of the 23 are better, eight the same, none worse. The same: the slope below the Karasawa huts (green again, but its loose rock is far wider than in the photograph), Taisho pond (the slopes are
wooded now, but the stand at the water is one of conifers, for the data do not say the kind), Osaka castle and Budapest (little to be seen), Lumphini park (no groups to be seen, lawns under trees are not in
the data), and the three places at Ala-Kol.

## 4. The views

All 52 named views of the five areas were taken before and after in the three looks and the natural ones opened one by one. The plain and the model look are the same: no picture has a pixel that differs clearly by more than
the repeat of the same page does. In the natural look:

| Views | Verdict |
|---|---|
| Kamikochi: forest-trails, kappa-bridge, seam-switchback, slope-corner, slope-road, streams, taisho-pond, overview | pass: slopes wooded, walls of rock single, gravel along the rivers, river and paths as clear as before |
| Tokyo: chidorigafuchi-portal, palace-moats, palace-walls, hama-rikyu-expressway, dense-houses, marunouchi-towers, tokyo-station, shuto-expressway, seam-expressway | pass: water darker, woods in groups |
| Tokyo: aoyama, markings, overview, viaduct-edge | pass: as before |
| Bangkok: canals, expressway, old-town, rama8-bridge, river-bridges, seam-river | pass: water darker, shorelines clear |
| Bangkok: elevated-rail, markings, overview, viaduct-edge | pass: as before |
| Osaka: castle-moats, castle-walls, nakanoshima, nakanoshima-line, seam-river, west-waterfront, yodogawa-portal | pass: water darker, shade of bridges clearer |
| Osaka: dotonbori, markings, minatomachi, overview, viaduct-edge | pass: as before |
| Boston: back-bay, boston-common, charles-river, financial-district, hill-corner, seam-harbour, seam-river | pass: water darker, no line at a tile border |
| Boston: markings, overview | pass: as before |

A map from its tiles and from its joined file differs as much as before the change (the tiles have no cut sides under the edge of the map).

Four flights over Kamikochi near by and low, before and after: 0.07 and 0.08 % of the pixels blink near by against 0.08 and 0.12 %, 0.02 and 0.03 % low against 0.03 %.

## 5. The cost

Joined maps, natural look, median with the least and the greatest: three rounds in full and drawn light on the built-in graphics, two on the graphics card. "Before" is the state with even deck widths; the state after holds
the work of `105-tiles-on-telephone` as well, which does not touch how a joined map is drawn.

| | Opening, MB, before | after | All looks, MB, before | after | Frame, ms | Slowest of a hundred, ms, before | after |
|---|---|---|---|---|---|---|---|
| In full, Kamikochi | 1 001 (976–1 066) | 1 001 (971–1 108) | 1 133 (1 132–1 138) | 1 156 (1 152–1 171) | 8.4 / 8.4 | 16.8 (16.7–16.8) | 18.4 (18–21.9) |
| In full, Tokyo | 1 278 (1 262–1 347) | 1 258 (1 254–1 314) | 1 266 (1 250–1 281) | 1 266 (1 253–1 284) | 8.5 / 8.5 | 20.2 (19–27.1) | 18.6 (18.3–19.1) |
| In full, Bangkok | 1 238 (1 217–1 279) | 1 239 (1 236–1 242) | 1 226 (1 220–1 255) | 1 212 (1 204–1 226) | 8.4 / 8.4 | 16.9 (16.5–17.2) | 17.3 (16.5–17.8) |
| Graphics card, Kamikochi | 1 046 (1 041–1 046) | 1 062 (1 049–1 062) | 851 (825–851) | 850 (848–850) | 8.3 / 8.3 | 9.2 (9–9.2) | 9.1 (9.1–9.1) |
| Graphics card, Tokyo | 1 361 (1 325–1 361) | 1 352 (1 298–1 352) | 1 030 (1 021–1 030) | 1 034 (1 020–1 034) | 8.3 / 8.3 | 10.1 (10–10.1) | 9.9 (9.8–9.9) |
| Graphics card, Bangkok | 1 269 (1 155–1 269) | 1 255 (1 249–1 255) | 966 (947–966) | 972 (958–972) | 8.3 / 8.3 | 9.8 (9.6–9.8) | 9.8 (9.5–9.8) |
| Drawn light, Kamikochi | 671 (670–704) | 693 (686–739) | 789 (771–789) | 784 (768–791) | 8.3 / 8.3 | 9 (8.8–9.3) | 9 (9–9.4) |
| Drawn light, Tokyo | 925 (916–963) | 947 (927–947) | 869 (853–870) | 869 (862–874) | 8.3 / 8.3 | 10.1 (9.8–10.6) | 10.3 (9.8–10.5) |
| Drawn light, Bangkok | 848 (810–852) | 829 (821–846) | 816 (807–833) | 828 (823–839) | 8.3 / 8.3 | 9.7 (9.7–9.9) | 9.8 (9.7–10) |

- **Dearer:** Kamikochi in full on the built-in graphics. With all looks it takes 23 MB more, and its slowest frames 18.4 ms for 16.8; the ranges of both do not meet. The middle frame is the same.
- **Not dearer beyond the spread:** the cities, the graphics card, and every map drawn light, Kamikochi among them.
- Another program kept about half of the processor busy during most of these runs, before and after in turn, so a small difference of the frames may have gone unseen.
- The project's checks ran once on the final state and pass; their list is in the acceptance of `105-tiles-on-telephone`.

## 6. Not checked

- No telephone was tried; drawn light means `&light=1` in a window of 390 by 844 on a computer.
- Flights were flown over Kamikochi alone, none past the piers of a bridge, for no reflection of them was kept.
- The other local areas were not looked at but Ala-Kol, Positano and Budapest.
- The forests of a GLB file are as before.
