# Acceptance

Measured on this machine: Windows 11, 24 threads, 32 GB, NVIDIA RTX 5090 Laptop and the built-in graphics, Edge
without a window. "Before" is the code this change begins from. Every row was taken with both in turns or side by
side.

## What is worse than before

- **A look chosen 0.3 s after the terrain was switched off**: 547 → 694 ms on the built-in graphics, 576 → 643 on the
  graphics card.
- **Frames near by on the graphics card** in the model and the plain look, measured before the last steps of the work
  and in one round: by 0.2 to 0.5 ms a frame, all over 500 a second. Not measured again on the final code.
- The memory is lower everywhere, but over 1000 MB on the built-in graphics in every area, drawn light as well.

## Memory at the peak, MB

`viewer/tools/memory.mjs`: the page, the graphics process and what the browser's other processes grow by, at one
moment, from the opening over a flight of ten seconds and the three looks with five seconds of flight in each. "Light"
is `&light=1` in a telephone's window. Every round is given; before, one round each.

| | built-in, before | after | built-in, light, before | after |
|---|---|---|---|---|
| Tokyo | 3104 | 1544, 1419 | 1763 | 1035, 1021 |
| Bangkok | 2982 | 1442 | 1848 | 1266, 1268, 1263 |
| Kamikochi | 2384 | 1501 | 1520 | 1205, 1220, 1240 |
| Osaka | 2895 | 1493 | 1797 | 1226, 1226 |
| Boston | 2834 | 1481 | 1734 | 1110, 1086 |

On the graphics card, what lies in the machine's own memory, Tokyo, one round: 2289 → 737, light 1087 → 620.

The last step, which moves the heights the model look reads into a smaller picture, came after this table: Tokyo light, two
rounds side by side, 1096 and 1079 without it, 1061 and 1057 with it.

Tokyo light in parts, graphics process + page + the browser's others: opening 722 + 288 + 24, at rest 640 + 258 + 21,
flight 744 + 264 + 11, looks 798 + 185 + 0. The page holds 231 to 294 three seconds after the opening and about 170
after 25: what the ended threads held comes back by itself. The graphics process holds some 100 MB more in some runs
than in others of the same code.

## Pictures before and after

The 52 named views on terrain in the three looks, compared pixel by pixel, and the sheets of all looked at.

| | views | the same to the pixel | with a pixel over 2 of 255 | over 16 |
|---|---|---|---|---|
| built-in graphics | 156 | 69 | 5, of 1 to 5 pixels, by 3 | none |
| built-in graphics, light | 156 | 58 | 1, of 2 pixels, by 3 | none |

The five are of the natural look: Bangkok elevated-rail and river-bridges, Osaka yodogawa-portal, Tokyo palace-moats,
Boston financial-district. On the graphics card 156 views of a state five steps before the last differed by at most
0.009 % of the pixels over 2 and 0.006 % over 16; that card does not draw the same picture twice either: 0.008 and 0.005 %.

The last step against the state before it: of 156 views on the built-in graphics 145 are the same to the pixel, light 154, none
over 2.

What is switched in place (shadows, trees, a road hidden, markings, tunnels, relief, the looks, the terrain off and on,
assembling, a set of tiles whose window moves), Tokyo, Kamikochi and Boston: 36 of 36 pictures the same.

186 flights over Tokyo and Kamikochi (`record.mjs`): 0.101 % of the pixels blink, before and after; squares over 2 of 40
frames 1612 and 1614; the largest jump of a flight 0.590 and 0.531 % of the picture in the mean.

## A look chosen early

Another look chosen 0, 0.3, 1, 2 and 4 s after the map stands, at rest and in a flight; two quick choices; the terrain
switched and a look chosen at once; on both cards, full and light, Tokyo and Kamikochi: 112 of 112 come, no page dies,
nothing in the console. Before, at 0 s, 7 of 8 came.

## First opening of a new browser, five rounds in turns, middle (least to most), ms

| | before | after |
|---|---|---|
| Tokyo, built-in | 2145 (2109 to 2777) | 2071 (2029 to 2140) |
| Bangkok, built-in | 1959 (1952 to 2651) | 1938 (1874 to 2073) |
| Kamikochi, built-in | 1810 (1703 to 1903) | 1703 (1435 to 1994) |
| Osaka, built-in | 2527 (2311 to 2651) | 2453 (2420 to 2802) |
| Boston, built-in | 2465 (2323 to 2665) | 2294 (2246 to 2336) |
| Tokyo, graphics card | 2069 (2049 to 2093) | 1860 (1830 to 1959) |
| Bangkok, graphics card | 2144 (2103 to 2161) | 1981 (1927 to 2088) |

Tokyo and Bangkok on the built-in graphics and Tokyo on the graphics card after the last mendings, the others before them.

## The change of the look and the terrain, ms, three rounds in turns, middle

| | to model | to plain | to natural |
|---|---|---|---|
| Tokyo, built-in | 239 → 37 | 38 → 16 | 130 → 24 |
| Osaka, built-in | 229 → 42 | 38 → 20 | 118 → 21 |
| Boston, built-in | 183 → 32 | 57 → 16 | 122 → 25 |

| Tokyo | terrain off | terrain on | a look 0.3 s after it went off |
|---|---|---|---|
| built-in | 1426 → 976 | 1526 → 1352 | 547 → 694 |
| graphics card | 1384 → 979 | 1459 → 1291 | 576 → 643 |

## Frames a second on the built-in graphics, three rounds in turns, middle

| | fly over: natural | model | plain | near by: natural | model | plain |
|---|---|---|---|---|---|---|
| Tokyo | 71 → 77 | 72 → 73 | 115 → 133 | 105 → 114 | 118 → 127 | 152 → 166 |
| Osaka | 66 → 72 | 67 → 67 | 115 → 132 | 87 → 101 | 93 → 93 | 126 → 138 |
| Boston | 88 → 94 | 96 → 99 | 135 → 158 | 139 → 155 | 147 → 151 | 202 → 215 |

On the final code. Before the last step the model look flew at 65, 59 and 91: the heights of the houses around, read for
every pixel, lay in a picture of four bytes a place. They lie in one of two again.

## Tests

710 of the viewer's tests pass. Every baked map at hand, 22 with terrain, opens in the three looks, full on the built-in
graphics and light on the graphics card, with nothing in the console.

## Not tested

- A real telephone, a browser with a window, other browsers than Edge, Linux, cards of other makers.
- On the final code: the frames and the memory of the other four areas on the graphics card, the frames of Bangkok and
  Kamikochi, and, before the last step only, the flights that count what blinks, the times, and the memory of the four areas
  besides Tokyo.
- An opened map left alone for longer than half a minute.
- The memory drawn light, the frames, the times and the early choices were measured with an empty thread at rest that has
  been taken out since; 28 of the early choices, the pictures, the flights and the memory in full were taken without it.
