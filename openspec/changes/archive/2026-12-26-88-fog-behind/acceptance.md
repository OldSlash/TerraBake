# Acceptance

Measured on this machine (Core Ultra 9 275HX, its built-in Intel graphics, Windows 11, a Chromium browser
without a window).

## 2.1 The five scenes

Tokyo over Marunouchi (1 250 m), the Shuto Expressway (620 m) and the palace (1 950 m), Osaka over Nakanoshima and
Kamikochi over the Kappa Bridge (1 650 m each), 50 to 57° from straight down. Before this change the fog covers the
upper third to half of four of them; now none lies in fog, in the natural as in the model look, and they look as
without fog. Kobe at 76° from 150 m, 700 m and 1.5 km: the city is clear, the mountains behind it stand in haze.

## 2.3 The slider

Tokyo in the natural look, the thumb drawn by the mouse; the number it tells and, the same, where the far plane lies.

| Place of the thumb | 300 m from the target | 1 250 m | 5 000 m |
|---:|---:|---:|---:|
| 0 (100 %) | 1.5 km | 5 km | 20 km |
| 25 | 2 km | 6.7 km | 27 km |
| 50 | 3 km | 10 km | 40 km |
| 75 | 6 km | 20 km | 80 km |
| 100 | no fog | no fog | no fog |

Boston opened from 300 m without `?fog=`, with 50 and with 0: whole at 1.5 km, at 3 km and none; 150 is refused with
a message. From 1 250 m, 57° from straight down, no fog is in the picture at any place of the thumb.

## 3.1 What is drawn

Joined maps with terrain in the model look, 76° from straight down, 1920 × 1080, the median of 20 frames.

| Area | Camera to target (m) | Triangles before | now | Frame before → now (ms) |
|---|---:|---:|---:|---:|
| Bangkok | 150 | 368 527 | 368 527 | 6.1 → 5.8 |
| Bangkok | 375 | 374 449 | 374 449 | 6.0 → 5.9 |
| Bangkok | 750 | 423 157 | 1 090 721 | 6.0 → 8.3 |
| Bangkok | 1 500 | 1 117 155 | 2 420 156 | 8.6 → 12.9 |
| Tokyo | 150 | 513 071 | 513 071 | 6.1 → 6.2 |
| Tokyo | 375 | 493 540 | 493 540 | 6.5 → 6.5 |
| Tokyo | 750 | 460 316 | 1 277 873 | 5.4 → 8.2 |
| Tokyo | 1 500 | 1 205 374 | 3 189 068 | 8.1 → 13.7 |
| Osaka | 150 | 425 954 | 425 954 | 8.1 → 8.5 |
| Osaka | 375 | 410 777 | 410 777 | 6.9 → 6.8 |
| Osaka | 750 | 420 163 | 960 968 | 6.4 → 8.8 |
| Osaka | 1 500 | 1 112 352 | 2 043 222 | 8.6 → 11.9 |
| Kamikochi | 150 | 1 051 423 | 1 051 423 | 13.5 → 17.1 |
| Kamikochi | 375 | 1 127 660 | 1 127 660 | 13.9 → 17.5 |
| Kamikochi | 750 | 1 025 508 | 1 656 863 | 8.9 → 13.9 |
| Kamikochi | 1 500 | 1 498 474 | 2 596 836 | 7.2 → 16.0 |
| Boston | 150 | 510 787 | 510 787 | 7.7 → 7.6 |
| Boston | 375 | 520 045 | 520 045 | 7.5 → 7.3 |
| Boston | 750 | 469 585 | 1 247 553 | 6.3 → 8.6 |
| Boston | 1 500 | 1 232 795 | 2 792 151 | 8.3 → 12.4 |

Up to 375 m nothing changes. From 1.5 km nearly all of the map is drawn again. The times of Kamikochi are uneven:
where the triangles are the same they differ by a quarter.

## 3.2 The views

All 52 taken by `shoot.mjs --all --terrain` in the plain look and looked at.

| Area | View | Verdict |
|---|---|---|
| Bangkok | canals | good, clear |
| Bangkok | elevated-rail | good, clear |
| Bangkok | expressway | good, clear |
| Bangkok | markings | good, clear |
| Bangkok | old-town | good, clear |
| Bangkok | overview | good, the whole map clear |
| Bangkok | rama8-bridge | good, clear |
| Bangkok | river-bridges | good, clear |
| Bangkok | seam-river | good, clear |
| Bangkok | viaduct-edge | good, the edge of the map against the sky |
| Boston | back-bay | good, clear |
| Boston | boston-common | good, clear |
| Boston | charles-river | good, clear |
| Boston | financial-district | good, clear |
| Boston | hill-corner | good, clear |
| Boston | markings | good, clear |
| Boston | overview | good, the whole map clear |
| Boston | seam-harbour | good, clear |
| Boston | seam-river | good, clear |
| Kamikochi | forest-trails | good, clear |
| Kamikochi | kappa-bridge | good, clear |
| Kamikochi | overview | good, the whole map clear |
| Kamikochi | seam-switchback | good, clear |
| Kamikochi | slope-corner | good, the valley behind the pond goes into fog |
| Kamikochi | slope-road | good, clear |
| Kamikochi | streams | good, clear |
| Kamikochi | taisho-pond | good, clear |
| Osaka | castle-moats | good, clear |
| Osaka | castle-walls | good, clear |
| Osaka | dotonbori | good, clear |
| Osaka | markings | good, clear |
| Osaka | minatomachi | good, clear |
| Osaka | nakanoshima-line | good, clear |
| Osaka | nakanoshima | good, clear |
| Osaka | overview | good, the whole map clear |
| Osaka | seam-river | good, clear |
| Osaka | viaduct-edge | good, the edge of the map against the sky |
| Osaka | west-waterfront | good, the edge of the map against the sky |
| Osaka | yodogawa-portal | good, light fog beyond the river |
| Tokyo | aoyama | good, clear |
| Tokyo | chidorigafuchi-portal | good, light fog on the towers far behind |
| Tokyo | dense-houses | good, clear |
| Tokyo | hama-rikyu-expressway | good, clear |
| Tokyo | markings | good, clear |
| Tokyo | marunouchi-towers | good, clear |
| Tokyo | overview | good, the whole map clear |
| Tokyo | palace-moats | good, clear |
| Tokyo | palace-walls | good, clear |
| Tokyo | seam-expressway | good, clear |
| Tokyo | shuto-expressway | good, clear |
| Tokyo | tokyo-station | good, clear |
| Tokyo | viaduct-edge | good, the edge of the map against the sky |

## 3.4 Not tested

- The named views in the natural and the model look; a map wider than 10 km.
- Other browsers than Chromium, a telephone.
