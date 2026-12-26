# Acceptance

Measured on this machine (Core Ultra 9 275HX, GeForce RTX 5090 Laptop and the built-in Intel graphics,
Windows 11, a Chromium browser without a window at 1920 × 1080).

## 5.1 Before and after

Joined maps with terrain in the model look with shadows, 76° from straight down, heading 330°, at the
default fog. Triangles of a frame that does not renew the shadow map; the time is the median of 20 frames,
each waited for by reading one pixel.

| Area | Camera to target (m) | Triangles before | now | Change | RTX before → now (ms) | Intel before → now (ms) |
|---|---:|---:|---:|---:|---:|---:|
| Bangkok | 150 | 1 888 670 | 368 527 | −80 % | 2.3 → 1.2 | 9.2 → 6.2 |
| Bangkok | 500 | 2 053 491 | 394 659 | −81 % | 2.4 → 1.3 | 10.2 → 6.0 |
| Bangkok | 1 500 | 2 547 075 | 1 117 155 | −56 % | 2.8 → 2.2 | 12.4 → 8.5 |
| Bangkok | 5 000 | 4 679 036 | 4 666 990 | 0 % | 3.5 → 4.1 | 17.2 → 17.3 |
| Tokyo | 150 | 2 743 114 | 513 071 | −81 % | 2.9 → 1.3 | 11.3 → 6.2 |
| Tokyo | 500 | 2 946 090 | 483 950 | −84 % | 3.2 → 1.3 | 12.2 → 6.0 |
| Tokyo | 1 500 | 3 561 787 | 1 205 374 | −66 % | 2.9 → 1.5 | 14.9 → 8.1 |
| Tokyo | 5 000 | 5 372 906 | 5 326 098 | −1 % | 4.6 → 4.8 | 19.4 → 19.0 |
| Osaka | 150 | 1 475 067 | 425 954 | −71 % | 2.4 → 1.5 | 10.4 → 8.2 |
| Osaka | 500 | 1 608 995 | 418 443 | −74 % | 2.2 → 1.3 | 10.7 → 7.3 |
| Osaka | 1 500 | 2 065 767 | 1 112 352 | −46 % | 2.1 → 1.8 | 11.6 → 8.6 |
| Osaka | 5 000 | 4 169 575 | 4 166 923 | 0 % | 3.3 → 3.1 | 16.7 → 16.9 |
| Kamikochi | 150 | 2 372 835 | 1 051 423 | −56 % | 3.4 → 1.8 | 10.3 → 8.7 |
| Kamikochi | 500 | 2 655 252 | 1 107 511 | −58 % | 3.6 → 2.1 | 11.4 → 8.6 |
| Kamikochi | 1 500 | 2 752 584 | 1 498 474 | −46 % | 3.1 → 1.9 | 8.3 → 6.5 |
| Kamikochi | 5 000 | 2 329 707 | 2 260 721 | −3 % | 2.7 → 2.5 | 9.0 → 9.1 |
| Boston | 150 | 2 237 789 | 510 787 | −77 % | 2.0 → 1.6 | 10.9 → 7.7 |
| Boston | 500 | 2 425 180 | 499 924 | −79 % | 2.1 → 1.5 | 11.2 → 7.5 |
| Boston | 1 500 | 2 939 116 | 1 232 795 | −58 % | 2.0 → 1.5 | 12.3 → 8.2 |
| Boston | 5 000 | 4 444 317 | 4 442 277 | 0 % | 2.9 → 3.1 | 15.1 → 15.2 |

From 5 km nothing is gained: the fog has gone out to 10 km, so that the map is seen.

## 2.3 A moving camera

Sixty frames in Kobe, on and around the target, then out to 2.5 km and in again; every sixth compared
with the picture of a selection made anew, three draws after each so that the shadow maps are the same.

| Look | Frames compared | Pixels that differ |
|---|---:|---|
| natural | 10 | 0 |
| model, plain (one draw) | 10 each | at most 3 of 600 000 |

## 3.2 The slider

By the mouse in Kobe: it opens at 1.5 km; held at 70 % it reads 7.5 km and the far plane is at 7 500 m; at
the right end it reads "No fog", the whole map is drawn and the address holds `fog=0`; the natural look
chosen after it keeps that. `check-words.mjs --pages map`: 24 languages, 1 080 pages, everything fits. The
eighth tool did not fit at 375 pixels in nine languages at first; there the tools are now as wide as their names.

## 3.3 The natural look without shadows

Kobe from 500 m and from 5 km, Boston without terrain, Kamikochi, and Kobe with the shadows switched off on the
page. Before: the shader of the houses did not compile in any of the five (`uTexel` undeclared); in Kobe the walls
were missing and the roofs hung in the air. Now none reports an error, and the houses stand whole in all five.

## 5.2 The views

All 52 taken by `shoot.mjs --all --terrain` in the plain look and looked at. "Good": the fog runs into the
colour behind without an edge, and what the view is named for is clear.

| Area | Views | Verdict |
|---|---|---|
| Bangkok | overview | good, the whole map clear |
| Bangkok | canals | good |
| Bangkok | elevated-rail | good |
| Bangkok | expressway | good |
| Bangkok | markings | good |
| Bangkok | old-town | good |
| Bangkok | rama8-bridge | good |
| Bangkok | river-bridges | good |
| Bangkok | seam-river | good |
| Bangkok | viaduct-edge | good, the edge of the map before the fog |
| Boston | overview | good, the whole map clear |
| Boston | back-bay | good |
| Boston | boston-common | good |
| Boston | charles-river | good |
| Boston | financial-district | good |
| Boston | hill-corner | good |
| Boston | markings | good |
| Boston | seam-harbour | good |
| Boston | seam-river | good |
| Kamikochi | overview | good, the whole map clear |
| Kamikochi | forest-trails | good |
| Kamikochi | kappa-bridge | good |
| Kamikochi | seam-switchback | good |
| Kamikochi | slope-corner | good |
| Kamikochi | slope-road | good |
| Kamikochi | streams | good, the tops behind lie in the fog |
| Kamikochi | taisho-pond | good, the mountains behind lie in the fog |
| Osaka | overview | good, the whole map clear |
| Osaka | castle-moats | good |
| Osaka | castle-walls | good |
| Osaka | dotonbori | good |
| Osaka | markings | good |
| Osaka | minatomachi | good |
| Osaka | nakanoshima | good |
| Osaka | nakanoshima-line | good |
| Osaka | seam-river | good |
| Osaka | viaduct-edge | good, the edge of the map before the fog |
| Osaka | west-waterfront | good, the edge of the map before the fog |
| Osaka | yodogawa-portal | good |
| Tokyo | overview | good, the whole map clear |
| Tokyo | aoyama | good |
| Tokyo | chidorigafuchi-portal | good |
| Tokyo | dense-houses | good |
| Tokyo | hama-rikyu-expressway | good |
| Tokyo | markings | good |
| Tokyo | marunouchi-towers | good |
| Tokyo | palace-moats | good |
| Tokyo | palace-walls | good |
| Tokyo | seam-expressway | good |
| Tokyo | shuto-expressway | good |
| Tokyo | tokyo-station | good |
| Tokyo | viaduct-edge | good, the edge of the map before the fog |

Beside them, with relief and shadows: Kobe in the model look from 150 m, 500 m and 2.5 km and in the natural
and the plain look from 500 m, Kamikochi in the three looks from 2.5 km, the shapes of
Boston's GLB, Tokyo's tile set in the natural look, Boston without terrain in the model look: good. Two black
dots stood in the sky of the natural look, where the fog of a crown is worked out at its corners and came out
over 1; it is held at 1 now, and none was found in ten frames after.

## 5.4 Not tested

- The named views in the natural and the model look; a map wider than 10 km.
- Other browsers than Chromium, a telephone, touch on the slider.
- The translations by people who grew up with the languages.
